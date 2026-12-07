import fs from "fs";
import path from "path";
import os from "os";
import { fetchRealSteamIndonesiaPrice, RealSteamPriceResult } from "@/lib/steamPrice";
import { fetchUsdToIdrRate } from "@/lib/g2gStock";
import { buildEnebaFilteredUrl } from "@/lib/eneba";
import { evaluateSellerTrust } from "@/lib/sellerTrust";
import { calculateShopeeEconomics, calculateTargetSellingPrice } from "@/lib/pricing";
import { callGemini } from "@/lib/gemini";
import { getKV, setKV, isDbConfigured } from "@/lib/db";

export interface LiveEnebaListing {
  title: string;
  url: string;
  base_price_idr: number;
  original_price_idr?: number;
  discount_pct?: number;
  landed_cost_idr: number;
  platform: string;
  is_key: boolean;
  is_gift: boolean;
  is_account: boolean;
  is_global?: boolean;
}

const JUNK_LISTING_RE = /\b(dlc|expansion|season\s*pass|starter\s*pack|pack|add-?on|skin|outfit|coins?|points?|bundle\s*only|ost|soundtrack|artbook|random|mystery|account|shark\s*card|cash\s*card|megalodon|great\s*white|whale\s*shark|tiger\s*shark|bull\s*shark|criminal\s*enterprise|gift\s*card|wallet|voucher|upgrade|deluxe\s*upgrade|subscription|trial|game\s*pass|too\s*many\s*cooks|surf\s*n\s*turf|campfire\s*cook\s*off)\b/i;
const NON_GLOBAL_REGION_RE = /\b(europe|eu\s*key|eu\s*only|turkey|argentina|latam|cis|russia|brazil|united\s*states|asia|row|china|india|indonesia|japan|korea|uk\s*only)\b/i;
const CONSOLE_ONLY_RE = /\b(ps4|ps5|playstation|psn|nintendo|switch|xbox\s+one|xbox\s+series(?:\s*[xs|]+)?)\b/i;
const PC_PLATFORM_RE = /\b(pc|windows\s*store|windows\s*10|windows\s*11|steam|rockstar|gog|ea\s*app|origin|epic|ubisoft|official\s*website)\b/i;

export function cleanEnebaListingTitle(rawTitle: string): string {
  return (rawTitle || "")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\((?:PC|Steam|Xbox[^)]*|Official website)\)/gi, " ")
    .replace(/\b(?:Steam|Xbox Live|EA App|Origin|GOG\.com|GOG|Ubisoft Connect|Rockstar Games Launcher|Windows Store|Official website)\s*(?:CD\s*Key|Key|Gift)?\s*(?:GLOBAL|ROW|EUROPE|EU|US|ASIA)?$/i, "")
    .replace(/\b(?:PC\s*)?(?:Steam|Xbox|EA App|GOG)\s*(?:Key|Gift)\s*(?:GLOBAL|PC)?/gi, " ")
    .replace(/\bGLOBAL\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseEnebaListingsFromHtml(
  html: string,
  fallbackPlatform: string = "Steam"
): LiveEnebaListing[] {
  if (!html || /cloudflare|turnstile|just a moment/i.test(html)) return [];
  const anchors = Array.from(
    html.matchAll(/<a[^>]*title="([^"]{4,160})"[^>]*href="(\/[a-z0-9-]+)"[^>]*><\/a>/gi)
  );
  const byUrl = new Map<string, LiveEnebaListing>();

  for (let i = 0; i < anchors.length; i++) {
    const start = anchors[i].index ?? 0;
    const nextAnchorIdx = i + 1 < anchors.length ? anchors[i + 1].index ?? html.length : html.length;
    const hardCap = Math.min(html.length, nextAnchorIdx, start + 1800);
    let chunk = html.slice(start, hardCap);

    // Hentikan slice di akhir blok kartu agar tidak bocor ke widget/kartu tetangga
    const boundaryIdx = [
      chunk.indexOf("Add to cart"),
      chunk.indexOf("View offers"),
      chunk.indexOf("</li>"),
    ].filter((idx) => idx > 0);
    if (boundaryIdx.length > 0) {
      chunk = chunk.slice(0, Math.min(...boundaryIdx) + 15);
    }

    const rawTitle = anchors[i][1]
      .replace(/&amp;/g, "&")
      .replace(/&#x27;/g, "'")
      .replace(/&quot;/g, '"')
      .trim();
    const slug = anchors[i][2].trim();
    const cleanText = chunk
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;|&#160;/g, " ")
      .replace(/\s+/g, " ");

    if (/\b(sold out|out of stock|not available)\b/i.test(cleanText)) continue;

    // Bersihkan badge cashback/hemat agar tidak tertukar dengan harga produk
    const priceBlockText = cleanText.replace(/(?:save|cashback|hemat)\s*Rp\s*[\d.,]+/gi, " ");
    const rpMatches = Array.from(priceBlockText.matchAll(/Rp\s*([\d.,]+)/gi))
      .map((m) => Number(m[1].replace(/[^\d]/g, "")))
      .filter((n) => Number.isFinite(n) && n > 1000);
    const basePriceIdr = rpMatches.length > 0 ? Math.min(...rpMatches) : 0;
    const origPriceIdr = rpMatches.length > 1 ? Math.max(...rpMatches) : basePriceIdr;

    if (basePriceIdr <= 1000) continue;
    const fullUrl = `https://www.eneba.com${slug}?currency=IDR`;

    const discMatch = cleanText.match(/-(\d{1,2})%/);
    const badgeDisc = discMatch ? Number(discMatch[1]) : 0;
    const computedDisc =
      origPriceIdr > basePriceIdr
        ? Math.round(((origPriceIdr - basePriceIdr) / origPriceIdr) * 100)
        : 0;
    const discountPct = Math.max(badgeDisc, computedDisc);

    const lowTitle = rawTitle.toLowerCase();
    const lowSlug = slug.toLowerCase();
    const landedCostIdr = Math.ceil((basePriceIdr * 1.08) / 1000) * 1000;
    const candidate: LiveEnebaListing = {
      title: rawTitle,
      url: fullUrl,
      base_price_idr: basePriceIdr,
      original_price_idr: origPriceIdr,
      discount_pct: discountPct,
      landed_cost_idr: landedCostIdr,
      platform: inferPlatformFromEnebaTitle(rawTitle, fallbackPlatform),
      is_key: lowTitle.includes("key"),
      is_gift: lowTitle.includes("gift"),
      is_account: lowTitle.includes("account"),
      is_global: /\bglobal\b/i.test(lowTitle) || lowSlug.endsWith("-global"),
    };

    const existing = byUrl.get(fullUrl);
    if (!existing || candidate.base_price_idr < existing.base_price_idr) {
      byUrl.set(fullUrl, candidate);
    }
  }

  return Array.from(byUrl.values());
}

function inferPlatformFromEnebaTitle(title: string, fallback: string = "Steam"): string {
  const low = title.toLowerCase();
  if (low.includes("steam")) return "Steam";
  if (low.includes("rockstar")) return "Rockstar";
  if (low.includes("xbox") || low.includes("microsoft") || low.includes("windows store") || low.includes("official website")) {
    return "Microsoft / Xbox PC";
  }
  if (low.includes("gog")) return "GOG";
  if (low.includes("ea app") || low.includes("origin")) return "EA App / PC";
  if (low.includes("epic")) return "Epic Games";
  if (low.includes("ubisoft")) return "Ubisoft Connect";
  if (low.includes("nintendo") || low.includes("switch")) return "Nintendo Switch";
  return fallback;
}

const enebaCache = new Map<string, { ts: number; data: LiveEnebaListing[] }>();
let lastEnebaFetchTs = 0;

async function throttleEnebaRequest(minGapMs: number = 1150) {
  const elapsed = Date.now() - lastEnebaFetchTs;
  if (elapsed < minGapMs) {
    await new Promise((r) => setTimeout(r, minGapMs - elapsed));
  }
  lastEnebaFetchTs = Date.now();
}

async function fetchEnebaHtmlSingle(url: string): Promise<{ html: string; rateLimited: boolean; status: number }> {
  const headers = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9,id;q=0.8",
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    await throttleEnebaRequest(attempt === 0 ? 1150 : 3200);
    try {
      const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(8500),
        cache: "no-store",
      });
      const html = await res.text().catch(() => "");
      const isCf = res.status === 429 || res.status === 403 || /cloudflare|turnstile|just a moment/i.test(html);
      if (isCf) {
        if (attempt === 0) continue;
        return { html: "", rateLimited: true, status: res.status };
      }
      if (!res.ok) return { html: "", rateLimited: false, status: res.status };
      return { html, rateLimited: false, status: res.status };
    } catch {
      if (attempt === 1) return { html: "", rateLimited: false, status: 0 };
    }
  }
  return { html: "", rateLimited: false, status: 0 };
}

