import { NextResponse } from "next/server";
import { callGemini } from "@/lib/gemini";
import {
  formatCleanShopeeTitle,
  stripEmojisAndUnsafeSymbols,
  auditShopeeTextSafety,
  ARTICLE_14080_DIGITAL_TRIGGER_RE,
  PROMO_SPAM_RE,
  SENSITIVE_TRIGGER_RE,
} from "@/lib/shopeeCompliance";
import {
  buildPureDigitalListingCopy,
  formatCleanListingCategoryLabel,
} from "@/lib/shopeeMassUpload";

interface DescriptionRequest {
  gameTitle?: string;
  platform?: string;
  category?: string;
  price?: number;
  warrantyDays?: number;
  style?: "ultimate" | "clean" | "flash_sale" | "security";
  includeUnboxingSop?: boolean;
  includeFaq?: boolean;
  includeActivationSteps?: boolean;
  customNotes?: string;
  useAiEnrich?: boolean;
}

function buildStandardCoverRecommendation(params: {
  gameTitle: string;
  platform: string;
  category: string;
  warrantyDays: number;
  themeOverride?: string;
}) {
  const { gameTitle, platform, category, warrantyDays, themeOverride } = params;
  const low = gameTitle.toLowerCase();
  const isRedeemOrKey =
    /\b(redeem|cdkey|cd-key|key|voucher)\b/i.test(category) && !/\baccount\b/i.test(category);
  const resolvedTheme =
    themeOverride && ["emerald", "amber", "violet", "cyan"].includes(themeOverride)
      ? themeOverride
      : low.includes("minecraft") || low.includes("terraria") || low.includes("forest")
      ? "emerald"
      : low.includes("gta") || low.includes("red dead") || low.includes("zomboid") || low.includes("elden")
      ? "amber"
      : "violet";

  return {
    suggested_ratio: "1:1 (1080 x 1080 px) - Signature SMA Clean Artwork",
    headline_badges: [
      "LISENSI RESMI ORIGINAL",
      `GARANSI TOKO ${warrantyDays} HARI`,
      isRedeemOrKey ? "KODE AKTIVASI PRIBADI" : "AKSES PENUH PRIBADI",
      "AKTIVASI DIPANDU ADMIN",
    ],
    theme_color: resolvedTheme,
    ai_image_prompt: `Signature SMA clean Shopee product cover for "${gameTitle}" (${platform}), 1:1 square 1080x1080, solid curated frame color matching key art, clean crisp white top-left product title bar, centered official vertical box artwork with subtle ambient blur fill and corner curl revealing platform emblem badge, small bottom verified store seal "AKSHARA GAMING CENTER", zero cluttered sticker text, zero clickbait promo badges.`,
    design_tips: [
      "Gunakan Signature SMA Clean Cover 1:1 (1080x1080 px): judul produk rapi di atas & artwork resmi mendominasi >80% kanvas.",
      "Hindari teks clickbait pada gambar ('100% Original', 'Termurah', 'Via Chat') agar lolos filter OCR moderasi Shopee.",
      "Gunakan emblem platform di sudut lipatan kertas bawah kanan + stempel verifikasi Akshara di kiri atas box art.",
      "Sertakan Slide 2 'Panduan Aktivasi & Garansi Resmi' standar SMA untuk menurunkan komplain pembeli pemula.",
    ],
  };
}

function buildQuickSpecs(params: {
  platform: string;
  category: string;
  warrantyDays: number;
}): string[] {
  return [
    `Platform: ${params.platform}`,
    `Format: ${formatCleanListingCategoryLabel(params.category)}`,
    "Produk Resmi & Original Publisher",
    "Kepemilikan Permanen Pribadi",
    "Region Global (Aktif di Indonesia)",
    `Sertifikat Garansi Resmi Toko (${params.warrantyDays} Hari)`,
  ];
}

function buildMassUploadListingPayload(params: {
  gameTitle: string;
  platform: string;
  category: string;
  price: number;
  warrantyDays: number;
  style: "ultimate" | "clean" | "flash_sale" | "security";
  includeActivationSteps: boolean;
  includeUnboxingSop: boolean;
  includeFaq: boolean;
  customNotes: string;
  themeOverride?: string;
}) {
  const { seoTitle, description, hashtags } = buildPureDigitalListingCopy({
    title: params.gameTitle,
    platform: params.platform,
    category: params.category,
    warrantyDays: params.warrantyDays,
    price: params.price,
    style: params.style,
    includeActivationSteps: params.includeActivationSteps,
    includeUnboxingSop: params.includeUnboxingSop,
    includeFaq: params.includeFaq,
    customNotes: params.customNotes,
  });

  const compliance_findings = auditShopeeTextSafety({
    seoTitle,
    description,
    baseTitle: params.gameTitle,
    platform: params.platform,
    category: params.category,
  });

  return {
    seo_title: seoTitle,
    full_description: description,
    seo_hashtags: hashtags,
    character_count: description.length,
    quick_specs: buildQuickSpecs({
      platform: params.platform,
      category: params.category,
      warrantyDays: params.warrantyDays,
    }),
    compliance_findings,
    cover_recommendation: buildStandardCoverRecommendation({
      gameTitle: params.gameTitle,
      platform: params.platform,
      category: params.category,
      warrantyDays: params.warrantyDays,
      themeOverride: params.themeOverride,
    }),
  };
}

