import { NextRequest, NextResponse } from "next/server";
import {
  readAuthoritativeCatalog,
  writeAuthoritativeCatalog,
  calculateItemMetrics,
  readShopeeLiveProducts,
} from "@/lib/catalog";
import { computeShopeeMassUpdateDiffs } from "@/lib/shopeeMassUpdateTemplates";
import { touchSupabaseKeepalive } from "@/lib/db";
import { fetchG2GLiveOffer, extractG2GOfferId } from "@/lib/g2gStock";
import { resolveG2GProductUrl, getG2GGameCategoryUrl } from "@/lib/g2g";
import { verifyCronOrAdminRequest } from "@/lib/auth";
import { calculateShopeeEconomics, calculateTargetSellingPrice } from "@/lib/pricing";
import {
  evaluateSellerTrust,
  evaluateSteamAccountFreshness,
  isSteamAccountProduct,
  formatOrdersCompact,
} from "@/lib/sellerTrust";
import { recordAlert } from "@/lib/alerts";

export const dynamic = "force-dynamic";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const ADMIN_CHAT_ID = process.env.TELEGRAM_ADMIN_CHAT_ID || "";
const TELEGRAM_API = BOT_TOKEN ? `https://api.telegram.org/bot${BOT_TOKEN}` : "";

async function sendTelegramAlert(text: string) {
  if (!BOT_TOKEN || !ADMIN_CHAT_ID || !TELEGRAM_API) {
    console.warn("[Cron Sentry] TELEGRAM_BOT_TOKEN or TELEGRAM_ADMIN_CHAT_ID is not configured, skipping alert.");
    return;
  }
  try {
    await fetch(`${TELEGRAM_API}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: ADMIN_CHAT_ID,
        text,
        parse_mode: "Markdown",
        disable_web_page_preview: true,
      }),
    });
  } catch (err) {
    console.error("[Cron Sentry] Failed to send Telegram alert:", err);
  }
}

export async function GET(req: NextRequest) {
  if (!verifyCronOrAdminRequest(req)) {
    return NextResponse.json({ status: "unauthorized", message: "Unauthorized cron access." }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const forceAlert = searchParams.get("force") === "true";
    const heartbeat = searchParams.get("heartbeat") === "true";

    // PING & KEEPALIVE WRITE TO SUPABASE SO FREE TIER NEVER AUTO-PAUSES
    await touchSupabaseKeepalive("cron_sentry").catch((err) => {
      console.warn("Supabase keepalive failed:", err);
    });

    const catalog = await readAuthoritativeCatalog();
    if (!catalog || catalog.length === 0) {
      return NextResponse.json({ status: "empty_catalog", message: "Katalog kosong." });
    }

    const sellersToCheck: Array<{
      gameId: string;
      gameTitle: string;
      sellingPriceShopeeIdr: number;
      selectedSellerId: string;
      sellerId: string;
      sellerName: string;
      offerId: string;
      recordedPriceIdr: number;
      previousStock: number;
      isSelected: boolean;
      ratingPct?: number;
      ordersCount?: number;
      offerTitle?: string;
    }> = [];

    for (const game of catalog) {
      const gStatus = String(game.status || "active").toLowerCase();
      if (gStatus === "archived" || gStatus === "paused") continue;
      for (const s of game.sellers || []) {
        const rawId = s.offer_id || extractG2GOfferId(s.profile_url);
        if (rawId) {
          const offerId = extractG2GOfferId(rawId);
          if (offerId) {
            sellersToCheck.push({
              gameId: game.id,
              gameTitle: game.title,
              sellingPriceShopeeIdr: game.selling_price_shopee_idr || 100000,
              selectedSellerId: game.selected_seller_id,
              sellerId: s.seller_id,
              sellerName: s.seller_name,
              offerId,
              recordedPriceIdr: s.price_g2g_idr || 0,
              previousStock: s.stock || 0,
              isSelected: s.seller_id === game.selected_seller_id,
              ratingPct: s.seller_rating ?? s.rating_pct,
              ordersCount: s.seller_orders ?? s.reviews_count,
              offerTitle: s.offer_title,
            });
          }
        }
      }
    }

    // Limit concurrency to 5 requests at a time
    const auditResults: Array<{
      gameId: string;
      gameTitle: string;
      sellerId: string;
      sellerName: string;
      offerId: string;
      productUrl: string;
      availableQty: number;
      isOnline: boolean;
      status: string;
      priceUsd: number;
      livePriceIdr: number;
      recordedPriceIdr: number;
      liveMarginPct: number;
      priceAlert: "MARGIN_DANGER" | "NORMAL";
      isSelected: boolean;
      health: "CRITICAL" | "WARNING" | "SAFE";
      sellerRating: number;
      sellerOrders: number;
      trustTier: string;
      trustScore: number;
      isVerifiedInstant?: boolean;
      instantVerified2x?: boolean;
      isInstantLiar?: boolean;
      deliveryLabel?: string;
      deliveryTimeKey?: string;
      deliveryTimeMinutes?: number;
      instantMismatchReason?: string;
      error?: string;
    }> = [];

    const batchSize = 5;
    for (let i = 0; i < sellersToCheck.length; i += batchSize) {
      const batch = sellersToCheck.slice(i, i + batchSize);
      const batchResults = await Promise.all(
        batch.map(async (item) => {
          const live = await fetchG2GLiveOffer(item.offerId);
          const fetchFailed = Boolean(live.error) || live.status === "unknown";
          let health: "CRITICAL" | "WARNING" | "SAFE" = "SAFE";
          if (!fetchFailed) {
            if (live.available_qty === 0 || live.is_sold_out || live.status !== "live") {
              health = "CRITICAL";
            } else if (live.available_qty <= 4) {
              health = "WARNING";
            }
          }

          // Price Spike Guard & Trust Evaluation via unified helpers
          const livePriceIdr =
            !fetchFailed && live.price_idr > 0
              ? live.price_idr
              : !fetchFailed && live.price_usd > 0
              ? Math.ceil(live.price_usd * 16850 * 1.045)
              : item.recordedPriceIdr;
          const eco = calculateShopeeEconomics({
            sellingPriceIdr: item.sellingPriceShopeeIdr,
            cogsIdr: livePriceIdr,
            presetId: "reguler",
            packagingCostIdr: 0,
          });
          const liveMarginPct = eco.netMarginPct;

          const trust = evaluateSellerTrust({
            rating: live.rating_pct || item.ratingPct,
            orders: live.success_orders || live.total_rating || item.ordersCount,
            stock: live.available_qty,
            priceIdr: livePriceIdr,
            sellingPriceShopeeIdr: item.sellingPriceShopeeIdr,
            deliverySpeed: live.delivery_speed,
            detailDeliverySpeed: live.delivery_speed,
            deliveryMode: live.delivery_mode,
            deliveryMethodIds: live.delivery_method_ids,
            deliverySpeedDetails: live.delivery_speed_details,
            isOnline: live.is_online,
            offerTitle: live.offer_title || item.offerTitle,
            offerDescription: live.offer_description,
            gameTitle: item.gameTitle,
          });

          let priceAlert: "MARGIN_DANGER" | "NORMAL" = "NORMAL";
          const isPriceSpike = liveMarginPct < 12.0 || (item.recordedPriceIdr > 0 && livePriceIdr > item.recordedPriceIdr * 1.15);
          if (!fetchFailed && isPriceSpike && (live.price_idr > 0 || live.price_usd > 0)) {
            priceAlert = "MARGIN_DANGER";
          }

          return {
            gameId: item.gameId,
            gameTitle: item.gameTitle,
            sellerId: item.sellerId,
            sellerName: live.seller_name !== "Unknown" ? live.seller_name : item.sellerName,
            offerId: item.offerId,
            productUrl: resolveG2GProductUrl(item.offerId, live.seller_name !== "Unknown" ? live.seller_name : item.sellerName, item.gameTitle),
            availableQty: live.available_qty,
            isOnline: live.is_online,
            status: live.status,
            priceUsd: live.price_usd,
            livePriceIdr,
            recordedPriceIdr: item.recordedPriceIdr,
            liveMarginPct,
            priceAlert,
            isSelected: item.isSelected,
            health,
            sellerRating: trust.seller_rating,
            sellerOrders: trust.seller_orders,
            trustTier: trust.trust_tier,
            trustScore: trust.trust_score,
            isVerifiedInstant: Boolean(live.is_verified_instant),
            instantVerified2x: Boolean(live.instant_verified_2x),
            isInstantLiar: Boolean(live.is_instant_liar),
            deliveryLabel: live.delivery_label,
            deliveryTimeKey: live.delivery_time_key,
            deliveryTimeMinutes: live.delivery_time_minutes,
            instantMismatchReason: live.instant_mismatch_reason,
            error: live.error,
          };
        })
      );
      auditResults.push(...batchResults);
    }

    let catalogModified = false;
    const failoverAlerts: string[] = [];

    // Sync faktual 2x Instant Delivery & Auto-Shuffle jika seller terpilih ternyata berbohong ("Instant" palsu / manual delay)
    for (const audited of auditResults) {
      if (audited.error || audited.status === "unknown") continue;
      const game = catalog.find((g: any) => g.id === audited.gameId);
      if (!game || !Array.isArray(game.sellers)) continue;
      const sellerObj = game.sellers.find((s: any) => s.seller_id === audited.sellerId);
      if (!sellerObj) continue;

      const wasFlaggedInstant = Boolean(sellerObj.is_instant_delivery || sellerObj.delivery_time === "instant");
      const newInstant = Boolean(audited.isVerifiedInstant);
      const newMismatch = Boolean(audited.isInstantLiar);

      if (
        sellerObj.is_instant_delivery !== newInstant ||
        sellerObj.instant_mismatch_warning !== newMismatch ||
        sellerObj.instant_verified_2x !== Boolean(audited.instantVerified2x) ||
        sellerObj.delivery_speed !== audited.deliveryLabel
      ) {
        sellerObj.is_instant_delivery = newInstant;
        sellerObj.instant_verified_2x = Boolean(audited.instantVerified2x);
        sellerObj.instant_mismatch_warning = newMismatch;
        sellerObj.instant_mismatch_reason = audited.instantMismatchReason;
        if (audited.deliveryTimeMinutes !== undefined) {
          sellerObj.delivery_time_minutes = audited.deliveryTimeMinutes;
        }
        if (audited.deliveryTimeKey) sellerObj.delivery_time = audited.deliveryTimeKey;
        if (audited.deliveryLabel) sellerObj.delivery_speed = audited.deliveryLabel;
        sellerObj.trust_score = audited.trustScore;
        sellerObj.trust_tier = audited.trustTier;
        catalogModified = true;
      }

      if (audited.isSelected && (newMismatch || (wasFlaggedInstant && !newInstant))) {
        const verifiedInstantBackup = game.sellers
          .filter((s: any) => {
            if (s.seller_id === audited.sellerId) return false;
            const sMatch = auditResults.find((a) => a.gameId === game.id && a.sellerId === s.seller_id);
            const isBackupRealInstant = sMatch ? Boolean(sMatch.isVerifiedInstant) : Boolean(s.is_instant_delivery && s.instant_verified_2x);
            const bPrice = sMatch?.livePriceIdr || Number(s.price_g2g_idr || 0);
            const bEco = calculateShopeeEconomics({
              sellingPriceIdr: Number(game.selling_price_shopee_idr || 100000),
              cogsIdr: bPrice,
              presetId: "reguler",
              packagingCostIdr: 0,
            });
            return (
              isBackupRealInstant &&
              !s.instant_mismatch_warning &&
              Number(s.stock || 0) >= 1 &&
              s.live_status !== "delisted" &&
              bPrice > 0 &&
              bEco.netMarginPct >= 5.0
            );
          })
          .sort((a: any, b: any) => Number(a.price_g2g_idr || 0) - Number(b.price_g2g_idr || 0))[0];

        if (verifiedInstantBackup) {
          game.selected_seller_id = verifiedInstantBackup.seller_id;
          catalogModified = true;
          failoverAlerts.push(`${game.id}-instant-shuffle`);
          await recordAlert({
            category: "INSTANT_MISMATCH_FAILOVER",
            severity: "warning",
            title: `Shuffle Anti-Klaim Instant Palsu: ${game.title}`,
            message: `${audited.sellerName} terdeteksi tidak benar-benar Instant (${audited.deliveryLabel || "manual"}). Dialihkan otomatis ke ${verifiedInstantBackup.seller_name} (Instant 2x Verified).`,
            game_id: game.id,
            game_title: game.title,
            source: "cron_sentry",
          });
        }
      }
    }

    // Auto-Failover: Check for price spikes on currently selected sellers
    for (const audited of auditResults) {
      if (audited.isSelected && audited.priceAlert === "MARGIN_DANGER") {
        const game = catalog.find((g: any) => g.id === audited.gameId);
        if (game && Array.isArray(game.sellers)) {
          // Cari seller cadangan yang lolos Trust Guard & Anti-Hackback (tidak hard-rejected, tidak risky_played, stok > 5, margin >= 15%)
          // Untuk game Steam, prioritaskan backup yang Verified 0 Hours Fresh terlebih dahulu!
          const isSteamGame = isSteamAccountProduct(game.platform, game.category, game.title);
          const qualifiedBackups = game.sellers
            .filter((s: any) => s.seller_id !== audited.sellerId)
            .map((s: any) => {
              const sStock = Number(s.stock || 0);
              const sPrice = Number(s.price_g2g_idr || 0);
              const sEco = calculateShopeeEconomics({
                sellingPriceIdr: Number(game.selling_price_shopee_idr || 100000),
                cogsIdr: sPrice,
                presetId: "reguler",
                packagingCostIdr: 0,
              });
              const sMargin = s.net_margin_pct !== undefined ? Number(s.net_margin_pct) : sEco.netMarginPct;
              const sStatus = s.live_status || "live";
              const sTrust = evaluateSellerTrust({
                rating: s.seller_rating ?? s.rating_pct,
                orders: s.seller_orders ?? s.reviews_count,
                stock: sStock,
                priceIdr: sPrice,
                sellingPriceShopeeIdr: Number(game.selling_price_shopee_idr || 100000),
                deliverySpeed: s.delivery_time || s.delivery_speed,
                offerTitle: s.offer_title,
                platform: game.platform,
                category: game.category,
                gameTitle: game.title,
              });
              const sFreshStatus =
                s.fresh_status ||
                (s.offer_title ? evaluateSteamAccountFreshness(s.offer_title).fresh_status : "unverified");
              return { seller: s, sStock, sMargin, sStatus, sTrust, sFreshStatus };
            })
            .filter((cand: any) => {
              return (
                !cand.sTrust.is_hard_rejected &&
                cand.sFreshStatus !== "risky_played" &&
                cand.sStock > 5 &&
                cand.sMargin >= 15.0 &&
                cand.sStatus !== "dead" &&
                cand.sStatus !== "delisted" &&
                cand.sStatus !== "out_of_stock"
              );
            })
            .sort((a: any, b: any) => {
              if (isSteamGame) {
                const fA = a.sFreshStatus === "verified_fresh" ? 1 : 0;
                const fB = b.sFreshStatus === "verified_fresh" ? 1 : 0;
                if (fB !== fA) return fB - fA;
              }
              if (a.sTrust.trust_tier === "Safe (A+)" && b.sTrust.trust_tier !== "Safe (A+)") return -1;
              if (b.sTrust.trust_tier === "Safe (A+)" && a.sTrust.trust_tier !== "Safe (A+)") return 1;
              return b.sTrust.trust_score - a.sTrust.trust_score;
            });

          const bestCandidate = qualifiedBackups[0];

          if (bestCandidate) {
            const backupSeller = bestCandidate.seller;
            console.log(`[Auto-Failover] Price spike on ${game.title} (Seller: ${audited.sellerName}). Switching to trusted backup: ${backupSeller.seller_name} (${bestCandidate.sTrust.trust_tier})`);
            game.selected_seller_id = backupSeller.seller_id;
            catalogModified = true;

            const failoverMsg = (
              `🚨 *[AUTO-FAILOVER: LONJAKAN HARGA SUPPLIER]*\n`
              + `━━━━━━━━━━━━━━━━━━━━━━\n`
              + `🎮 *Game:* \`${game.title}\`\n`
              + `⚠️ *Lonjakan Terdeteksi:* Supplier utama (\`${audited.sellerName}\`) mengalami lonjakan harga!\n`
              + `• Modal Baru: *Rp ${audited.livePriceIdr.toLocaleString("id-ID")}* (Sebelumnya: Rp ${audited.recordedPriceIdr.toLocaleString("id-ID")})\n`
              + `• Proyeksi Margin: *${audited.liveMarginPct.toFixed(1)}%* (Batas Bahaya: < 12.0%)\n\n`
              + `🛡️ *Tindakan Otonom (Trust Guard):* Dialihkan ke Supplier Cadangan Sehat:\n`
              + `• Supplier Baru: *${backupSeller.seller_name}* [${bestCandidate.sTrust.trust_tier} • ★ ${bestCandidate.sTrust.seller_rating}% • ${formatOrdersCompact(bestCandidate.sTrust.seller_orders)}]\n`
              + `• Margin Baru: *${bestCandidate.sMargin.toFixed(1)}%* | Stok: *${backupSeller.stock} Unit*\n`
              + `━━━━━━━━━━━━━━━━━━━━━━\n`
              + `⚡ _Katalog Shopee & Web Store telah diperbarui otonom tanpa jeda penjualan._`
            );
            await sendTelegramAlert(failoverMsg);
            await recordAlert({
              category: "PRICE_SPIKE",
              severity: "info",
              title: `Auto-Failover Supplier: ${game.title}`,
              message: `Harga ${audited.sellerName} naik ke Rp ${audited.livePriceIdr.toLocaleString("id-ID")}. Otomatis pindah ke ${backupSeller.seller_name} (margin ${bestCandidate.sMargin.toFixed(1)}%).`,
              game_id: game.id,
              game_title: game.title,
              old_cogs_idr: audited.recordedPriceIdr,
              new_cogs_idr: audited.livePriceIdr,
              current_selling_price_idr: game.selling_price_shopee_idr,
              current_margin_pct: bestCandidate.sMargin,
              source: "cron_sentry",
            });
            failoverAlerts.push(game.id);
          } else {
            // FIX: Sebelumnya diam saja kalau tidak ada seller cadangan! Sekarang wajib kirim alert, hitung harga baru, & aktifkan Circuit Breaker bila rugi (<5%).
            const recommendedPrice = calculateTargetSellingPrice({
              cogsIdr: Math.round(audited.livePriceIdr * 1.007),
              presetId: "reguler",
              packagingCostIdr: 0,
              targetMarginPct: Number(game.target_margin_pct || 18),
            });
            const shouldPause = audited.liveMarginPct < 5.0;
            const currentSellerObj = game.sellers.find((s: any) => s.seller_id === audited.sellerId);
            if (currentSellerObj && audited.livePriceIdr > 0) {
              currentSellerObj.price_g2g_idr = audited.livePriceIdr;
              catalogModified = true;
            }
            if (shouldPause) {
              game.status = "paused";
              catalogModified = true;
            }

            const noBackupMsg = (
              `🚨 *[BAHAYA MARGIN / DISKON SUPPLIER HABIS]*\n`
              + `━━━━━━━━━━━━━━━━━━━━━━\n`
              + `🎮 *Game:* \`${game.title}\`\n`
              + `• Modal Baru: *Rp ${audited.livePriceIdr.toLocaleString("id-ID")}* (Lama: Rp ${audited.recordedPriceIdr.toLocaleString("id-ID")})\n`
              + `• Harga Jual Kini: *Rp ${Number(game.selling_price_shopee_idr || 0).toLocaleString("id-ID")}* (Margin: *${audited.liveMarginPct.toFixed(1)}%*)\n`
              + `💡 *Rekomendasi Harga Baru:* *Rp ${recommendedPrice.toLocaleString("id-ID")}*\n`
              + (shouldPause ? `🛡️ *Circuit Breaker:* Storefront di-PAUSE otomatis agar tidak kebobolan order rugi!\n` : "")
              + `━━━━━━━━━━━━━━━━━━━━━━\n`
              + `⚡ _Buka menu Price Guard di Dashboard untuk 1-Klik Update Harga & Export Excel Shopee._`
            );
            await sendTelegramAlert(noBackupMsg);
            await recordAlert({
              category: shouldPause ? "AUTO_PAUSED" : "DISCOUNT_ENDED",
              severity: shouldPause ? "critical" : "warning",
              title: shouldPause
                ? `Circuit Breaker Aktif: ${game.title}`
                : `Harga Naik Tanpa Cadangan: ${game.title}`,
              message: `Modal naik ke Rp ${audited.livePriceIdr.toLocaleString("id-ID")} (margin ${audited.liveMarginPct.toFixed(1)}%). ${
                shouldPause
                  ? "Produk dijeda di Storefront. Naikkan harga jual ke rekomendasi & update Shopee."
                  : "Tidak ada seller cadangan murah; segera sesuaikan harga jual."
              }`,
              game_id: game.id,
              game_title: game.title,
              old_cogs_idr: audited.recordedPriceIdr,
              new_cogs_idr: audited.livePriceIdr,
              current_selling_price_idr: game.selling_price_shopee_idr,
              recommended_selling_price_idr: recommendedPrice,
              current_margin_pct: audited.liveMarginPct,
              auto_paused: shouldPause,
              source: "cron_sentry",
            });
            failoverAlerts.push(game.id);
          }
        }
      }
    }

    if (catalogModified) {
      await writeAuthoritativeCatalog(catalog);
    }

    // Filter alerts
    const criticalItems = auditResults.filter((r) => r.health === "CRITICAL");
    const warningItems = auditResults.filter((r) => r.health === "WARNING");
    const safeCount = auditResults.filter((r) => r.health === "SAFE").length;

    const alertsSent: string[] = [...failoverAlerts];

    // Send Critical Alerts (0 Stock / Sold Out)
    for (const item of criticalItems) {
      const priceIdr = item.livePriceIdr;
      const priceStr = priceIdr > 0 ? `Rp ${priceIdr.toLocaleString("id-ID")}` : "-";
      const categoryUrl = getG2GGameCategoryUrl(item.gameTitle);
      const alertMsg = (
        `🚨 *[ALERT STOK KRITIS / SOLD OUT]*\n`
        + `━━━━━━━━━━━━━━━━━━━━━━\n`
        + `🎮 *Game:* \`${item.gameTitle}\`\n`
        + `👤 *Seller:* \`${item.sellerName}\` (${item.isOnline ? "🟢 Online" : "⚪ Offline"}) — ★ ${item.sellerRating}% • ${formatOrdersCompact(item.sellerOrders)} [${item.trustTier}]\n`
        + `🔴 *Sisa Stok:* *0 UNIT (HABIS)*\n`
        + `💵 *Harga Modal:* ${priceStr}\n`
        + `🔗 *Tautan Listing:* ${item.productUrl}\n`
        + `🌐 *Etalase Lengkap (Semua Seller):*\n${categoryUrl}\n\n`
        + `⚠️ *TINDAKAN CEPAT:* Segera matikan listing Shopee atau switch ke supplier cadangan di web dashboard!`
      );
      await sendTelegramAlert(alertMsg);
      if (item.isSelected) {
        await recordAlert({
          category: "STOCK_OUT",
          severity: "critical",
          title: `Stok Habis (0 Unit): ${item.gameTitle}`,
          message: `Seller terpilih ${item.sellerName} kehabisan stok. Segera ganti supplier atau nolkan stok Shopee via Mass Update.`,
          game_id: item.gameId,
          game_title: item.gameTitle,
          new_cogs_idr: item.livePriceIdr,
          current_margin_pct: item.liveMarginPct,
          source: "cron_sentry",
        });
      }
      alertsSent.push(item.offerId);
    }

    // Send Warning Alerts (Stock <= 4)
    for (const item of warningItems) {
      const priceIdr = item.livePriceIdr;
      const priceStr = priceIdr > 0 ? `Rp ${priceIdr.toLocaleString("id-ID")}` : "-";
      const categoryUrl = getG2GGameCategoryUrl(item.gameTitle);
      const alertMsg = (
        `🟡 *[ALERT STOK MENIPIS]*\n`
        + `━━━━━━━━━━━━━━━━━━━━━━\n`
        + `🎮 *Game:* \`${item.gameTitle}\`\n`
        + `👤 *Seller:* \`${item.sellerName}\` (${item.isOnline ? "🟢 Online" : "⚪ Offline"}) — ★ ${item.sellerRating}% • ${formatOrdersCompact(item.sellerOrders)} [${item.trustTier}]\n`
        + `⚠️ *Sisa Stok:* *HANYA ${item.availableQty} UNIT TERSISA!*\n`
        + `💵 *Harga Modal:* ${priceStr}\n`
        + `🔗 *Tautan Listing:* ${item.productUrl}\n`
        + `🌐 *Etalase Lengkap (Semua Seller):*\n${categoryUrl}\n\n`
        + `💡 *Saran:* Pantau pesanan masuk atau persiapkan supplier alternatif di web dashboard.`
      );
      await sendTelegramAlert(alertMsg);
      alertsSent.push(item.offerId);
    }

    // Auto-check Shopee Mass Update Delta (tiap 4/8 jam run Sentry)
    const liveShopeeStore = await readShopeeLiveProducts().catch(() => null);
    const enrichedForDiff = catalog.map(calculateItemMetrics);
    const allDiffs = liveShopeeStore
      ? computeShopeeMassUpdateDiffs({ liveStore: liveShopeeStore, catalogItems: enrichedForDiff })
      : [];
    const salesDeltaItems = allDiffs.filter((d) => d.needs_sales_sync);
    const dtsDeltaItems = allDiffs.filter((d) => d.needs_dts_sync && !d.is_legacy_duplicate);
    const archiveDeltaItems = allDiffs.filter((d) => d.needs_republish_archive);

    if (salesDeltaItems.length > 0 && (catalogModified || forceAlert)) {
      const previewList = salesDeltaItems
        .slice(0, 6)
        .map((d) => `• \`${d.product_name}\`: ${d.delta_reasons.join(" | ")}`)
        .join("\n");
      const deltaTelegramMsg =
        `📦 *[AUTO-DELTA MASS UPDATE SHOPEE SIAP]*\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        `Terdeteksi *${salesDeltaItems.length} SKU Shopee* mengalami perubahan stok/harga supplier:\n` +
        `${previewList}\n` +
        (salesDeltaItems.length > 6 ? `• _...dan ${salesDeltaItems.length - 6} SKU lainnya_\n` : "") +
        `\n⚡ *Aksi:* Buka *Shopee Launchpad → Mass Update (Informasi Penjualan)* untuk 1-klik download .xlsx Delta & upload ke Seller Centre.` +
        (archiveDeltaItems.length > 0
          ? `\n🗂️ + *${archiveDeltaItems.length} produk* siap diarsipkan via template *Tampilkan Ulang / Arsipkan*.`
          : "");
      await sendTelegramAlert(deltaTelegramMsg);
      await recordAlert({
        category: salesDeltaItems.some((d) => d.target_stock === 0) ? "STOCK_OUT" : "PRICE_SPIKE",
        severity: salesDeltaItems.some((d) => d.target_stock === 0) ? "critical" : "warning",
        title: `Delta Mass Update Siap (${salesDeltaItems.length} Produk Shopee)`,
        message: `Sentry mendeteksi ${salesDeltaItems.length} perubahan stok/harga supplier yang belum disinkronkan ke Shopee. Download file Sales Info Delta di Mass Update Studio.`,
        source: "cron_sentry",
      });
    }

    // If heartbeat requested or force alert
    if ((heartbeat || forceAlert) && alertsSent.length === 0) {
      const hbMsg = (
        `🛡️ *[LAPORAN MARKET SENTRY 24/7]*\n`
        + `━━━━━━━━━━━━━━━━━━━━━━\n`
        + `Status: 🟢 SEMUA STOK AMAN\n`
        + `• Total Seller Diaudit: *${auditResults.length} Seller*\n`
        + `• 🟢 Stok Aman: *${safeCount} Seller*\n`
        + `• 🟡 Stok Menipis: *${warningItems.length} Seller*\n`
        + `• 🔴 Stok Habis: *${criticalItems.length} Seller*\n`
        + `• 📦 Antrean Delta Mass Update Shopee: *${salesDeltaItems.length} SKU*\n`
        + `━━━━━━━━━━━━━━━━━━━━━━\n`
        + `⚡ _Audit otonom dijalankan live dari server cloud Akshara._`
      );
      await sendTelegramAlert(hbMsg);
    }

    return NextResponse.json({
      status: "success",
      timestamp: new Date().toISOString(),
      auditedCount: auditResults.length,
      safeCount,
      warningCount: warningItems.length,
      criticalCount: criticalItems.length,
      shopeeDelta: {
        salesCount: salesDeltaItems.length,
        dtsCount: dtsDeltaItems.length,
        archiveCount: archiveDeltaItems.length,
        items: salesDeltaItems.slice(0, 15).map((d) => ({
          product_id: d.product_id,
          catalog_id: d.catalog_id,
          name: d.product_name,
          shopee_price: d.shopee_price_idr,
          target_price: d.target_price_idr,
          shopee_stock: d.shopee_stock,
          target_stock: d.target_stock,
          reasons: d.delta_reasons,
        })),
      },
      alertsDispatched: alertsSent.length,
      alerts: [...criticalItems, ...warningItems].map((i) => ({
        game: i.gameTitle,
        seller: i.sellerName,
        offerId: i.offerId,
        stock: i.availableQty,
        url: i.productUrl,
        health: i.health,
      })),
    });
  } catch (error: any) {
    console.error("[Cron Sentry Error]:", error);
    await recordAlert({
      category: "TECH_INCIDENT",
      severity: "critical",
      title: "Cron Market Sentry Gagal Berjalan",
      message: error?.message || "Terjadi gangguan saat memeriksa harga & stok supplier.",
      source: "cron_sentry",
    }).catch(() => {});
    return NextResponse.json({ status: "error", message: error.message }, { status: 500 });
  }
}
