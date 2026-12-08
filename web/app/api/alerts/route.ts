import { NextRequest, NextResponse } from "next/server";
import {
  readAlerts,
  recordAlert,
  resolveAlert,
  resolveAlertsForGame,
  resolveAlertsWhere,
  resolveAllAlerts,
  readLastAlertScanAt,
  saveLastAlertScanAt,
} from "@/lib/alerts";
import {
  readAuthoritativeCatalog,
  writeAuthoritativeCatalog,
  calculateItemMetrics,
  readShopeeLiveProducts,
} from "@/lib/catalog";
import { fetchG2GLiveOffer, fetchUsdToIdrRate, extractG2GOfferId } from "@/lib/g2gStock";
import { fetchEnebaDirectProductJsonLd } from "@/lib/marketResearch";
import { calculateShopeeEconomics, calculateTargetSellingPrice } from "@/lib/pricing";
import { generateShopeeMassUpdateWorkbook, ShopeeMassProductInput } from "@/lib/shopeeMassUpload";
import { evaluateSteamAccountFreshness, isSteamAccountProduct } from "@/lib/sellerTrust";
import { isDbConfigured, queryDb } from "@/lib/db";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const AUTO_SCAN_INTERVAL_MS = 15 * 60 * 1000;
let activeScanPromise: Promise<{
  checkedCount: number;
  triggeredCount: number;
  failoverCount: number;
  lastScanAt: string;
}> | null = null;

function isGameActiveForScan(game: any): boolean {
  const st = String(game?.status || "active").toLowerCase();
  return st !== "archived" && st !== "paused";
}

function resolveMarginThreshold(game: any): number {
  const target = Number(game?.target_margin_pct ?? 18);
  return Math.max(4, Math.min(12, target - 3));
}

async function runBatchPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let idx = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const current = idx++;
      out[current] = await worker(items[current]);
    }
  });
  await Promise.all(runners);
  return out;
}