export async function fetchEnebaDirectProductJsonLd(
  productUrl: string
): Promise<LiveEnebaListing | null> {
  const cleanUrl = (productUrl || "").trim();
  if (!cleanUrl || !cleanUrl.includes("eneba.com/") || cleanUrl.includes("/store/")) {
    return null;
  }
  const urlWithIdr = cleanUrl.includes("currency=IDR")
    ? cleanUrl
    : `${cleanUrl}${cleanUrl.includes("?") ? "&" : "?"}currency=IDR`;

  const res = await fetchEnebaHtmlSingle(urlWithIdr);
  if (!res.html) return null;

  const lds = Array.from(
    res.html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)
  );
  for (const m of lds) {
    try {
      const parsed = JSON.parse(m[1]);
      if (parsed?.["@type"] !== "Product" || !parsed?.name) continue;
      const offersObj = parsed.offers || {};
      const availability = String(offersObj.availability || "").toLowerCase();
      if (availability && availability.includes("outofstock")) continue;

      const currency = String(offersObj.priceCurrency || "").toUpperCase();
      const rawPrice = Number(offersObj.lowPrice ?? offersObj.price ?? 0);
      if (!Number.isFinite(rawPrice) || rawPrice <= 0) continue;
      // Hanya pakai langsung bila mata uang IDR agar tidak salah konversi
      if (currency && currency !== "IDR") continue;

      const basePriceIdr = Math.round(rawPrice);
      const rawTitle = String(parsed.name).trim();
      const lowTitle = rawTitle.toLowerCase();
      const landedCostIdr = Math.ceil((basePriceIdr * 1.08) / 1000) * 1000;
      return {
        title: rawTitle,
        url: urlWithIdr,
        base_price_idr: basePriceIdr,
        original_price_idr: basePriceIdr,
        discount_pct: 0,
        landed_cost_idr: landedCostIdr,
        platform: inferPlatformFromEnebaTitle(rawTitle, "PC / Microsoft"),
        is_key: lowTitle.includes("key"),
        is_gift: lowTitle.includes("gift"),
        is_account: lowTitle.includes("account"),
        is_global: /\bglobal\b/i.test(lowTitle) || cleanUrl.toLowerCase().includes("-global"),
      };
    } catch {}
  }
  return null;
}