export async function POST(req: Request) {
  try {
    const body: DescriptionRequest = await req.json();

    const cleanGameTitle = (body.gameTitle || "Minecraft: Java & Bedrock Edition").trim();
    const platform = (body.platform || "PC / Microsoft").trim();
    const category = (body.category || "Account - Private (Anti-Hackback)").trim();
    const price = Number(body.price) || 190900;
    const safeWarranty = Math.max(1, Number(body.warrantyDays) || 30);
    const style = body.style || "ultimate";
    const includeActivationSteps = body.includeActivationSteps ?? true;
    const includeUnboxingSop = body.includeUnboxingSop ?? true;
    const includeFaq = body.includeFaq ?? false;
    const rawCustomNotes = stripEmojisAndUnsafeSymbols((body.customNotes || "").trim());
    const useAiEnrich = Boolean(body.useAiEnrich);

    // Mode Default: 100% Deterministik & Byte-for-Byte Seragam dengan Shopee Mass Upload
    if (!useAiEnrich) {
      const payload = buildMassUploadListingPayload({
        gameTitle: cleanGameTitle,
        platform,
        category,
        price,
        warrantyDays: safeWarranty,
        style,
        includeActivationSteps,
        includeUnboxingSop,
        includeFaq,
        customNotes: rawCustomNotes,
      });

      return NextResponse.json({
        status: "success",
        source: "mass-upload-standard",
        data: payload,
      });
    }

    // Mode AI Enrich (Opsional): Gemini HANYA menyusun sorotan fitur game 1-2 kalimat singkat
    // lalu disuntikkan ke kerangka resmi Shopee Mass Upload agar format & compliance 100% terjaga.
    let aiHighlight = "";
    let aiThemeOverride: string | undefined;

    try {
      const systemPrompt = `Kamu adalah E-Commerce Game Specialist untuk "Akshara Gaming Center".
Tugasmu HANYA menulis 1-2 kalimat singkat (maks 180 karakter) yang menjelaskan fitur unggulan gameplay/edition game tersebut untuk disisipkan ke baris "- Catatan:" pada template resmi Shopee Mass Upload.

ATURAN KETAT:
1. DILARANG menulis salam pembuka, judul, daftar spesifikasi, SOP garansi, atau hashtag (semua itu sudah dibuat oleh template resmi).
2. DILARANG memakai emoji, URL, ALL CAPS spam, maupun kata terlarang Shopee/Pasal 14080 ("akun", "account", "login", "sharing", "shared", "hackback", "100% original", "digital instan", "via chat shopee", "kartu akses", "tanpa paket fisik", "termurah").
3. Fokus murni ke gameplay, mode co-op/multiplayer, atau konten edisi game (contoh: "Mendukung mode berburu solo maupun co-op daring hingga 8 pemain dengan peta open-world realistis.").
4. Kembalikan HANYA JSON valid:
{
  "game_highlight": "1-2 kalimat singkat bersih (maks 180 char)",
  "theme_color": "emerald | amber | violet | cyan"
}`;

      const userPrompt = `Berikan sorotan gameplay singkat untuk game:
- Judul: ${cleanGameTitle}
- Platform: ${platform}
- Format: ${formatCleanListingCategoryLabel(category)}`;

      const rawAiText = await callGemini(userPrompt, systemPrompt, { jsonMode: true });
      const cleanJson = rawAiText.replace(/^```json/gi, "").replace(/^```/g, "").replace(/```$/g, "").trim();
      const parsed = JSON.parse(cleanJson);
      const candidate = stripEmojisAndUnsafeSymbols(String(parsed?.game_highlight || "")).slice(0, 220).trim();

      if (
        candidate &&
        !ARTICLE_14080_DIGITAL_TRIGGER_RE.test(candidate) &&
        !PROMO_SPAM_RE.test(candidate) &&
        !SENSITIVE_TRIGGER_RE.test(candidate)
      ) {
        aiHighlight = candidate;
      }
      if (parsed?.theme_color) {
        aiThemeOverride = String(parsed.theme_color);
      }
    } catch (aiErr) {
      console.warn("Gemini highlight enrich failed, falling back cleanly to Mass Upload template:", aiErr);
    }

    const mergedNotes = [rawCustomNotes, aiHighlight].filter(Boolean).join(" | ");
    const payload = buildMassUploadListingPayload({
      gameTitle: cleanGameTitle,
      platform,
      category,
      price,
      warrantyDays: safeWarranty,
      style,
      includeActivationSteps,
      includeUnboxingSop,
      includeFaq,
      customNotes: mergedNotes,
      themeOverride: aiThemeOverride,
    });

    return NextResponse.json({
      status: "success",
      source: aiHighlight ? "mass-upload-ai-enriched" : "mass-upload-standard",
      data: payload,
    });
  } catch (error: any) {
    console.error("Description API Error:", error);
    return NextResponse.json({ status: "error", message: error.message }, { status: 500 });
  }
}