async function runLiveAlertScan(): Promise<{
  checkedCount: number;
  triggeredCount: number;
  failoverCount: number;
  lastScanAt: string;
}> {
  if (activeScanPromise) return activeScanPromise;

  activeScanPromise = (async () => {
    const scanStartedIso = new Date().toISOString();
    try {
      if (isDbConfigured()) {
        try {
          await queryDb("SELECT 1 as ok");
        } catch (dbErr: any) {
          await recordAlert({
            category: "TECH_INCIDENT",
            severity: "critical",
            title: "Koneksi Database Supabase Bermasalah",
            message: dbErr?.message || "Ping PostgreSQL gagal.",
            source: "auto_scan",
          });
        }
      }

      const [catalog, liveShopeeStore, fxRate] = await Promise.all([
        readAuthoritativeCatalog(),
        readShopeeLiveProducts().catch(() => null),
        fetchUsdToIdrRate(),
      ]);

      const activeGames = catalog.filter(isGameActiveForScan);
      const activeGameIds = new Set(activeGames.map((g: any) => String(g.id)));

      // Resolve stale alerts whose games are archived/paused, deleted, or already repriced upward
      const gameById = new Map(activeGames.map((g: any) => [String(g.id), g]));
      await resolveAlertsWhere((a) => {
        if (!a.game_id) return false;
        const g = gameById.get(String(a.game_id));
        if (!g) return true;
        if (
          a.current_selling_price_idr &&
          Number(g.selling_price_shopee_idr || 0) > Number(a.current_selling_price_idr) + 1000
        ) {
          return true;
        }
        return false;
      });

      // Map actual live Shopee prices so thin-margin checks use the lowest real price
      const shopeePriceByCatalogId = new Map<string, number>();
      if (liveShopeeStore?.products) {
        for (const p of Object.values(liveShopeeStore.products) as any[]) {
          if (!p?.is_legacy_duplicate && Number(p?.stock_shopee || 0) > 0 && p?.catalog_id) {
            const existing = shopeePriceByCatalogId.get(String(p.catalog_id));
            const pPrice = Number(p.price_shopee_idr || 0);
            if (pPrice > 0 && (!existing || pPrice < existing)) {
              shopeePriceByCatalogId.set(String(p.catalog_id), pPrice);
            }
          }
        }
      }

      let catalogModified = false;
      let checkedCount = 0;
      let triggeredCount = 0;
      let failoverCount = 0;

      await runBatchPool(activeGames, 6, async (game: any) => {
        const sellers = Array.isArray(game.sellers) ? game.sellers : [];
        const sel = sellers.find((s: any) => s.seller_id === game.selected_seller_id) || sellers[0];
        if (!sel) return;

        const offerId = extractG2GOfferId(sel.offer_id || sel.profile_url);
        const enebaUrl =
          typeof sel.profile_url === "string" && sel.profile_url.includes("eneba.com/")
            ? sel.profile_url
            : "";

        const recordedCogs = Number(sel.price_g2g_idr || 0);
        let livePrice = recordedCogs;
        let liveStock = Number(sel.stock || 0);
        let liveOnline = true;
        let liveStatusStr = String(sel.live_status || "live");
        let fetchFailed = false;

        if (offerId) {
          checkedCount += 1;
          try {
            const live = await fetchG2GLiveOffer(offerId);
            if (live.error || live.status === "unknown") {
              fetchFailed = true;
            } else {
              if (live.price_idr > 0) livePrice = live.price_idr;
              else if (live.price_usd > 0) livePrice = Math.ceil(live.price_usd * fxRate * 1.02);
              liveStock = typeof live.available_qty === "number" ? live.available_qty : 0;
              liveOnline = live.status === "live";
              liveStatusStr = live.status;

              if (sel.stock !== liveStock || sel.live_status !== live.status) {
                sel.stock = liveStock;
                sel.is_sold_out = live.is_sold_out;
                sel.is_online = live.is_online;
                sel.live_status = live.status;
                sel.live_synced_at = live.synced_at;
                catalogModified = true;
              }
            }
          } catch {
            fetchFailed = true;
          }
        } else if (enebaUrl) {
          checkedCount += 1;
          try {
            const enLive = await fetchEnebaDirectProductJsonLd(enebaUrl);
            if (enLive && enLive.landed_cost_idr > 0) {
              livePrice = enLive.landed_cost_idr;
              liveStock = 999;
              liveOnline = true;
              liveStatusStr = "live";
              if (Math.abs(livePrice - recordedCogs) >= 1000) {
                sel.price_g2g_idr = livePrice;
                catalogModified = true;
              }
            } else if (enLive === null) {
              // Keep existing Eneba data on anti-bot HTML miss without falsely pausing
              return;
            }
          } catch {
            return;
          }
        } else {
          return;
        }

        if (fetchFailed) {
          await recordAlert({
            category: "TECH_INCIDENT",
            severity: "warning",
            title: `Gagal Sinkron Live Supplier: ${game.title}`,
            message: `Endpoint G2G tidak mengembalikan status live untuk offer ${offerId} (${sel.seller_name}). Data katalog dipertahankan.`,
            game_id: game.id,
            game_title: game.title,
            source: "auto_scan",
          });
          return;
        }

        const effectiveSellPrice = Math.min(
          Number(game.selling_price_shopee_idr || 0) || Infinity,
          shopeePriceByCatalogId.get(String(game.id)) || Infinity
        );
        const sellingPrice = Number.isFinite(effectiveSellPrice)
          ? effectiveSellPrice
          : Number(game.selling_price_shopee_idr || 0);

        const marginFloor = resolveMarginThreshold(game);

        // 1. Handle delisted / sold-out primary supplier with LIVE backup failover before pausing
        if (liveStock <= 0 || !liveOnline) {
          const isSteam = isSteamAccountProduct(game.platform, game.category, game.title);
          const candidateBackups = sellers.filter((s: any) => s.seller_id !== sel.seller_id);
          const evaluatedBackups: Array<{
            seller: any;
            cogs: number;
            stock: number;
            margin: number;
            isFresh: boolean;
            isInstant: boolean;
          }> = [];

          for (const b of candidateBackups) {
            const bOfferId = extractG2GOfferId(b.offer_id || b.profile_url);
            let bPrice = Number(b.price_g2g_idr || 0);
            let bStock = Number(b.stock || 0);
            let bOnline = true;
            let bInstant = Boolean(b.is_instant_delivery && b.instant_verified_2x);

            if (bOfferId) {
              try {
                const bLive = await fetchG2GLiveOffer(bOfferId);
                if (bLive.error || bLive.status !== "live" || bLive.available_qty <= 0) {
                  bOnline = false;
                  b.live_status = bLive.status;
                  b.stock = 0;
                } else {
                  if (bLive.price_idr > 0) bPrice = bLive.price_idr;
                  else if (bLive.price_usd > 0) bPrice = Math.ceil(bLive.price_usd * fxRate * 1.02);
                  bStock = bLive.available_qty;
                  bInstant = Boolean(bLive.instant_verified_2x);
                  b.price_g2g_idr = bPrice;
                  b.stock = bStock;
                  b.live_status = "live";
                  b.live_synced_at = bLive.synced_at;
                }
              } catch {
                bOnline = false;
              }
            } else if (typeof b.profile_url === "string" && b.profile_url.includes("eneba.com/")) {
              bOnline = bStock > 0;
            }

            if (!bOnline || bStock <= 0 || bPrice <= 0) continue;
            const freshInfo = b.offer_title
              ? evaluateSteamAccountFreshness(b.offer_title).fresh_status
              : b.fresh_status || "unverified";
            if (isSteam && freshInfo === "risky_played") continue;

            const bEco = calculateShopeeEconomics({
              sellingPriceIdr: sellingPrice,
              cogsIdr: bPrice,
              presetId: "reguler",
              packagingCostIdr: 0,
            });
            evaluatedBackups.push({
              seller: b,
              cogs: bPrice,
              stock: bStock,
              margin: bEco.netMarginPct,
              isFresh: b.fresh_status === "verified_fresh" || freshInfo === "verified_fresh",
              isInstant: bInstant,
            });
          }

          evaluatedBackups.sort((a, b) => {
            if (isSteam && a.isFresh !== b.isFresh) return a.isFresh ? -1 : 1;
            if (a.isInstant !== b.isInstant) return a.isInstant ? -1 : 1;
            return b.margin - a.margin;
          });

          const viableBackup = evaluatedBackups.find((b) => b.margin >= 3.0);
          if (viableBackup) {
            failoverCount += 1;
            triggeredCount += 1;
            game.selected_seller_id = viableBackup.seller.seller_id;
            const vEco = calculateShopeeEconomics({
              sellingPriceIdr: sellingPrice,
              cogsIdr: viableBackup.cogs,
              presetId: "reguler",
              packagingCostIdr: 0,
            });
            viableBackup.seller.cogs_net_idr = vEco.cogsNetIdr;
            viableBackup.seller.qris_fee_idr = vEco.qrisFeeIdr;
            viableBackup.seller.net_profit_idr = vEco.netProfitIdr;
            viableBackup.seller.net_margin_pct = vEco.netMarginPct;
            catalogModified = true;

            const recPrice = calculateTargetSellingPrice({
              cogsIdr: Math.round(viableBackup.cogs * 1.007),
              presetId: "reguler",
              packagingCostIdr: 0,
              targetMarginPct: Number(game.target_margin_pct || 18),
            });
            const isThin = viableBackup.margin < marginFloor;
            await recordAlert({
              category: isThin ? "PRICE_SPIKE" : "STOCK_OUT",
              severity: isThin ? "warning" : "info",
              title: isThin
                ? `Supplier Utama ${liveStatusStr === "delisted" ? "Hilang" : "Habis"} -> Pindah Cadangan (Margin Tipis): ${game.title}`
                : `Auto-Failover Supplier: ${game.title}`,
              message: `${sel.seller_name} (${offerId || "utama"}) ${liveStatusStr === "delisted" ? "delisted/hilang di G2G" : "stok habis"}. Otomatis dipindah ke ${viableBackup.seller.seller_name} (Rp ${viableBackup.cogs.toLocaleString("id-ID")}, stok ${viableBackup.stock}, margin ${viableBackup.margin.toFixed(1)}%). ${isThin ? `Pertimbangkan sesuaikan harga jual ke ~Rp ${recPrice.toLocaleString("id-ID")} (perhatikan efek voucher toko).` : ""}`,
              game_id: game.id,
              game_title: game.title,
              old_cogs_idr: recordedCogs,
              new_cogs_idr: viableBackup.cogs,
              current_selling_price_idr: sellingPrice,
              recommended_selling_price_idr: recPrice,
              current_margin_pct: viableBackup.margin,
              auto_paused: false,
              source: "auto_scan",
            });
            return;
          }

          // No healthy backup exists -> Circuit breaker pause
          triggeredCount += 1;
          game.status = "paused";
          catalogModified = true;
          const fallbackCogs = evaluatedBackups[0]?.cogs || livePrice;
          const recPrice = calculateTargetSellingPrice({
            cogsIdr: Math.round(fallbackCogs * 1.007),
            presetId: "reguler",
            packagingCostIdr: 0,
            targetMarginPct: Number(game.target_margin_pct || 18),
          });
          await recordAlert({
            category: "STOCK_OUT",
            severity: "critical",
            title: `Stok Supplier Habis / Delisted: ${game.title}`,
            message: `${sel.seller_name} (${liveStatusStr}) tidak tersedia dan tidak ada cadangan yang aman/untung. Storefront otomatis di-pause agar tidak kebobolan order.`,
            game_id: game.id,
            game_title: game.title,
            old_cogs_idr: recordedCogs,
            new_cogs_idr: fallbackCogs,
            current_selling_price_idr: sellingPrice,
            recommended_selling_price_idr: recPrice,
            current_margin_pct: evaluatedBackups[0]?.margin ?? 0,
            auto_paused: true,
            source: "auto_scan",
          });
          return;
        }

        // 2. Primary seller is live -> verify price spike / margin floor
        const eco = calculateShopeeEconomics({
          sellingPriceIdr: sellingPrice,
          cogsIdr: livePrice,
          presetId: "reguler",
          packagingCostIdr: 0,
        });
        const recommendedPrice = calculateTargetSellingPrice({
          cogsIdr: eco.cogsNetIdr,
          presetId: "reguler",
          packagingCostIdr: 0,
          targetMarginPct: Number(game.target_margin_pct || 18),
        });

        const priceHiked = recordedCogs > 0 && livePrice > recordedCogs * 1.1;
        const marginDanger = eco.netMarginPct < marginFloor;

        if (priceHiked || marginDanger) {
          triggeredCount += 1;
          const shouldAutoPause = eco.netMarginPct < 3;
          if (shouldAutoPause) {
            game.status = "paused";
            catalogModified = true;
          }
          if (livePrice > 0 && Math.abs(livePrice - recordedCogs) > 500) {
            sel.price_g2g_idr = livePrice;
            catalogModified = true;
          }
          await recordAlert({
            category: shouldAutoPause ? "AUTO_PAUSED" : priceHiked ? "DISCOUNT_ENDED" : "PRICE_SPIKE",
            severity: shouldAutoPause ? "critical" : "warning",
            title: shouldAutoPause
              ? `Circuit Breaker Aktif: ${game.title}`
              : `Margin Tipis / Harga Naik: ${game.title}`,
            message: `Modal ${sel.seller_name} kini Rp ${livePrice.toLocaleString("id-ID")} (margin kotor Shopee ${eco.netMarginPct.toFixed(1)}% sebelum voucher). ${
              shouldAutoPause
                ? "Produk otomatis di-pause dari Storefront agar tidak rugi."
                : "Disarankan menyesuaikan harga jual Shopee atau mengganti supplier."
            }`,
            game_id: game.id,
            game_title: game.title,
            old_cogs_idr: recordedCogs,
            new_cogs_idr: livePrice,
            current_selling_price_idr: sellingPrice,
            recommended_selling_price_idr: recommendedPrice,
            current_margin_pct: eco.netMarginPct,
            auto_paused: shouldAutoPause,
            source: "auto_scan",
          });
        } else {
          // Game is healthy -> auto-resolve any lingering old price/stock alerts for it
          await resolveAlertsForGame(game.id);
        }
      });

      if (catalogModified) {
        await writeAuthoritativeCatalog(catalog, { syncAllGamesToDb: true });
      }
      await saveLastAlertScanAt(scanStartedIso);

      return {
        checkedCount,
        triggeredCount,
        failoverCount,
        lastScanAt: scanStartedIso,
      };
    } finally {
      activeScanPromise = null;
    }
  })();

  return activeScanPromise;
}