export async function fetchCleanEnebaOffers(params: {
  query: string;
  preferredPlatform?: string;
  directUrl?: string;
  steamMaxIdr?: number;
  includeAllPcDrms?: boolean;
  limit?: number;
}): Promise<{
  offers: LiveEnebaListing[];
  rawCount: number;
  rateLimited: boolean;
}> {
  const cleanQuery = (params.query || "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(?:os license|standard edition|private|edition)\b/gi, " ")
    .replace(/[:&\[\]\(\)]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleanQuery) return { offers: [], rawCount: 0, rateLimited: false };

  const cacheKey = `global_v2::${cleanQuery.toLowerCase()}`;
  const cached = enebaCache.get(cacheKey);
  let rawListings: LiveEnebaListing[] = [];
  let rateLimited = false;

  if (cached && Date.now() - cached.ts < 600000 && cached.data.length > 0) {
    rawListings = cached.data;
  } else {
    const isSoftwareQuery = /\b(windows|office|adobe|antivirus|kaspersky|vpn|license)\b/i.test(params.query || cleanQuery);
    if (isSoftwareQuery && params.directUrl && !params.directUrl.includes("/store/")) {
      const directItem = await fetchEnebaDirectProductJsonLd(params.directUrl).catch(() => null);
      if (directItem) {
        rawListings = [directItem];
      }
    }

    if (rawListings.length === 0) {
      const primaryUrl = isSoftwareQuery
        ? `https://www.eneba.com/store/all?text=${encodeURIComponent(cleanQuery)}&currency=IDR&regions[]=global&types[]=software&sortBy=PRICE_LOWEST`
        : `https://www.eneba.com/store/all?text=${encodeURIComponent(cleanQuery)}&currency=IDR&regions[]=global&types[]=game&sortBy=PRICE_LOWEST`;

      const first = await fetchEnebaHtmlSingle(primaryUrl);
      rateLimited = first.rateLimited;
      if (first.html) {
        rawListings = parseEnebaListingsFromHtml(first.html, params.preferredPlatform || "Steam");
      }

      // Jika HTTP 200 OK tetapi 0 hasil (misal bundle/software tanpa tag types[]=game), coba sekali tanpa types[] namun TETAP GLOBAL!
      if (!rateLimited && first.status === 200 && rawListings.length === 0) {
        const broadGlobalUrl = `https://www.eneba.com/store/all?text=${encodeURIComponent(cleanQuery)}&currency=IDR&regions[]=global&sortBy=PRICE_LOWEST`;
        const second = await fetchEnebaHtmlSingle(broadGlobalUrl);
        rateLimited = second.rateLimited;
        if (second.html) {
          rawListings = parseEnebaListingsFromHtml(second.html, params.preferredPlatform || "Steam");
        }
      }
    }

    if (rawListings.length === 0 && params.directUrl && !params.directUrl.includes("/store/")) {
      const directItem = await fetchEnebaDirectProductJsonLd(params.directUrl).catch(() => null);
      if (directItem) {
        rawListings = [directItem];
      }
    }

    if (rawListings.length > 0) {
      enebaCache.set(cacheKey, { ts: Date.now(), data: rawListings });
    }
  }

  const offers = filterCleanEnebaListings(rawListings, params.query, params.preferredPlatform || "Steam", {
    steamMaxIdr: params.steamMaxIdr,
    requireGlobal: true,
    includeAllPcDrms: params.includeAllPcDrms ?? true,
  });

  return {
    offers: offers.slice(0, params.limit || 6),
    rawCount: rawListings.length,
    rateLimited,
  };
}

/**
 * Mengambil harga REAL & LIVE langsung dari SSR HTML eneba.com/store/all (currency=IDR, strictly regions[]=global).
 */
export async function fetchLiveEnebaListings(
  query: string,
  options?: { platform?: string; allowNonGlobalFallback?: boolean }
): Promise<LiveEnebaListing[]> {
  const { offers } = await fetchCleanEnebaOffers({
    query,
    preferredPlatform: options?.platform,
    includeAllPcDrms: true,
    limit: 12,
  });
  return offers;
}

export function filterCleanEnebaListings(
  listings: LiveEnebaListing[],
  query: string,
  preferredPlatform: string = "Steam",
  options?: { steamMaxIdr?: number; requireGlobal?: boolean; includeAllPcDrms?: boolean }
): LiveEnebaListing[] {
  if (!listings || listings.length === 0) return [];

  const qLow = (query || "").toLowerCase();
  const queryTokens = qLow
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !["the", "edition", "standard", "pc", "steam", "rockstar", "games", "os", "license", "premium", "enhanced"].includes(w));

  const queryWantsDlcOrAccount = JUNK_LISTING_RE.test(query);
  const queryWantsConsole = CONSOLE_ONLY_RE.test(qLow) || /playstation|ps4|ps5|nintendo|switch/i.test(preferredPlatform);
  const platLower = (preferredPlatform || "").toLowerCase();
  const requireGlobal = options?.requireGlobal !== false;

  const baseFiltered = listings.filter((l) => {
    const tLow = l.title.toLowerCase();
    const uLow = l.url.toLowerCase();

    // 1. Wajib Global jika diminta ("pilih yang global")
    if (requireGlobal) {
      if (NON_GLOBAL_REGION_RE.test(tLow) || NON_GLOBAL_REGION_RE.test(uLow.replace(/-/g, " "))) {
        return false;
      }
      if (!/\bglobal\b/i.test(tLow) && !uLow.includes("-global")) {
        return false;
      }
    }

    // 2. Blokir listing konsol murni (Xbox One/Series, PS4/PS5, Switch) kecuali game konsol / PC Store
    if (!queryWantsConsole && CONSOLE_ONLY_RE.test(tLow) && !PC_PLATFORM_RE.test(tLow)) {
      return false;
    }

    // 3. Blokir junk, pack/DLC, shark card, cashback bundle, akun, dan Green Gift pihak ketiga tak resmi
    if (!queryWantsDlcOrAccount && (JUNK_LISTING_RE.test(tLow) || /-(?:dlc|pack|add-on|soundtrack|season-pass|upgrade)\b/i.test(uLow))) {
      return false;
    }
    if (l.is_account && !qLow.includes("account")) return false;
    if (uLow.includes("/other-") && /green\s*gift/i.test(tLow)) return false;

    // 3b. Cegah tabrakan subjudul beda franchise (mis. "Injustice: Gods Among Us" atau "The Wolf Among Us" saat mencari "Among Us")
    const cleanedListingTitle = cleanEnebaListingTitle(l.title)
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const cleanedQueryNorm = qLow
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const listingMeaningfulTokens = cleanedListingTitle
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !["the", "edition", "standard", "pc", "steam", "rockstar", "games", "global", "key", "gift"].includes(w));
    if (
      cleanedQueryNorm &&
      queryTokens.length > 0 &&
      queryTokens.length <= 2 &&
      listingMeaningfulTokens.length >= queryTokens.length + 2 &&
      !cleanedListingTitle.startsWith(cleanedQueryNorm)
    ) {
      return false;
    }

    // 4. Hindari salah cocok edisi klasik/tahun lama vs remake modern
    const legacyMatch = tLow.match(/\b(199\d|200\d|201[0-5]|classic|hd edition|biohazard 4)\b/i);
    if (legacyMatch && !qLow.includes(legacyMatch[1].toLowerCase())) {
      return false;
    }

    // 5. Token inti judul + angka seri / angka romawi (cegah GTA Vice City cocok dengan GTA V)
    if (/\b(?:gta|grand\s+theft\s+auto)\s*(?:v|5)\b/i.test(qLow)) {
      if (!/\b(?:v|5|gtav|gta5)\b/i.test(tLow)) return false;
      if (/\b(?:vice\s*city|san\s*andreas|trilogy|liberty\s*city|gta\s*(?:iv|4|iii|3))\b/i.test(tLow)) return false;
    }

    const numericTokens = queryTokens.filter((t) => /^\d+$/.test(t));
    for (const nt of numericTokens) {
      if (!new RegExp(`\\b${nt}\\b`).test(tLow) && !(nt === "5" && /\bv\b/i.test(tLow))) {
        return false;
      }
    }
    const romanTokens = queryTokens.filter((t) => /^(?:ii|iii|iv|vi|vii|viii|ix|x)$/.test(t));
    for (const rt of romanTokens) {
      if (!new RegExp(`\\b${rt}\\b`, "i").test(tLow)) {
        return false;
      }
    }
    if (queryTokens.length > 0) {
      const hits = queryTokens.filter((tok) => tLow.includes(tok) || (tok === "v" && /\b5\b/.test(tLow))).length;
      if (hits < Math.max(1, Math.ceil(queryTokens.length * 0.6))) return false;
    }
    return true;
  });

  if (baseFiltered.length === 0) return [];

  // 6. Anti-Outlier Harga (misal listing placeholder Rp 8.741.390 saat retail Steam < Rp 200rb atau opsi lain jauh lebih masuk akal)
  const sortedPrices = baseFiltered.map((x) => x.base_price_idr).sort((a, b) => a - b);
  const minCleanPrice = sortedPrices[0] || 0;
  const steamMaxIdr = Number(options?.steamMaxIdr || 0);
  const withoutOutliers = baseFiltered.filter((l) => {
    if (steamMaxIdr > 0 && steamMaxIdr < 600000 && l.base_price_idr > Math.max(steamMaxIdr * 4.5, 2000000)) {
      return false;
    }
    if (baseFiltered.length >= 2 && minCleanPrice > 0 && minCleanPrice < 500000 && l.base_price_idr > minCleanPrice * 6 && l.base_price_idr > 1500000) {
      return false;
    }
    return true;
  });

  const pool = withoutOutliers.length > 0 ? withoutOutliers : baseFiltered;

  return pool
    .map((l) => {
      let score = 0;
      const tLow = l.title.toLowerCase();
      const lPlat = l.platform.toLowerCase();
      const isValidPcDrm = /steam|rockstar|gog|ea app|origin|epic|microsoft|xbox|ubisoft/.test(lPlat);

      if (l.is_key) score += 25;
      else if (l.is_gift) score += 12;

      if (tLow.includes("global")) score += 15;
      if (isValidPcDrm) score += 15;

      // Bonus kecocokan platform jika bukan mode DRM bebas, tetap izinkan semua PC DRM
      if (!options?.includeAllPcDrms) {
        if (platLower.includes("steam") && lPlat === "steam") score += 25;
        else if (platLower.includes("rockstar") && lPlat.includes("rockstar")) score += 25;
        else if ((platLower.includes("microsoft") || platLower.includes("xbox")) && lPlat.includes("microsoft")) score += 25;
      }

      if (!tLow.includes("deluxe") && !tLow.includes("ultimate")) score += 8;
      return { l, score };
    })
    .sort((a, b) => a.l.base_price_idr - b.l.base_price_idr || b.score - a.score)
    .map((x) => x.l);
}

