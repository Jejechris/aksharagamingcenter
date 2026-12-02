import { NextResponse } from "next/server";
import { callGemini } from "@/lib/gemini";
import {
  formatCleanShopeeTitle,
  stripEmojisAndUnsafeSymbols,
  auditShopeeTextSafety,
  ARTICLE_14080_DIGITAL_TRIGGER_RE,
  PROMO_SPAM_RE,
} from "@/lib/shopeeCompliance";
import {
  buildPureDigitalListingCopy,
  formatCleanListingCategoryLabel,
  generateShopeeHashtags,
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

function generateFallbackDescription(params: DescriptionRequest) {
  const cleanTitle = (params.gameTitle || "Minecraft: Java & Bedrock Edition").trim();
  const platform = (params.platform || "PC / Microsoft").trim();
  const category = (params.category || "Account - Private (Anti-Hackback)").trim();
  const warrantyDays = Math.max(1, Number(params.warrantyDays) || 30);
  const price = Number(params.price) || 190900;
  const style = params.style || "ultimate";

  const { seoTitle, description, hashtags } = buildPureDigitalListingCopy({
    title: cleanTitle,
    platform,
    category,
    warrantyDays,
    price,
    style,
    includeActivationSteps: params.includeActivationSteps ?? true,
    includeUnboxingSop: params.includeUnboxingSop ?? true,
    includeFaq: params.includeFaq ?? true,
    customNotes: params.customNotes || "",
  });

  const compliance_findings = auditShopeeTextSafety({
    seoTitle,
    description,
    baseTitle: cleanTitle,
    platform,
    category,
  });

  return {
    seo_title: seoTitle,
    full_description: description,
    seo_hashtags: hashtags,
    character_count: description.length,
    quick_specs: buildQuickSpecs({ platform, category, warrantyDays }),
    compliance_findings,
    cover_recommendation: buildStandardCoverRecommendation({
      gameTitle: cleanTitle,
      platform,
      category,
      warrantyDays,
    }),
  };
}

export async function POST(req: Request) {
  try {
    const body: DescriptionRequest = await req.json();

    const {
      gameTitle = "Minecraft: Java & Bedrock Edition",
      platform = "PC / Microsoft",
      category = "Account - Private (Anti-Hackback)",
      price = 190900,
      warrantyDays = 30,
      style = "ultimate",
      includeUnboxingSop = true,
      includeFaq = true,
      includeActivationSteps = true,
      customNotes = "",
    } = body;

    const cleanGameTitle = gameTitle.trim();
    const safeWarranty = Math.max(1, Number(warrantyDays) || 30);
    const enforcedSeoTitle = formatCleanShopeeTitle({
      title: cleanGameTitle,
      platform,
      category,
    });
    const cleanCategoryLabel = formatCleanListingCategoryLabel(category);
    const standardHashtags = generateShopeeHashtags({
      title: cleanGameTitle,
      platform,
      category,
    });

    const systemPrompt = `Kamu adalah Senior E-Commerce Copywriter & Shopee SEO Specialist untuk toko resmi "Akshara Gaming Center" di Indonesia.
Tugasmu adalah menyusun deskripsi produk Shopee Indonesia yang RAPI, BERSIH, INFORMATIF, PERSUASIF, dan 100% SELARAS dengan Standar Mass Upload Pure Digital Shopee.

ATURAN WAJIB STANDAR MASS UPLOAD SHOPEE (ANTI MODERASI / PASAL 14080):
1. DILARANG KERAS memakai kata pemicu Pasal Produk Digital Shopee (article/14080): "akun", "account", "login", "akses instan", "kartu akses", "tanpa paket fisik", "via chat shopee", "pengiriman digital instan".
2. DILARANG KERAS memakai kata promosi clickbait/sensitif: "100% Original", "Termurah", "Terlaris", "Best Seller", "Hot Item", "Gratis Ongkir", "Promo Gila", "bajakan", "sharing", "shared", "hackback", "crack", "carding", "bypass", "cheat", "VPN".
3. DILARANG KERAS memakai emoji, simbol dekoratif unik (★, 🔥, ✅, •), atau ALL CAPS penuh di judul, serta DILARANG mencantumkan URL/domain eksternal (https://, .com, .vercel.app, bit.ly, wa.me). Gunakan teks alfanumerik standar + tanda baca biasa (---, :, -).
4. Judul SEO HARUS PERSIS memakai: "${enforcedSeoTitle}" (jangan diubah).
5. Struktur deskripsi HARUS seragam dengan template Mass Upload resmi toko:
   - Pembuka: "Akshara Gaming Center - Original PC Game Edition" (atau Redeem Card / Activation Key sesuai format) + "${enforcedSeoTitle}"
   - DETAIL PRODUK: Judul (${cleanGameTitle}), Platform (${platform}), Format (${cleanCategoryLabel}), Region (Global - Aktif dimainkan di Indonesia)
   - KELENGKAPAN PENGIRIMAN & GARANSI: "Kartu Panduan Aktivasi dan Sertifikat Garansi Resmi (${safeWarranty} Hari)" + dukungan layanan pelanggan setiap hari.
   ${includeActivationSteps ? "- CARA AKTIVASI: langkah bersih menggunakan profil pribadi / Kartu Panduan resmi toko tanpa menyebut kata login/akun." : ""}
   ${includeUnboxingSop ? `- SYARAT GARANSI RESMI (${safeWarranty} HARI): Wajib merekam video layar tanpa jeda (no-cut) saat aktivasi pertama, klik "Pesanan Diterima" dan ulasan bintang 5.` : ""}
   ${includeFaq ? "- PERTANYAAN UMUM (FAQ): Ready stok, berjalan normal di Indonesia, cara klaim garansi resmi." : ""}
   - Baris terakhir wajib menyertakan hashtag: "${standardHashtags}"
6. Kembalikan HANYA JSON valid tanpa markdown backticks dengan format:
{
  "seo_title": "${enforcedSeoTitle}",
  "full_description": "string (deskripsi lengkap siap copy-paste ke Seller Centre)",
  "seo_hashtags": "${standardHashtags}",
  "quick_specs": ["bullet point 1", "..."],
  "cover_recommendation": {
    "theme_color": "emerald | amber | violet | cyan"
  }
}`;

    const userPrompt = `Buatkan deskripsi Shopee standar Mass Upload untuk:
- Game: ${cleanGameTitle}
- Platform: ${platform}
- Format Tampilan Bersih: ${cleanCategoryLabel}
- Harga Referensi: Rp ${Number(price || 0).toLocaleString("id-ID")}
- Garansi Resmi Toko: ${safeWarranty} Hari
- Gaya Bahasa: ${style} (ultimate = lengkap standar top seller, security = fokus keamanan & garansi, flash_sale = ringkas persuasif, clean = minimalis padat)
- Sertakan Langkah Aktivasi: ${includeActivationSteps ? "YA" : "TIDAK"}
- Sertakan SOP Video Garansi: ${includeUnboxingSop ? "YA" : "TIDAK"}
- Sertakan FAQ: ${includeFaq ? "YA" : "TIDAK"}
${customNotes ? `- Catatan Khusus Seller: ${stripEmojisAndUnsafeSymbols(customNotes)}` : ""}

Ingat: ZERO kata "akun", "account", "login", "100% original", "via chat shopee", "kartu akses", "sharing", atau "hackback".`;

    try {
      const rawAiText = await callGemini(userPrompt, systemPrompt, { jsonMode: true });
      const cleanJson = rawAiText.replace(/^```json/g, "").replace(/^```/g, "").replace(/```$/g, "").trim();
      const parsed = JSON.parse(cleanJson);

      if (parsed.full_description) {
        const cleanAiDesc = stripEmojisAndUnsafeSymbols(String(parsed.full_description)).slice(0, 2990);
        const complianceFindings = auditShopeeTextSafety({
          seoTitle: enforcedSeoTitle,
          description: cleanAiDesc,
          baseTitle: cleanGameTitle,
          platform,
          category,
        });

        const hasStrictViolation =
          complianceFindings.some((f) => f.severity === "error") ||
          ARTICLE_14080_DIGITAL_TRIGGER_RE.test(cleanAiDesc) ||
          PROMO_SPAM_RE.test(cleanAiDesc);

        if (!hasStrictViolation) {
          const cleanHashtags = stripEmojisAndUnsafeSymbols(
            String(parsed.seo_hashtags || standardHashtags)
          );
          const cleanSpecs = Array.isArray(parsed.quick_specs) && parsed.quick_specs.length > 0
            ? parsed.quick_specs
                .map((s: unknown) => stripEmojisAndUnsafeSymbols(String(s || "")))
                .filter(Boolean)
                .slice(0, 6)
            : buildQuickSpecs({ platform, category, warrantyDays: safeWarranty });

          return NextResponse.json({
            status: "success",
            source: "gemini-ai",
            data: {
              seo_title: enforcedSeoTitle,
              full_description: cleanAiDesc,
              seo_hashtags: cleanHashtags || standardHashtags,
              quick_specs: cleanSpecs,
              character_count: cleanAiDesc.length,
              compliance_findings: complianceFindings,
              cover_recommendation: buildStandardCoverRecommendation({
                gameTitle: cleanGameTitle,
                platform,
                category,
                warrantyDays: safeWarranty,
                themeOverride: parsed.cover_recommendation?.theme_color,
              }),
            },
          });
        }

        console.warn(
          "Gemini description output violated Shopee Mass Upload guard; falling back to pure-digital template:",
          complianceFindings
        );
      }
    } catch (aiErr) {
      console.warn(
        "Gemini AI description generation failed or returned invalid JSON, using template-engine:",
        aiErr
      );
    }

    const fallback = generateFallbackDescription({
      ...body,
      gameTitle: cleanGameTitle,
      platform,
      category,
      warrantyDays: safeWarranty,
    });
    return NextResponse.json({
      status: "success",
      source: "template-engine",
      data: fallback,
    });
  } catch (error: any) {
    console.error("Description API Error:", error);
    return NextResponse.json({ status: "error", message: error.message }, { status: 500 });
  }
}