export async function GET(req: NextRequest) {
  try {
    const forceAuto = req.nextUrl.searchParams.get("auto") === "1";
    const skipAuto = req.nextUrl.searchParams.get("auto") === "0";
    let lastScanAt = await readLastAlertScanAt();
    let autoScanned = false;

    const ageMs = lastScanAt ? Date.now() - Date.parse(lastScanAt) : Infinity;
    if (!skipAuto && (forceAuto || !lastScanAt || !Number.isFinite(ageMs) || ageMs > AUTO_SCAN_INTERVAL_MS)) {
      const scanRes = await runLiveAlertScan();
      lastScanAt = scanRes.lastScanAt;
      autoScanned = true;
    }

    const alerts = await readAlerts();
    const active = alerts.filter((a) => !a.resolved);
    const criticalCount = active.filter((a) => a.severity === "critical").length;
    return NextResponse.json(
      {
        status: "success",
        unreadCount: active.length,
        criticalCount,
        lastScanAt,
        autoScanned,
        alerts,
      },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0" } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { status: "error", message: err?.message || "Gagal memuat notifikasi." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body.action || "");

    if (action === "resolve") {
      const ok = await resolveAlert(String(body.id || ""));
      return NextResponse.json({ status: ok ? "success" : "not_found" });
    }

    if (action === "resolve_all") {
      const count = await resolveAllAlerts();
      return NextResponse.json({ status: "success", resolvedCount: count });
    }

    if (action === "reprice_game") {
      const gameId = String(body.gameId || "").trim();
      const newPrice = Math.max(1000, Math.round(Number(body.newSellingPriceIdr || 0)));
      const unpause = body.unpause !== false;
      if (!gameId || newPrice <= 0) {
        return NextResponse.json(
          { status: "error", message: "gameId & harga baru wajib diisi." },
          { status: 400 }
        );
      }

      const catalog = await readAuthoritativeCatalog();
      const target = catalog.find((g: any) => g.id === gameId);
      if (!target) {
        return NextResponse.json(
          { status: "error", message: "Game tidak ditemukan di katalog." },
          { status: 404 }
        );
      }

      target.selling_price_shopee_idr = newPrice;
      if (unpause) {
        target.status = "active";
      }
      await writeAuthoritativeCatalog(catalog, { changedGameIds: [gameId] });
      if (body.alertId) {
        await resolveAlert(String(body.alertId));
      } else {
        await resolveAlertsForGame(gameId);
      }

      return NextResponse.json({
        status: "success",
        message: `Harga "${target.title}" diperbarui ke Rp ${newPrice.toLocaleString("id-ID")} (Storefront aktif).`,
      });
    }

    if (action === "toggle_pause") {
      const gameId = String(body.gameId || "").trim();
      const paused = Boolean(body.paused);
      const catalog = await readAuthoritativeCatalog();
      const target = catalog.find((g: any) => g.id === gameId);
      if (!target) {
        return NextResponse.json(
          { status: "error", message: "Game tidak ditemukan di katalog." },
          { status: 404 }
        );
      }
      target.status = paused ? "paused" : "active";
      await writeAuthoritativeCatalog(catalog, { changedGameIds: [gameId] });
      return NextResponse.json({
        status: "success",
        gameStatus: target.status,
        message: paused
          ? `"${target.title}" dijeda dari Storefront.`
          : `"${target.title}" diaktifkan kembali di Storefront.`,
      });
    }

    if (action === "export_shopee_update") {
      const gameIds: string[] = Array.isArray(body.gameIds) ? body.gameIds : [];
      const catalog = await readAuthoritativeCatalog();
      const alerts = await readAlerts();
      const activeAlertGameIds = new Set(
        alerts
          .filter((a) => !a.resolved && a.game_id)
          .map((a) => String(a.game_id))
      );

      const targetIds = gameIds.length > 0 ? new Set(gameIds) : activeAlertGameIds;
      const filtered = catalog
        .filter((g: any) => targetIds.has(g.id))
        .map(calculateItemMetrics);

      if (filtered.length === 0) {
        return NextResponse.json(
          { status: "error", message: "Tidak ada produk terdampak yang dipilih untuk export Mass Update." },
          { status: 400 }
        );
      }

      const items: ShopeeMassProductInput[] = filtered.map((g: any) => {
        const sellers = Array.isArray(g.sellers) ? g.sellers : [];
        const sel = sellers.find((s: any) => s.seller_id === g.selected_seller_id) || sellers[0];
        const rawStock = Number(sel?.stock || 0);
        const isPaused = String(g.status || "active").toLowerCase() === "paused";
        const safeStock = isPaused || rawStock <= 0 ? 0 : Math.max(1, Math.min(25, Math.floor(rawStock * 0.7)));
        return {
          id: g.id,
          title: g.title,
          platform: g.platform || "Steam",
          category_type: g.category || "Digital License",
          shopee_category_id: "101090",
          seo_title: g.title,
          description: "",
          price_idr: g.selling_price_shopee_idr || 99000,
          stock: safeStock,
          sku_parent: g.id,
          cover_image_url: "",
        };
      });

      const buffer = await generateShopeeMassUpdateWorkbook(items);
      const dateTag = new Date().toISOString().slice(0, 10);
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="shopee-price-guard-update-${dateTag}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }

    if (action === "scan_now") {
      const scanRes = await runLiveAlertScan();
      const alerts = await readAlerts();
      return NextResponse.json({
        status: "success",
        checkedCount: scanRes.checkedCount,
        triggeredCount: scanRes.triggeredCount,
        failoverCount: scanRes.failoverCount,
        lastScanAt: scanRes.lastScanAt,
        alerts,
      });
    }

    return NextResponse.json({ status: "error", message: "Aksi tidak dikenal." }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { status: "error", message: err?.message || "Gagal memproses aksi alert." },
      { status: 500 }
    );
  }
}