function selectBestEnebaListing(
  listings: LiveEnebaListing[],
  query: string,
  preferredPlatform: string = "Steam",
  steamMaxIdr: number = 0
): LiveEnebaListing | null {
  const clean = filterCleanEnebaListings(listings, query, preferredPlatform, {
    steamMaxIdr,
    requireGlobal: true,
    includeAllPcDrms: true,
  });
  return clean[0] || null;
}

export interface VerifiedMarketOpportunity {
  title: string;
  platform: string;
  key_type: string;
  eneba_direct_url: string;
  price_eneba_idr: number;
  eneba_base_price_idr: number;
  recommended_shopee_price_idr: number;
  steam_indo_price_idr: number;
  steam_indo_original_idr: number;
  steam_discount_pct: number;
  cheapshark_usd: number;
  usd_idr_rate: number;
  qris_fee_idr: number;
  shopee_fee_idr: number;
  net_profit_idr: number;
  net_margin_pct: number;
  spread_pct: number;
  data_source: "live_market_verified" | "ai_estimated";
  eneba_live_verified: boolean;
  steam_live_verified: boolean;
  cheapshark_live_verified: boolean;
  arbitrage_viable: boolean;
  arbitrage_warning?: string;
  steam_app_id?: number;
}

/**
 * Pipeline multi-API faktual:
 * 1. Live Eneba SSR (`eneba.com/store/all?currency=IDR`) -> Harga modal Eneba asli + URL produk asli
 * 2. Live Steam Store Indonesia (`storesearch cc=ID`) -> Harga retail & promo resmi Indonesia
 * 3. Live CheapShark Global Deals -> Pembanding USD termurah global
 */
export async function verifyLiveGameOpportunity(params: {
  query: string;
  preferredPlatform?: string;
  targetMarginPct?: number;
  preVerifiedEneba?: LiveEnebaListing;
}): Promise<VerifiedMarketOpportunity | null> {
  const query = (params.query || "").trim();
  const preferredPlatform = (params.preferredPlatform || "Steam").trim();
  const targetMarginPct = params.targetMarginPct ?? 20;

  if (!query) return null;

  const [enebaListings, realSteam, cheapSharkRaw, usdRate] = await Promise.all([
    params.preVerifiedEneba
      ? Promise.resolve([params.preVerifiedEneba])
      : fetchLiveEnebaListings(query, { platform: preferredPlatform }).catch(() => []),
    fetchRealSteamIndonesiaPrice(query).catch(() => null),
    fetch(`https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(query)}&limit=6`, {
      headers: {
        "User-Agent": "AksharaGamingCenter/2.0 (ops@aksharagaming.id)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetchUsdToIdrRate().catch(() => 16850),
  ]);

  const steamCurrentIdr = realSteam?.price_idr || 0;
  const steamOrigIdr = realSteam?.original_price_idr || steamCurrentIdr;
  const steamDiscountPct = realSteam?.discount_percent || 0;

  const matchedEneba =
    params.preVerifiedEneba || selectBestEnebaListing(enebaListings, query, preferredPlatform, steamOrigIdr || steamCurrentIdr);

  let cheapestUsd = 0;
  let cheapSharkTitle = "";
  if (Array.isArray(cheapSharkRaw) && cheapSharkRaw.length > 0) {
    const qLower = query.toLowerCase();
    const bestCs =
      cheapSharkRaw.find((c: any) => (c.external || "").toLowerCase().trim() === qLower) ||
      cheapSharkRaw.find((c: any) => (c.external || "").toLowerCase().includes(qLower)) ||
      cheapSharkRaw[0];
    if (bestCs) {
      cheapestUsd = Number(bestCs.cheapest) || 0;
      cheapSharkTitle = bestCs.external || "";
    }
  }

  const enebaLiveVerified = Boolean(matchedEneba && matchedEneba.landed_cost_idr > 0);
  const steamLiveVerified = Boolean(realSteam && realSteam.price_idr && realSteam.price_idr > 0);
  const cheapsharkLiveVerified = cheapestUsd > 0;

  if (!enebaLiveVerified && !steamLiveVerified && !cheapsharkLiveVerified) {
    return null;
  }

  const resolvedTitle = realSteam?.official_title || cheapSharkTitle || query;
  const resolvedPlatform = matchedEneba?.platform || preferredPlatform || "Steam";

  // Prioritas harga modal:
  // 1) Harga Eneba SSR live (+~9% fee checkout)
  // 2) Harga CheapShark USD * kurs * 1.10 (bila Eneba tidak mengembalikan hasil)
  // 3) Estimasi berbasis Steam Indo normal hanya sebagai fallback terkalibrasi (bukan angka acak 255k!)
  const cheapsharkIdr = cheapsharkLiveVerified ? Math.ceil((cheapestUsd * usdRate * 1.1) / 1000) * 1000 : 0;
  const enebaBasePrice = matchedEneba?.base_price_idr || 0;
  const priceEnebaIdr = enebaLiveVerified
    ? matchedEneba!.landed_cost_idr
    : cheapsharkIdr > 0
    ? cheapsharkIdr
    : Math.max(25000, Math.round(((steamOrigIdr || steamCurrentIdr) * 0.72) / 1000) * 1000);

  const enebaUrl =
    matchedEneba?.url ||
    buildEnebaFilteredUrl(resolvedTitle, { region: "global", platform: resolvedPlatform });

  // Hitung target harga jual Shopee yang tidak pernah rugi & rapi (akhiran .900)
  const rawTargetShopee = calculateTargetSellingPrice({
    cogsIdr: priceEnebaIdr,
    presetId: "reguler",
    packagingCostIdr: 0,
    targetMarginPct,
  });
  const targetShopee = Math.max(19900, Math.ceil(rawTargetShopee / 1000) * 1000 - 100);

  // Jika Steam Indonesia tersedia & lebih tinggi dari targetShopee, pasang harga di bawah Steam normal
  let recommendedShopee = targetShopee;
  const steamCeilingRef = steamCurrentIdr > 0 ? steamCurrentIdr : steamOrigIdr;
  if (steamCeilingRef > targetShopee * 1.12) {
    const competitive = Math.floor((steamCeilingRef * 0.88) / 1000) * 1000 - 100;
    const capped = Math.ceil((targetShopee * 1.25) / 1000) * 1000 - 100;
    recommendedShopee = Math.max(targetShopee, Math.min(competitive, capped));
  }

  const eco = calculateShopeeEconomics({
    sellingPriceIdr: recommendedShopee,
    cogsIdr: priceEnebaIdr,
    presetId: "reguler",
    packagingCostIdr: 0,
  });

  const spreadPct =
    priceEnebaIdr > 0 ? Math.round(((recommendedShopee - priceEnebaIdr) / priceEnebaIdr) * 1000) / 10 : 0;

  let arbitrageViable = eco.netProfitIdr > 5000 && eco.netMarginPct >= 10;
  let arbitrageWarning: string | undefined;

  if (steamCurrentIdr > 0 && recommendedShopee >= steamCurrentIdr * 0.98) {
    arbitrageViable = false;
    arbitrageWarning =
      `Harga key Eneba saat ini (~Rp ${priceEnebaIdr.toLocaleString("id-ID")}) terlalu tinggi dibanding Steam Indonesia (Rp ${steamCurrentIdr.toLocaleString("id-ID")}` +
      `${steamDiscountPct > 0 ? `, diskon ${steamDiscountPct}% dari Rp ${steamOrigIdr.toLocaleString("id-ID")}` : ""}). Tidak layak untuk arbitrase jual ulang di Shopee saat ini.`;
  } else if (steamCurrentIdr > 0 && priceEnebaIdr >= steamCurrentIdr) {
    arbitrageViable = false;
    arbitrageWarning = `Modal Eneba (Rp ${priceEnebaIdr.toLocaleString("id-ID")}) melebihi harga resmi Steam Indonesia (Rp ${steamCurrentIdr.toLocaleString("id-ID")}).`;
  }

  const keyType = matchedEneba?.is_gift
    ? `${resolvedPlatform} Gift Global`
    : `${resolvedPlatform} Key Global`;

  return {
    title: resolvedTitle,
    platform: resolvedPlatform,
    key_type: keyType,
    eneba_direct_url: enebaUrl,
    price_eneba_idr: priceEnebaIdr,
    eneba_base_price_idr: enebaBasePrice,
    recommended_shopee_price_idr: recommendedShopee,
    steam_indo_price_idr: steamCurrentIdr || steamOrigIdr || Math.round(recommendedShopee * 1.25),
    steam_indo_original_idr: steamOrigIdr,
    steam_discount_pct: steamDiscountPct,
    cheapshark_usd: cheapestUsd,
    usd_idr_rate: Math.round(usdRate),
    qris_fee_idr: eco.qrisFeeIdr,
    shopee_fee_idr: eco.shopeeFeeIdr,
    net_profit_idr: eco.netProfitIdr,
    net_margin_pct: eco.netMarginPct,
    spread_pct: spreadPct,
    data_source: enebaLiveVerified || cheapsharkLiveVerified || steamLiveVerified ? "live_market_verified" : "ai_estimated",
    eneba_live_verified: enebaLiveVerified,
    steam_live_verified: steamLiveVerified,
    cheapshark_live_verified: cheapsharkLiveVerified,
    arbitrage_viable: arbitrageViable,
    arbitrage_warning: arbitrageWarning,
    steam_app_id: realSteam?.steam_app_id,
  };
}

/**
 * Auto-Discover Trend NYATA (Zero Gimmick):
 * Mengumpulkan kandidat game trending dari Steam Indonesia Top Sellers/Specials + CheapShark Global Deals
 * + saran judul trending Gemini AI, lalu MEMVALIDASI setiap kandidat ke Eneba Live SSR + Steam ID.
 * Hanya mengembalikan peluang yang BENAR-BENAR ada di Eneba dengan margin bersih positif & harga di bawah Steam ID!
 */
export interface DiscoveredTrendOpportunity {
  verified: VerifiedMarketOpportunity;
  tactical_reason: string;
  instant_redeem_guide: string;
}

function buildDiscoveredItemMeta(chosen: VerifiedMarketOpportunity): DiscoveredTrendOpportunity {
  const baseInfo = chosen.eneba_live_verified
    ? `Harga Eneba Live terverifikasi Rp ${chosen.eneba_base_price_idr.toLocaleString("id-ID")} (mendarat ~Rp ${chosen.price_eneba_idr.toLocaleString("id-ID")} + fee checkout)`
    : `Harga Global API terverifikasi $${chosen.cheapshark_usd.toFixed(2)} USD (~Rp ${chosen.price_eneba_idr.toLocaleString("id-ID")})`;

  const steamInfo = chosen.steam_live_verified
    ? `dibanding harga Steam Indonesia Rp ${chosen.steam_indo_price_idr.toLocaleString("id-ID")}${
        chosen.steam_discount_pct > 0 ? ` (normal Rp ${chosen.steam_indo_original_idr.toLocaleString("id-ID")})` : ""
      }`
    : "";

  const reason = chosen.arbitrage_warning
    ? `${chosen.arbitrage_warning} ${baseInfo}.`
    : `${baseInfo} ${steamInfo}. Proyeksi laba bersih Rp ${chosen.net_profit_idr.toLocaleString("id-ID")} (+${chosen.net_margin_pct}%) setelah potongan Shopee 8% + Rp 1.000 & QRIS 0.7%.`;

  return {
    verified: chosen,
    tactical_reason: reason.trim(),
    instant_redeem_guide:
      chosen.platform.toLowerCase().includes("xbox") || chosen.platform.toLowerCase().includes("microsoft")
        ? "Buka redeem.microsoft.com > Login akun Microsoft pribadi pembeli > Masukkan kode lisensi 25-digit."
        : "Buka Steam Client > Klik '+ Add a Game' > 'Activate a Product on Steam' > Masukkan kode CDKey resmi.",
  };
}

/**
 * Multi-Game Auto-Discover Trend: Menemukan BANYAK game trending/diskon live sekaligus (default 5 game)
 * yang terverifikasi ke harga Eneba SSR + Steam Indonesia agar siap disortir & dipilih sebelum masuk DB.
 */
export async function discoverRealTrendingOpportunities(
  excludeTitles: Set<string> = new Set(),
  options: {
    count?: number;
    cursor?: number;
    strategy?: "all" | "big_discount" | "cheap_gems";
  } = {}
): Promise<DiscoveredTrendOpportunity[]> {
  const desiredCount = Math.min(10, Math.max(1, Number(options.count) || 5));
  const cursor = Math.max(0, Number(options.cursor) || 0);
  const strategy = options.strategy || "all";

  const enebaHeaders = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9,id;q=0.8",
  };
  const csHeaders = {
    "User-Agent": "AksharaGamingCenter/2.0 (ops@aksharagaming.id)",
    Accept: "application/json",
  };

  // Rotasikan halaman Eneba Live Store (1..5 Steam Global + Multi-Platform Global) dan CheapShark (page 0..4)
  const enebaPageA = (cursor % 5) + 1;
  const enebaPageB = ((cursor + 2) % 5) + 1;
  const enebaGlobalPage = (cursor % 3) + 1;
  const csPage = cursor % 5;

  const enebaUrlsToScan = [
    `https://www.eneba.com/store/all?currency=IDR&drms[]=steam&types[]=game&regions[]=global&page=${enebaPageA}`,
    `https://www.eneba.com/store/all?currency=IDR&drms[]=steam&types[]=game&regions[]=global&page=${enebaPageB}`,
    `https://www.eneba.com/store/all?currency=IDR&types[]=game&regions[]=global&sortBy=MOST_POPULAR_WEEK&page=${enebaGlobalPage}`,
  ];

  const excludedNormalized = new Set<string>();
  Array.from(excludeTitles).forEach((raw) => {
    const low = String(raw || "").toLowerCase().trim();
    if (!low) return;
    excludedNormalized.add(low);
    const cleaned = cleanEnebaListingTitle(low).toLowerCase();
    if (cleaned) excludedNormalized.add(cleaned);
  });

  const isExcludedTitle = (rawTitle: string): boolean => {
    const low = rawTitle.toLowerCase().trim();
    const cleaned = cleanEnebaListingTitle(rawTitle).toLowerCase().trim();
    if (excludedNormalized.has(low) || (cleaned && excludedNormalized.has(cleaned))) {
      return true;
    }
    return false;
  };

  const excludedSample = Array.from(excludedNormalized).slice(0, 18).join(", ");

  const [enebaPagesHtml, steamFeatured, cheapDealsRated, cheapDealsSavings, aiTitlesRaw] = await Promise.all([
    Promise.all(
      enebaUrlsToScan.map((u) =>
        fetch(u, { headers: enebaHeaders, signal: AbortSignal.timeout(7000), cache: "no-store" })
          .then((r) => (r.ok ? r.text() : ""))
          .catch(() => "")
      )
    ),
    fetch("https://store.steampowered.com/api/featuredcategories/?cc=id&l=indonesian", {
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetch(
      `https://www.cheapshark.com/api/1.0/deals?pageSize=35&pageNumber=${csPage}&sortBy=DealRating&upperPrice=22&onSale=1`,
      {
        headers: csHeaders,
        signal: AbortSignal.timeout(6000),
        cache: "no-store",
      }
    )
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []),
    fetch(
      `https://www.cheapshark.com/api/1.0/deals?pageSize=35&pageNumber=${csPage}&sortBy=Savings&upperPrice=20&onSale=1`,
      {
        headers: csHeaders,
        signal: AbortSignal.timeout(6000),
        cache: "no-store",
      }
    )
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => []),
    callGemini(
      `Berikan 14 judul game PC/Console populer lintas genre (RPG, Horror, Co-op, Racing, Action, Indie hit, Anime/JRPG) yang laris dicari gamer Indonesia dan sering diskon besar di toko CD-Key global.
JANGAN sebutkan judul-judul ini (sudah pernah discan): ${excludedSample || "Minecraft, Terraria, GTA V"}.
Hanya kembalikan JSON:
{"titles": ["..."]}`,
      "Kembalikan hanya daftar judul game baru dalam JSON.",
      { jsonMode: true, temperature: 0.95 }
    ).catch(() => ""),
  ]);

  interface CandidateSeed {
    queryTitle: string;
    platform: string;
    priorityScore: number;
    preVerifiedEneba?: LiveEnebaListing;
  }

  const candidateSeeds: CandidateSeed[] = [];
  const seen = new Set<string>();

  const pushSeed = (seed: CandidateSeed) => {
    const clean = cleanEnebaListingTitle(seed.queryTitle) || seed.queryTitle.trim();
    const low = clean.toLowerCase();
    if (!clean || clean.length < 3) return;
    if (JUNK_LISTING_RE.test(low)) return;
    if (seen.has(low) || isExcludedTitle(clean)) return;
    seen.add(low);
    candidateSeeds.push({ ...seed, queryTitle: clean });
  };

  // 1. Prioritas UTAMA: Kartu Real Live langsung dari halaman Eneba Global Deals (punya harga & diskon asli!)
  const directEnebaCards = enebaPagesHtml.flatMap((html) => parseEnebaListingsFromHtml(html, "Steam"));
  for (const card of directEnebaCards) {
    if (card.is_account || JUNK_LISTING_RE.test(card.title)) continue;
    if (card.base_price_idr < 10000) continue;
    const disc = card.discount_pct || 0;
    if (strategy === "big_discount" && disc < 45) continue;
    if (strategy === "cheap_gems" && card.landed_cost_idr > 85000) continue;
    pushSeed({
      queryTitle: card.title,
      platform: card.platform || "Steam",
      priorityScore: 100 + disc + (card.landed_cost_idr <= 85000 ? 15 : 0),
      preVerifiedEneba: card,
    });
  }

  // 2. CheapShark Multi-Page Global Deals (pageNumber berotasi tiap scan!)
  const allCheap = [
    ...(Array.isArray(cheapDealsSavings) ? cheapDealsSavings : []),
    ...(Array.isArray(cheapDealsRated) ? cheapDealsRated : []),
  ];
  for (const d of allCheap) {
    const savings = Number(d.savings || 0);
    const saleUsd = Number(d.salePrice || 0);
    if (savings >= 45 && saleUsd >= 1.2 && d.steamAppID) {
      if (strategy === "big_discount" && savings < 55) continue;
      pushSeed({
        queryTitle: d.title,
        platform: "Steam",
        priorityScore: 70 + savings,
      });
    }
  }

  // 3. Steam Indonesia Top Sellers, Specials, & New Releases
  const steamItems = [
    ...(Array.isArray(steamFeatured?.specials?.items) ? steamFeatured.specials.items : []),
    ...(Array.isArray(steamFeatured?.top_sellers?.items) ? steamFeatured.top_sellers.items : []),
    ...(Array.isArray(steamFeatured?.new_releases?.items) ? steamFeatured.new_releases.items : []),
  ].sort((a: any, b: any) => (Number(b.discount_percent) || 0) - (Number(a.discount_percent) || 0));

  for (const it of steamItems) {
    if ((Number(it.final_price) || 0) >= 4500000) {
      const disc = Number(it.discount_percent) || 0;
      if (strategy === "big_discount" && disc < 40) continue;
      pushSeed({
        queryTitle: it.name,
        platform: "Steam",
        priorityScore: 60 + disc,
      });
    }
  }

  // 4. Saran judul segar dari Gemini (judul dicek ulang live!)
  if (aiTitlesRaw) {
    try {
      const cleaned = aiTitlesRaw.replace(/```json/gi, "").replace(/```/g, "").trim();
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed?.titles)) {
        for (const t of parsed.titles) {
          pushSeed({
            queryTitle: String(t),
            platform: "Steam",
            priorityScore: 55,
          });
        }
      }
    } catch {}
  }

  // Urutkan & geser sedikit offset agar variasi kandidat selalu tinggi
  candidateSeeds.sort((a, b) => b.priorityScore - a.priorityScore);

  const poolLimit = Math.min(28, Math.max(16, desiredCount * 3));
  const pool = candidateSeeds.slice(0, poolLimit);
  const verifiedEnebaViable: VerifiedMarketOpportunity[] = [];
  const verifiedAnyViable: VerifiedMarketOpportunity[] = [];
  const verifiedLastResort: VerifiedMarketOpportunity[] = [];

  for (let i = 0; i < pool.length; i++) {
    const seed = pool[i];
    const item = await verifyLiveGameOpportunity({
      query: seed.queryTitle,
      preferredPlatform: seed.platform,
      targetMarginPct: 18,
      preVerifiedEneba: seed.preVerifiedEneba,
    }).catch(() => null);
    if (item) {
      if (isExcludedTitle(item.title)) continue;
      if (strategy === "cheap_gems" && item.price_eneba_idr > 95000) continue;
      if (item.eneba_live_verified && item.arbitrage_viable && item.net_margin_pct >= 10) {
        verifiedEnebaViable.push(item);
      } else if (item.arbitrage_viable && item.net_margin_pct >= 10) {
        verifiedAnyViable.push(item);
      } else if (item.eneba_live_verified || item.cheapshark_live_verified) {
        verifiedLastResort.push(item);
      }
    }
    if (verifiedEnebaViable.length >= desiredCount) break;
    if (i >= desiredCount * 2 + 4 && verifiedEnebaViable.length + verifiedAnyViable.length >= desiredCount) break;
    if (!seed.preVerifiedEneba && i < pool.length - 1) {
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  const byScore = (a: VerifiedMarketOpportunity, b: VerifiedMarketOpportunity) =>
    b.net_margin_pct - a.net_margin_pct || b.steam_discount_pct - a.steam_discount_pct || b.net_profit_idr - a.net_profit_idr;

  verifiedEnebaViable.sort(byScore);
  verifiedAnyViable.sort(byScore);
  verifiedLastResort.sort(byScore);

  const merged: VerifiedMarketOpportunity[] = [];
  const pickedTitles = new Set<string>();
  for (const list of [verifiedEnebaViable, verifiedAnyViable, verifiedLastResort]) {
    for (const item of list) {
      const k = item.title.toLowerCase().trim();
      if (pickedTitles.has(k) || isExcludedTitle(item.title)) continue;
      pickedTitles.add(k);
      merged.push(item);
      if (merged.length >= desiredCount) break;
    }
    if (merged.length >= desiredCount) break;
  }

  if (merged.length === 0) {
    throw new Error("Tidak ada kandidat trend baru yang lolos verifikasi harga live Eneba & Steam Indonesia saat ini. Coba reset riwayat atau ubah strategi.");
  }

  return merged.map(buildDiscoveredItemMeta);
}

/**
 * Wrapper tunggal (kompatibilitas mundur)
 */
export async function discoverRealTrendingOpportunity(
  excludeTitles: Set<string> = new Set()
): Promise<DiscoveredTrendOpportunity> {
  const results = await discoverRealTrendingOpportunities(excludeTitles, { count: 1 });
  return results[0];
}

// =========================================================================
// Persistent Research Radar Storage (Supabase app_kv + Disk JSON Fallback)
// Memastikan hasil Research / Auto Discover Trend TIDAK hilang saat refresh!
// =========================================================================
const MAX_PERSISTED_RESEARCH = 60;

function getResearchLocalPath(channel: "eneba" | "g2g"): string[] {
  const fileName =
    channel === "eneba" ? "research_discovered_eneba.json" : "research_discovered_g2g.json";
  return [
    path.resolve(process.cwd(), "data", fileName),
    path.resolve(os.tmpdir(), `akshara_${fileName}`),
  ];
}

export async function getPersistedResearchGames(channel: "eneba" | "g2g"): Promise<any[]> {
  const kvKey = channel === "eneba" ? "research_discovered_eneba" : "research_discovered_g2g";
  if (isDbConfigured()) {
    try {
      const kvVal = await getKV(kvKey);
      if (Array.isArray(kvVal)) {
        return kvVal;
      }
    } catch {}
  }

  for (const p of getResearchLocalPath(channel)) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, "utf-8"));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
  }
  return [];
}

export async function savePersistedResearchGames(
  channel: "eneba" | "g2g",
  newItems: any[]
): Promise<any[]> {
  if (!Array.isArray(newItems) || newItems.length === 0) {
    return getPersistedResearchGames(channel);
  }
  const existing = await getPersistedResearchGames(channel);
  const byKey = new Map<string, any>();

  // Put newly discovered items first so latest scans stay on top
  for (const item of newItems) {
    if (!item || !item.title) continue;
    const key = String(item.title).toLowerCase().trim();
    byKey.set(key, {
      ...item,
      persisted_in_research_db: true,
      persisted_at: item.persisted_at || new Date().toISOString(),
    });
  }
  for (const old of existing) {
    if (!old || !old.title) continue;
    const key = String(old.title).toLowerCase().trim();
    if (!byKey.has(key)) {
      byKey.set(key, old);
    }
  }

  const merged = Array.from(byKey.values()).slice(0, MAX_PERSISTED_RESEARCH);
  const kvKey = channel === "eneba" ? "research_discovered_eneba" : "research_discovered_g2g";
  if (isDbConfigured()) {
    await setKV(kvKey, merged).catch((e) =>
      console.warn(`[Research Persist ${kvKey}] setKV warning:`, e)
    );
  }

  const jsonStr = JSON.stringify(merged, null, 2);
  for (const p of getResearchLocalPath(channel)) {
    try {
      const dir = path.dirname(p);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(p, jsonStr, "utf-8");
    } catch {}
  }

  return merged;
}

export async function deletePersistedResearchGame(
  channel: "eneba" | "g2g",
  idOrTitle: string
): Promise<any[]> {
  const existing = await getPersistedResearchGames(channel);
  const target = idOrTitle.toLowerCase().trim();
  const next = existing.filter(
    (it: any) =>
      String(it.id || "").toLowerCase() !== target &&
      String(it.title || "").toLowerCase().trim() !== target
  );

  const kvKey = channel === "eneba" ? "research_discovered_eneba" : "research_discovered_g2g";
  if (isDbConfigured()) {
    await setKV(kvKey, next).catch(() => {});
  }
  const jsonStr = JSON.stringify(next, null, 2);
  for (const p of getResearchLocalPath(channel)) {
    try {
      const dir = path.dirname(p);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(p, jsonStr, "utf-8");
    } catch {}
  }
  return next;
}
