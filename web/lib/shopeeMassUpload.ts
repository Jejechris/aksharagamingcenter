import ExcelJS from "exceljs";
import JSZip from "jszip";
import {
  auditShopeeTextSafety,
  formatCleanShopeeTitle,
  stripEmojisAndUnsafeSymbols,
} from "@/lib/shopeeCompliance";

export interface ShopeeMassProductVariant {
  option_name: string; // e.g. "Standard Global", "Ultimate Edition" (max 20 chars)
  price_idr: number;
  stock: number;
  sku_variant?: string;
}

export interface ShopeeMassProductInput {
  id: string;
  title: string;
  platform: string;
  category_type?: string; // game catalog category ("Digital Key / CDKey", "Account (Full Access)")
  shopee_category_id?: string; // e.g. "101090"
  seo_title: string;
  description: string;
  price_idr: number;
  stock: number;
  sku_parent: string;
  cover_image_url: string;
  image_1_url?: string;
  image_2_url?: string;
  weight_grams?: number;
  shipping_active?: boolean;
  pre_order_days?: number | "";
  variation_name?: string; // e.g. "Edisi" (max 14 chars)
  variants?: ShopeeMassProductVariant[];
}

export interface ShopeeValidationIssue {
  sku: string;
  title: string;
  severity: "error" | "warning";
  message: string;
}

export const SHOPEE_CATEGORY_PRESETS = [
  { id: "101090", label: "101090 — Gaming & Konsol / Video Game / Game PC" },
  { id: "100772", label: "100772 — Tiket, Voucher, & Layanan / Gaming" },
  { id: "101937", label: "101937 — Komputer & Aksesoris / Software" },
  { id: "101083", label: "101083 — Gaming & Konsol / Video Game / Xbox" },
  { id: "101082", label: "101082 — Gaming & Konsol / Video Game / PlayStation" },
  { id: "101087", label: "101087 — Gaming & Konsol / Video Game / Switch" },
  { id: "101091", label: "101091 — Gaming & Konsol / Video Game / Lainnya" },
];

export function inferShopeeCategoryId(title: string, platform: string, category?: string): string {
  const combined = `${title} ${platform} ${category || ""}`.toLowerCase();
  if (/windows|office|software|antivirus|adobe|os license/.test(combined)) return "101937";
  if (/playstation|ps4|ps5|psn/.test(combined)) return "101082";
  if (/xbox/.test(combined)) return "101083";
  if (/nintendo|switch/.test(combined)) return "101087";
  return "101090"; // Gaming & Konsol / Video Game / Game PC
}

/**
 * Mengubah label kategori internal (yang mungkin berisi 'Account' / 'Anti-Hackback')
 * menjadi label produk digital yang bersih dan aman dari filter moderasi Shopee.
 */
export function formatCleanListingCategoryLabel(category?: string): string {
  const cat = (category || "").trim();
  if (!cat || /^digital\s*license$/i.test(cat)) {
    return "Lisensi Digital Resmi (Permanen Pribadi)";
  }
  if (/\bredeem\b/i.test(cat)) {
    return "Redeem Code Original 25-Digit (Aktivasi Permanen Pribadi)";
  }
  if (/\b(cdkey|cd-key|key|voucher)\b/i.test(cat) && !/\baccount\b/i.test(cat)) {
    return "CD-Key Original Resmi (Aktivasi Permanen Pribadi)";
  }
  if (/\baccount\b/i.test(cat) || /\bprivate\b/i.test(cat)) {
    return "Lisensi Private Pribadi (Akses Penuh Permanen)";
  }
  return stripEmojisAndUnsafeSymbols(
    cat.replace(/\b(akun|account)\b/gi, "Lisensi Private").replace(/\banti-?hackback\b/gi, "Proteksi Penuh")
  );
}

/**
 * Menghasilkan daftar hashtag SEO Shopee yang konsisten untuk semua fitur generator.
 */
export function generateShopeeHashtags(params: {
  title: string;
  platform?: string;
  category?: string;
}): string {
  const title = (params.title || "").trim();
  const platform = (params.platform || "PC / Steam").trim();
  const category = (params.category || "Digital License").trim();
  const isRedeem = /\bredeem\b/i.test(category);

  const tagWords = title
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 4);

  return [
    ...tagWords.map((w) => `#${w}`),
    "#AksharaGaming",
    "#GamePCOriginal",
    isRedeem ? "#RedeemCode" : "#CDKeyOriginal",
    `#${platform.replace(/[^a-zA-Z0-9]/g, "") || "PCGame"}`,
  ]
    .slice(0, 7)
    .join(" ");
}

/**
 * Menghasilkan Judul Simpel seragam dengan Cover (misal: "Minecraft: Java & Bedrock Edition (PC / Microsoft) - Private")
 * & Deskripsi 100% Alfanumerik Polos Tanpa Emoji, Tanpa ALL CAPS Spam, & Bebas Link Eksternal.
 * Menjadi Single Source of Truth untuk Mass Upload, Listing Studio, & Shopee Launchpad.
 */
export function buildPureDigitalListingCopy(params: {
  title: string;
  platform: string;
  category?: string;
  warrantyDays?: number;
  price?: number;
  style?: "ultimate" | "clean" | "flash_sale" | "security";
  includeActivationSteps?: boolean;
  includeUnboxingSop?: boolean;
  includeFaq?: boolean;
  customNotes?: string;
}): { seoTitle: string; description: string; hashtags: string } {
  const title = params.title.trim();
  const platform = (params.platform || "PC / Steam").trim();
  const category = (params.category || "Digital License").trim();
  const warrantyDays = Math.max(1, Number(params.warrantyDays) || 30);
  const style = params.style || "ultimate";
  const includeActivationSteps = params.includeActivationSteps ?? true;
  const includeUnboxingSop = params.includeUnboxingSop ?? true;
  const includeFaq = params.includeFaq ?? false;
  const cleanCustomNotes = stripEmojisAndUnsafeSymbols((params.customNotes || "").trim());

  const seoTitle = formatCleanShopeeTitle({ title, platform, category });
  const isRedeemOrKey =
    /\b(redeem|cdkey|cd-key|key|voucher)\b/i.test(category) && !/\baccount\b/i.test(category);
  const isRedeem = /\bredeem\b/i.test(category);
  const cleanCategoryLabel = formatCleanListingCategoryLabel(category);
  const hashtags = generateShopeeHashtags({ title, platform, category });

  const formattedPrice =
    typeof params.price === "number" && Number.isFinite(params.price) && params.price > 0
      ? new Intl.NumberFormat("id-ID", {
          style: "currency",
          currency: "IDR",
          maximumFractionDigits: 0,
        }).format(params.price)
      : "";

  const faqBlock = includeFaq
    ? [
        `PERTANYAAN UMUM (FAQ):`,
        `Q: Apakah produk ready stok?`,
        `A: Produk selalu ready stok selama etalase aktif dan siap diproses segera setelah pembayaran.`,
        `Q: Apakah bisa dimainkan di Indonesia?`,
        `A: Ya, produk wilayah Global dan berjalan normal dengan koneksi internet Indonesia.`,
        `Q: Bagaimana cara klaim garansi resmi ${warrantyDays} hari?`,
        `A: Sertakan rekaman video layar tanpa jeda saat aktivasi pertama dan hubungi layanan pelanggan resmi toko.`,
        ``,
      ]
    : [];

  const buyerDisclaimerLines = buildBuyerDisclaimerLines();

  let lines: string[] = [];

  if (style === "clean") {
    lines = [
      `Akshara Gaming Center - ${seoTitle}`,
      `--------------------------------------------------`,
      `DETAIL PRODUK:`,
      `- Judul: ${title}`,
      `- Platform: ${platform}`,
      `- Format: ${cleanCategoryLabel}`,
      `- Region: Global (Aktif dimainkan di Indonesia)`,
      `- Garansi Resmi Toko: ${warrantyDays} Hari`,
      ...(cleanCustomNotes ? [`- Catatan: ${cleanCustomNotes}`] : []),
      ...(includeActivationSteps
        ? [
            ``,
            `LANGKAH AKTIVASI:`,
            isRedeemOrKey
              ? `1. Aktifkan kode resmi pada halaman penukaran ${platform} menggunakan profil pribadi pembeli.`
              : `1. Ikuti panduan aktivasi pada Kartu Panduan resmi toko pada launcher ${platform}.`,
            `2. Amankan data pribadi Anda dan pastikan game berjalan normal.`,
          ]
        : []),
      ...(includeUnboxingSop
        ? [
            ``,
            `SYARAT GARANSI (${warrantyDays} HARI):`,
            `- Wajib merekam video layar tanpa jeda (no-cut) sejak panduan dibuka hingga aktivasi berhasil.`,
            `- Klik "Pesanan Diterima" dan berikan ulasan bintang 5 setelah proses berhasil.`,
          ]
        : []),
      ...faqBlock,
      ...buyerDisclaimerLines,
      ``,
      hashtags,
    ];
  } else if (style === "flash_sale") {
    lines = [
      `Akshara Gaming Center - Penawaran Resmi ${formattedPrice || ""}`.trim(),
      `${seoTitle}`,
      `--------------------------------------------------`,
      `DETAIL SINGKAT PRODUK:`,
      `- Judul: ${title}`,
      `- Platform: ${platform}`,
      `- Format: ${cleanCategoryLabel}`,
      `- Region: Global (Siap dimainkan di Indonesia)`,
      `- Perlindungan: Sertifikat Garansi Resmi Toko (${warrantyDays} Hari)`,
      ...(cleanCustomNotes ? [`- Catatan Khusus: ${cleanCustomNotes}`] : []),
      ...(includeActivationSteps
        ? [
            ``,
            `CARA ORDER & AKTIVASI CEPAT:`,
            `1. Selesaikan pembayaran di Shopee sesuai variasi yang dipilih.`,
            `2. Terima Kartu Panduan Aktivasi dan Sertifikat Garansi Resmi (${warrantyDays} Hari).`,
            `3. Ikuti panduan aktivasi langkah demi langkah dibantu layanan pelanggan setiap hari.`,
          ]
        : []),
      ...(includeUnboxingSop
        ? [
            ``,
            `KETENTUAN GARANSI RESMI:`,
            `- Wajib merekam video layar tanpa jeda (no-cut) saat aktivasi pertama kali sebagai bukti garansi.`,
            `- Klik "Pesanan Diterima" setelah berhasil aktivasi untuk mengaktifkan garansi ${warrantyDays} hari.`,
          ]
        : []),
      ...faqBlock,
      ...buyerDisclaimerLines,
      ``,
      hashtags,
    ];
  } else if (style === "security") {
    lines = [
      `Akshara Gaming Center - Keamanan & Keaslian Lisensi Terjamin`,
      `${seoTitle}`,
      `--------------------------------------------------`,
      `SPESIFIKASI & KEAMANAN PRODUK:`,
      `- Judul: ${title}`,
      `- Platform: ${platform}`,
      `- Format: ${cleanCategoryLabel}`,
      `- Kepemilikan: Permanen (Khusus 1 Pembeli Pribadi)`,
      `- Region: Global (Siap dimainkan di Indonesia)`,
      `- Update Resmi: Langsung dari server publisher ${platform}`,
      ...(cleanCustomNotes ? [`- Catatan Khusus: ${cleanCustomNotes}`] : []),
      `--------------------------------------------------`,
      ``,
      ...(includeActivationSteps
        ? [
            `KELENGKAPAN & PENGAMANAN:`,
            `1. Kartu Panduan Aktivasi Resmi dan Sertifikat Garansi Toko (${warrantyDays} Hari).`,
            `2. Panduan lengkap pengaturan keamanan pribadi dan verifikasi 2 langkah (2FA).`,
            `3. Layanan dukungan teknis pelanggan responsif setiap hari.`,
            ``,
          ]
        : []),
      ...(includeUnboxingSop
        ? [
            `SOP KLAIM GARANSI RESMI (${warrantyDays} HARI):`,
            `- Wajib merekam video layar (Screen Recording) tanpa jeda (no-cut) sejak kode/panduan dibuka hingga verifikasi selesai.`,
            `- Dilarang mengubah pengaturan region atau keamanan inti tanpa konfirmasi layanan pelanggan.`,
            `- Klik "Pesanan Diterima" dan berikan ulasan bintang 5 untuk mengaktifkan garansi penuh ${warrantyDays} hari.`,
            ``,
          ]
        : []),
      ...faqBlock,
      ...buyerDisclaimerLines,
      ``,
      hashtags,
    ];
  } else {
    // Default "ultimate" — identik 100% dengan standar Shopee Mass Upload Pure Digital
    lines = isRedeemOrKey
      ? [
          `Akshara Gaming Center - Original PC Game ${isRedeem ? "Redeem Card" : "Activation Key"}`,
          `${seoTitle}`,
          `--------------------------------------------------`,
          `DETAIL PRODUK:`,
          `- Judul: ${title}`,
          `- Platform: ${platform}`,
          `- Format: ${cleanCategoryLabel}`,
          `- Region: Global (Aktif dimainkan di Indonesia)`,
          ...(cleanCustomNotes ? [`- Catatan: ${cleanCustomNotes}`] : []),
          `--------------------------------------------------`,
          ``,
          `KELENGKAPAN PAKET & PENGIRIMAN:`,
          `1. Kartu Panduan & Kode Aktivasi Resmi dikirim sesuai pesanan.`,
          `2. Sertifikat Garansi keaslian kode resmi toko (${warrantyDays} Hari).`,
          `3. Panduan aktivasi langkah demi langkah dibantu tim layanan pelanggan setiap hari.`,
          ``,
          ...(includeActivationSteps || includeUnboxingSop
            ? [
                `CARA AKTIVASI & SYARAT GARANSI RESMI:`,
                ...(includeActivationSteps
                  ? [
                      `- Aktifkan kode resmi pada halaman penukaran platform terkait menggunakan profil pribadi pembeli.`,
                    ]
                  : []),
                ...(includeUnboxingSop
                  ? [
                      `- Wajib merekam video layar tanpa jeda (no-cut) sejak kode dibuka hingga proses aktivasi berhasil sebagai bukti garansi.`,
                      `- Klik "Pesanan Diterima" dan berikan ulasan bintang 5 setelah kode berhasil diaktifkan untuk mengaktifkan masa garansi ${warrantyDays} hari.`,
                    ]
                  : []),
                ``,
              ]
            : []),
          ...faqBlock,
          ...buyerDisclaimerLines,
          ``,
          hashtags,
        ]
      : [
          `Akshara Gaming Center - Original PC Game Edition`,
          `${seoTitle}`,
          `--------------------------------------------------`,
          `DETAIL PRODUK:`,
          `- Judul: ${title}`,
          `- Platform: ${platform}`,
          `- Tipe Produk: ${cleanCategoryLabel}`,
          `- Region: Global (Siap dimainkan langsung di Indonesia)`,
          ...(cleanCustomNotes ? [`- Catatan: ${cleanCustomNotes}`] : []),
          `--------------------------------------------------`,
          ``,
          ...(includeActivationSteps
            ? [
                `KELENGKAPAN PENGIRIMAN & GARANSI:`,
                `1. Paket Kartu Panduan Aktivasi dan Kartu Garansi Resmi (${warrantyDays} Hari).`,
                `2. Dukungan panduan penggunaan langkah demi langkah setiap hari.`,
                ``,
              ]
            : []),
          ...(includeUnboxingSop
            ? [
                `SYARAT DAN KETENTUAN GARANSI RESMI:`,
                `- Wajib merekam video layar (Screen Recording) tanpa jeda (no-cut) dari awal penerimaan hingga proses aktivasi berhasil.`,
                `- Dilarang mengubah pengaturan region atau data keamanan tanpa konfirmasi tim CS.`,
                `- Klik "Pesanan Diterima" dan berikan ulasan bintang 5 setelah proses berhasil untuk mengaktifkan masa garansi ${warrantyDays} hari.`,
                ``,
              ]
            : []),
          ...faqBlock,
          ...buyerDisclaimerLines,
          ``,
          hashtags,
        ];
  }

  return {
    seoTitle,
    description: stripEmojisAndUnsafeSymbols(lines.join("\n")).slice(0, 2990),
    hashtags,
  };
}

export function buildBuyerDisclaimerLines(): string[] {
  return [
    `CATATAN PENTING PEMBELI (WAJIB DIBACA):`,
    `- Mohon konfirmasi ketersediaan stok, edisi, serta harga terbaru kepada admin melalui fitur pesan toko sebelum melakukan checkout.`,
    `- Harga dan stok sewaktu-waktu dapat menyesuaikan ketersediaan distributor resmi. Jika terjadi ketidaksesuaian harga atau stok saat pesanan masuk, admin berhak mengonfirmasi ulang atau membatalkan pesanan demi menjaga transparansi transaksi.`,
    `- Pastikan perangkat PC Anda memenuhi spesifikasi minimum game dan wilayah aktivasi yang tertera pada deskripsi produk.`,
    `- Dengan melakukan pemesanan, pembeli dianggap telah membaca, memahami, dan menyetujui seluruh deskripsi, aturan garansi, serta syarat dan ketentuan toko.`,
  ];
}

export function validateMassUploadItems(items: ShopeeMassProductInput[]): ShopeeValidationIssue[] {
  const issues: ShopeeValidationIssue[] = [];
  const seenTitles = new Map<string, string>();
  const seenCovers = new Map<string, string>();
  const seenSkus = new Set<string>();

  for (const item of items) {
    const sku = (item.sku_parent || item.id).trim();
    const titleKey = (item.seo_title || item.title).trim().toLowerCase();

    if ((item.seo_title || "").trim().length > 255) {
      issues.push({ sku, title: item.title, severity: "error", message: "Nama produk melebihi batas 255 karakter." });
    }
    if ((item.description || "").trim().length > 3000) {
      issues.push({ sku, title: item.title, severity: "error", message: "Deskripsi produk melebihi 3000 karakter." });
    }

    const safetyChecks = auditShopeeTextSafety({
      seoTitle: item.seo_title || "",
      description: item.description || "",
      baseTitle: item.title,
      platform: item.platform,
      category: item.category_type,
    });
    for (const s of safetyChecks) {
      issues.push({
        sku,
        title: item.title,
        severity: s.severity,
        message: s.message,
      });
    }

    if (seenTitles.has(titleKey)) {
      issues.push({
        sku,
        title: item.title,
        severity: "error",
        message: `Judul SEO duplikat dengan SKU ${seenTitles.get(titleKey)}.`,
      });
    } else {
      seenTitles.set(titleKey, sku);
    }

    if (seenSkus.has(sku)) {
      issues.push({ sku, title: item.title, severity: "error", message: `SKU Induk "${sku}" duplikat.` });
    } else {
      seenSkus.add(sku);
    }

    if (!item.cover_image_url || !/^https?:\/\//i.test(item.cover_image_url.trim())) {
      issues.push({
        sku,
        title: item.title,
        severity: "warning",
        message: "Foto Sampul belum berupa link HTTPS publik (klik 'Render & Host Thumbnail' terlebih dahulu).",
      });
    } else {
      const cov = item.cover_image_url.trim();
      if (/localhost|127\.0\.0\.1/i.test(cov)) {
        issues.push({
          sku,
          title: item.title,
          severity: "warning",
          message: "URL Foto Sampul masih localhost — isi Origin URL Vercel Anda agar bisa ditarik server Shopee.",
        });
      }
      if (seenCovers.has(cov)) {
        issues.push({
          sku,
          title: item.title,
          severity: "error",
          message: `Foto Sampul sama persis dengan ${seenCovers.get(cov)} (Shopee melarang foto duplikat).`,
        });
      } else {
        seenCovers.set(cov, sku);
      }
    }

    const variants = Array.isArray(item.variants) && item.variants.length > 0 ? item.variants : null;
    if (variants) {
      if ((item.variation_name || "").trim().length > 14) {
        issues.push({ sku, title: item.title, severity: "error", message: "Nama Variasi 1 maksimal 14 karakter." });
      }
      const prices = variants.map((v) => Number(v.price_idr) || 0).filter((p) => p > 0);
      if (prices.length >= 2) {
        const minP = Math.min(...prices);
        const maxP = Math.max(...prices);
        if (maxP / minP > 7) {
          issues.push({
            sku,
            title: item.title,
            severity: "error",
            message: `Rasio harga variasi ${(maxP / minP).toFixed(1)}x melebihi batas Shopee (maks 7x).`,
          });
        }
      }
    } else if ((Number(item.price_idr) || 0) < 99 || (Number(item.price_idr) || 0) > 150000000) {
      issues.push({ sku, title: item.title, severity: "error", message: "Harga Shopee harus Rp 99 s/d Rp 150.000.000." });
    }
  }

  return issues;
}

// 38 exact Shopee Mass Upload template columns
const SHOPEE_INTERNAL_KEYS = [
  "ps_category|0|0",
  "ps_product_name|1|0",
  "ps_product_description|1|0",
  "ps_maximum_purchase_quantity|0|0",
  "ps_maximum_purchase_quantity_start_date|0|0",
  "ps_maximum_purchase_quantity_time_period|0|0",
  "ps_maximum_purchase_quantity_end_date|0|0",
  "ps_minimum_purchase_quantity|0|0",
  "ps_sku_parent_short|0|0",
  "ps_dangerous_goods|0|0",
  "et_title_variation_integration_no|0|0",
  "et_title_variation_1|0|0",
  "et_title_option_for_variation_1|0|0",
  "et_title_image_per_variation|0|3",
  "et_title_variation_2|0|0",
  "et_title_option_for_variation_2|0|0",
  "ps_price|1|1",
  "ps_stock|0|1",
  "ps_sku_short|0|0",
  "ps_new_size_chart|0|1",
  "et_title_size_chart|0|3",
  "ps_gtin_code|0|0",
  "ps_item_cover_image|1|3",
  "ps_item_image_1|0|3",
  "ps_item_image_2|0|3",
  "ps_item_image_3|0|3",
  "ps_item_image_4|0|3",
  "ps_item_image_5|0|3",
  "ps_item_image_6|0|3",
  "ps_item_image_7|0|3",
  "ps_item_image_8|0|3",
  "ps_weight|1|1",
  "ps_length|0|1",
  "ps_width|0|1",
  "ps_height|0|1",
  "channel_id.8003|0|0",
  "ps_product_pre_order_dts|0|1",
  "et_title_reason|0|0",
];

const SHOPEE_METADATA_ROW = [
  "basic",
  "32d05d7b1ef8cb794e3c2d4c91ae9cb8",
  "0",
  "1935832174",
  ...Array(SHOPEE_INTERNAL_KEYS.length - 4).fill(""),
];

const SHOPEE_HUMAN_HEADERS = [
  "Kategori",
  "Nama Produk",
  "Deskripsi Produk",
  "Maks. Jumlah Pembelian",
  "Maks. Jumlah Pembelian - Tanggal Mulai",
  "Maks. Jumlah Pembelian - Jumlah Hari",
  "Maks. Jumlah Pembelian - Tanggal Berakhir",
  "Min. Jumlah Pembelian",
  "SKU Induk",
  "Produk Berbahaya",
  "Kode Integrasi Variasi",
  "Nama Variasi 1",
  "Varian untuk Variasi 1",
  "Foto Produk per Varian",
  "Nama Variasi 2",
  "Varian untuk Variasi 2",
  "Harga",
  "Stok",
  "Kode Variasi",
  "Template Panduan Ukuran",
  "Foto Panduan Ukuran",
  "GTIN",
  "Foto Sampul",
  "Foto Produk 1",
  "Foto Produk 2",
  "Foto Produk 3",
  "Foto Produk 4",
  "Foto Produk 5",
  "Foto Produk 6",
  "Foto Produk 7",
  "Foto Produk 8",
  "Berat",
  "Panjang",
  "Lebar",
  "Tinggi",
  "Reguler (Cashless)",
  "Dikirim Dalam Pre-order",
  "Alasan Gagal",
];

const SHOPEE_REQUIRED_ROW = [
  "Opsional",
  "Wajib",
  "Wajib",
  "Wajib Bersyarat",
  "Wajib Bersyarat",
  "Wajib Bersyarat",
  "Wajib Bersyarat",
  "Opsional",
  "Opsional",
  "Opsional",
  "Wajib Bersyarat",
  "Wajib Bersyarat",
  "Wajib Bersyarat",
  "Wajib Bersyarat",
  "Wajib Bersyarat",
  "Wajib Bersyarat",
  "Wajib",
  "Wajib Bersyarat",
  "Opsional",
  "Wajib Bersyarat",
  "Wajib Bersyarat",
  "Opsional",
  "Wajib",
  "Opsional",
  "Opsional",
  "Opsional",
  "Opsional",
  "Opsional",
  "Opsional",
  "Opsional",
  "Opsional",
  "Wajib",
  "Wajib Bersyarat",
  "Wajib Bersyarat",
  "Wajib Bersyarat",
  "Wajib Bersyarat",
  "Opsional",
  "",
];

function buildProductRowsForKeys(
  items: ShopeeMassProductInput[],
  keysRow: string[]
): Array<Array<string | number>> {
  const rows: Array<Array<string | number>> = [];
  let integrationSeq = 101;

  for (const item of items) {
    const categoryId = (
      item.shopee_category_id || inferShopeeCategoryId(item.title, item.platform, item.category_type)
    ).trim();
    const skuParent = (item.sku_parent || item.id).slice(0, 100);
    const weight = Math.max(1, Math.round(Number(item.weight_grams) || 1));
    const shipStatus = item.shipping_active === false ? "Tidak Aktif" : "Aktif";
    const variants =
      Array.isArray(item.variants) && item.variants.length > 0
        ? item.variants
        : [{ option_name: "", price_idr: item.price_idr, stock: item.stock, sku_variant: skuParent }];
    const hasVariations = Array.isArray(item.variants) && item.variants.length > 0;
    const varIntegration = hasVariations ? String(integrationSeq++) : "";
    const varName = hasVariations ? (item.variation_name || "Edisi").slice(0, 14) : "";

    variants.forEach((v, vIdx) => {
      const isFirstRow = vIdx === 0;
      const cleanDesc = isFirstRow ? (item.description || "").slice(0, 3000) : "";
      const cleanTitle = isFirstRow ? (item.seo_title || item.title).slice(0, 255) : "";

      const rowArr = keysRow.map((rawKey) => {
        const key = String(rawKey || "").split("|")[0].trim();
        switch (key) {
          case "ps_category":
            return categoryId;
          case "ps_product_name":
            return cleanTitle;
          case "ps_product_description":
            return cleanDesc;
          case "ps_minimum_purchase_quantity":
            return isFirstRow ? 1 : "";
          case "ps_sku_parent_short":
            return skuParent;
          case "ps_dangerous_goods":
            return isFirstRow ? "No (ID)" : "";
          case "et_title_variation_integration_no":
            return varIntegration;
          case "et_title_variation_1":
            return varName;
          case "et_title_option_for_variation_1":
            return hasVariations ? v.option_name.slice(0, 20) : "";
          case "ps_price":
            return Math.max(99, Math.round(Number(v.price_idr) || Number(item.price_idr) || 99000));
          case "ps_stock":
            return Math.max(0, Math.round(Number(v.stock) ?? Number(item.stock) ?? 10));
          case "ps_sku_short":
            return (v.sku_variant || (hasVariations ? `${skuParent}-V${vIdx + 1}` : skuParent)).slice(0, 100);
          case "ps_item_cover_image":
            return isFirstRow ? (item.cover_image_url || "").trim() : "";
          case "ps_item_image_1":
            return isFirstRow ? (item.image_1_url || "").trim() : "";
          case "ps_item_image_2":
            return isFirstRow ? (item.image_2_url || "").trim() : "";
          case "ps_weight":
            return weight;
          case "channel_id.8003":
          case "channel_id_":
            return shipStatus;
          case "ps_product_pre_order_dts":
            return item.pre_order_days ? Number(item.pre_order_days) : "";
          default:
            return "";
        }
      });
      rows.push(rowArr);
    });
  }
  return rows;
}

function stripInvalidXmlControlChars(str: string): string {
  return str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

function escapeXmlText(str: string): string {
  return stripInvalidXmlControlChars(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function unescapeXmlText(str: string): string {
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function colIndexToLetters(col1Based: number): string {
  let n = col1Based;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters || "A";
}

function colLettersToIndex(letters: string): number {
  let res = 0;
  for (let i = 0; i < letters.length; i++) {
    res = res * 26 + (letters.charCodeAt(i) - 64);
  }
  return res;
}

function parseSharedStringsIndex(sharedStringsXml: string | null): {
  entries: string[];
  strToIdx: Map<string, number>;
} {
  const entries: string[] = [];
  const strToIdx = new Map<string, number>();
  if (!sharedStringsXml) return { entries, strToIdx };

  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m: RegExpExecArray | null;
  while ((m = siRegex.exec(sharedStringsXml)) !== null) {
    const inner = m[1];
    const tParts: string[] = [];
    const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
    let tm: RegExpExecArray | null;
    while ((tm = tRegex.exec(inner)) !== null) {
      tParts.push(unescapeXmlText(tm[1]));
    }
    const val = tParts.join("");
    const idx = entries.length;
    entries.push(val);
    if (!/<r[\s>]/.test(inner) && !strToIdx.has(val)) {
      strToIdx.set(val, idx);
    }
  }
  return { entries, strToIdx };
}

function resolveTemplateWorksheetPath(workbookXml: string, relsXml: string): string {
  const sheetMatches = Array.from(workbookXml.matchAll(/<sheet\b([^>]*)\/?>/g));
  let targetRid = "";
  for (const sm of sheetMatches) {
    const attrs = sm[1];
    const name = attrs.match(/name="([^"]*)"/)?.[1] || "";
    const rid = attrs.match(/r:id="([^"]*)"/)?.[1] || "";
    if (name.toLowerCase() === "template" && rid) {
      targetRid = rid;
      break;
    }
  }
  if (!targetRid && sheetMatches.length > 0) {
    const fallbackSheet = sheetMatches[Math.min(1, sheetMatches.length - 1)];
    targetRid = fallbackSheet[1].match(/r:id="([^"]*)"/)?.[1] || "";
  }
  if (targetRid) {
    const relMatches = Array.from(relsXml.matchAll(/<Relationship\b([^>]*)\/?>/g));
    for (const rm of relMatches) {
      const attrs = rm[1];
      const id = attrs.match(/Id="([^"]*)"/)?.[1] || "";
      const target = attrs.match(/Target="([^"]*)"/)?.[1] || "";
      if (id === targetRid && target) {
        return target.startsWith("/") ? target.slice(1) : target.startsWith("xl/") ? target : `xl/${target}`;
      }
    }
  }
  return "xl/worksheets/sheet2.xml";
}

function extractRowCells(rowXml: string, sharedStrings: string[]): string[] {
  const cells: string[] = [];
  const cellRegex = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let cm: RegExpExecArray | null;
  while ((cm = cellRegex.exec(rowXml)) !== null) {
    const attrs = cm[1];
    const body = cm[2] || "";
    const refMatch = attrs.match(/r="([A-Z]+)\d+"/);
    if (!refMatch) continue;
    const colIdx = colLettersToIndex(refMatch[1]);
    const tType = attrs.match(/t="([^"]*)"/)?.[1] || "";
    let val = "";
    if (tType === "s") {
      const vMatch = body.match(/<v>(\d+)<\/v>/);
      val = vMatch ? sharedStrings[Number(vMatch[1])] ?? "" : "";
    } else if (tType === "inlineStr") {
      const tParts: string[] = [];
      const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
      let tm: RegExpExecArray | null;
      while ((tm = tRegex.exec(body)) !== null) {
        tParts.push(unescapeXmlText(tm[1]));
      }
      val = tParts.join("");
    } else {
      const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
      val = vMatch ? unescapeXmlText(vMatch[1]) : "";
    }
    while (cells.length < colIdx) cells.push("");
    cells[colIdx - 1] = val;
  }
  return cells;
}

/**
 * Menyuntikkan baris produk ke file .xlsx Template Resmi Shopee secara bedah OOXML (JSZip)
 * agar seluruh 7 sheet (Panduan, Template, Contoh Upload, Jangka Dikirim Dalam Pre-order,
 * Daftar template panduan ukuran, HiddenShopBrand, HiddenTax), metadata Row 1-6,
 * sheetProtection, dan dataValidations tetap 100% utuh seperti unduhan Seller Centre.
 */
async function injectProductsIntoShopeeTemplateZip(
  baseBuffer: Buffer,
  items: ShopeeMassProductInput[]
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(baseBuffer);
  const workbookXml = (await zip.file("xl/workbook.xml")?.async("string")) || "";
  const relsXml = (await zip.file("xl/_rels/workbook.xml.rels")?.async("string")) || "";
  const templateSheetPath = resolveTemplateWorksheetPath(workbookXml, relsXml);
  const sheetFile = zip.file(templateSheetPath) || zip.file("xl/worksheets/sheet2.xml") || zip.file("xl/worksheets/sheet1.xml");
  if (!sheetFile) {
    throw new Error("Sheet Template tidak ditemukan pada file Excel Shopee.");
  }

  const resolvedPath = sheetFile.name;
  const sheetXml = await sheetFile.async("string");
  const ssFile = zip.file("xl/sharedStrings.xml");
  const ssXml = ssFile ? await ssFile.async("string") : null;
  const { entries: sharedEntries, strToIdx } = parseSharedStringsIndex(ssXml);

  // Parse default column style indices from <cols>
  const colStyles: Record<number, string> = {};
  for (const m of Array.from(sheetXml.matchAll(/<col\b([^>]*)(?:\/>|>[\s\S]*?<\/col>)/g))) {
    const attrs = m[1];
    const min = Number(attrs.match(/min="(\d+)"/)?.[1] || 0);
    const max = Number(attrs.match(/max="(\d+)"/)?.[1] || 0);
    const style = attrs.match(/style="(\d+)"/)?.[1] || "";
    if (min > 0 && style) {
      const cap = Math.min(max || min, 100);
      for (let c = min; c <= cap; c++) {
        colStyles[c] = style;
      }
    }
  }

  // Extract rows inside <sheetData>...</sheetData>
  const sheetDataMatch = sheetXml.match(/<sheetData>([\s\S]*?)<\/sheetData>/);
  const emptySheetDataMatch = sheetDataMatch ? null : sheetXml.match(/<sheetData\s*\/>/);
  if (!sheetDataMatch && !emptySheetDataMatch) {
    throw new Error("Struktur sheetData pada template Shopee tidak valid.");
  }

  const existingSheetData = sheetDataMatch ? sheetDataMatch[1] : "";
  const rowBlocks: Array<{ rNum: number; xml: string; cells: string[] }> = [];
  const rowRegex = /<row\b([^>]*)(?:\/>|>([\s\S]*?)<\/row>)/g;
  let rm: RegExpExecArray | null;
  while ((rm = rowRegex.exec(existingSheetData)) !== null) {
    const rAttr = Number(rm[1].match(/\br="(\d+)"/)?.[1] || 0);
    if (!rAttr) continue;
    const cells = rAttr <= 12 ? extractRowCells(rm[0], sharedEntries) : [];
    rowBlocks.push({ rNum: rAttr, xml: rm[0], cells });
  }

  // Locate ps_category internal keys row (normally row 1) and header end row (normally row 6 -> dataStartRow = 7)
  let keysRowIdx = 1;
  let headerKeys: string[] = [];
  for (const rb of rowBlocks) {
    if (rb.rNum > 10) break;
    if (rb.cells.some((v) => String(v || "").trim().startsWith("ps_category"))) {
      keysRowIdx = rb.rNum;
      headerKeys = rb.cells.map((v) => String(v || "").trim());
      break;
    }
  }
  if (headerKeys.length === 0) {
    headerKeys = SHOPEE_INTERNAL_KEYS;
  }

  let dataStartRow = keysRowIdx + 6;
  for (const rb of rowBlocks) {
    if (rb.rNum <= keysRowIdx || rb.rNum > 12) continue;
    const firstCell = String(rb.cells[0] || "").trim();
    const secondCell = String(rb.cells[1] || "").trim();
    if (
      firstCell === "Kategori" ||
      firstCell === "Opsional" ||
      firstCell.startsWith("Mohon") ||
      firstCell.startsWith("Pilih") ||
      secondCell.startsWith("Nama produk") ||
      secondCell.startsWith("Mohon") ||
      secondCell.startsWith("Pilih") ||
      secondCell.startsWith("Masukkan")
    ) {
      dataStartRow = Math.max(dataStartRow, rb.rNum + 1);
    }
  }

  // Preserve rows 1..(dataStartRow - 1) byte-for-byte
  const headerRowsXml = rowBlocks
    .filter((rb) => rb.rNum < dataStartRow)
    .map((rb) => rb.xml)
    .join("");

  const appendedSiXml: string[] = [];
  const getOrAddSharedString = (val: string): number => {
    const clean = stripInvalidXmlControlChars(val);
    const existing = strToIdx.get(clean);
    if (existing !== undefined) return existing;
    const nextIdx = sharedEntries.length;
    sharedEntries.push(clean);
    strToIdx.set(clean, nextIdx);
    const needsPreserve = /^\s|\s$|[\r\n]/.test(clean);
    appendedSiXml.push(
      `<si><t${needsPreserve ? ' xml:space="preserve"' : ""}>${escapeXmlText(clean)}</t></si>`
    );
    return nextIdx;
  };

  const generatedRows = buildProductRowsForKeys(items, headerKeys);
  const dataRowsXml = generatedRows
    .map((rowVals, idx) => {
      const rowNum = dataStartRow + idx;
      const cellXmls: string[] = [];
      rowVals.forEach((val, cIdx) => {
        if (val === "" || val === null || val === undefined) return;
        const colNum = cIdx + 1;
        const colRef = colIndexToLetters(colNum);
        const sIdx = colStyles[colNum];
        const sAttr = sIdx ? ` s="${sIdx}"` : "";

        if (typeof val === "number" && Number.isFinite(val)) {
          cellXmls.push(`<c r="${colRef}${rowNum}"${sAttr}><v>${val}</v></c>`);
        } else {
          const strVal = String(val);
          if (ssXml !== null) {
            const ssIdx = getOrAddSharedString(strVal);
            cellXmls.push(`<c r="${colRef}${rowNum}"${sAttr} t="s"><v>${ssIdx}</v></c>`);
          } else {
            const clean = stripInvalidXmlControlChars(strVal);
            const needsPreserve = /^\s|\s$|[\r\n]/.test(clean);
            cellXmls.push(
              `<c r="${colRef}${rowNum}"${sAttr} t="inlineStr"><is><t${
                needsPreserve ? ' xml:space="preserve"' : ""
              }>${escapeXmlText(clean)}</t></is></c>`
            );
          }
        }
      });
      return `<row customHeight="true" ht="24" r="${rowNum}">${cellXmls.join("")}</row>`;
    })
    .join("");

  const lastRow = Math.max(dataStartRow - 1, dataStartRow + generatedRows.length - 1);
  const maxColLetter = colIndexToLetters(Math.max(headerKeys.length, SHOPEE_INTERNAL_KEYS.length));

  let updatedSheetXml = sheetDataMatch
    ? sheetXml.replace(/<sheetData>[\s\S]*?<\/sheetData>/, `<sheetData>${headerRowsXml}${dataRowsXml}</sheetData>`)
    : sheetXml.replace(/<sheetData\s*\/>/, `<sheetData>${headerRowsXml}${dataRowsXml}</sheetData>`);

  if (/<dimension\b[^>]*\/?>/.test(updatedSheetXml)) {
    updatedSheetXml = updatedSheetXml.replace(
      /<dimension\b[^>]*\/?>(?:<\/dimension>)?/,
      `<dimension ref="A1:${maxColLetter}${lastRow}"></dimension>`
    );
  }

  zip.file(resolvedPath, updatedSheetXml);

  if (ssXml !== null && appendedSiXml.length > 0) {
    const newUnique = sharedEntries.length;
    let updatedSsXml = ssXml.replace(/<\/sst>\s*$/, `${appendedSiXml.join("")}</sst>`);
    updatedSsXml = updatedSsXml.replace(/\bcount="\d+"/, `count="${newUnique}"`);
    updatedSsXml = updatedSsXml.replace(/\buniqueCount="\d+"/, `uniqueCount="${newUnique}"`);
    zip.file("xl/sharedStrings.xml", updatedSsXml);
  }

  const outBuf = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  return outBuf;
}

/**
 * Menghasilkan file Excel (.xlsx) resmi untuk Shopee Seller Centre Mass Upload.
 * Menggunakan template resmi Seller Centre (7 sheet + hidden sheets + validation metadata)
 * baik dari unggahan `customTemplateBase64` maupun template resmi bawaan di `data/shopee-basic-template.xlsx`.
 */
export async function generateShopeeMassUploadWorkbook(
  items: ShopeeMassProductInput[],
  options?: { customTemplateBase64?: string; templateBuffer?: Buffer }
): Promise<Buffer> {
  if (options?.customTemplateBase64) {
    const cleanB64 = options.customTemplateBase64.replace(/^data:[^;]+;base64,/, "").trim();
    const buf = Buffer.from(cleanB64, "base64");
    return injectProductsIntoShopeeTemplateZip(buf, items);
  }

  if (options?.templateBuffer && options.templateBuffer.length > 0) {
    return injectProductsIntoShopeeTemplateZip(options.templateBuffer, items);
  }

  throw new Error(
    "Template resmi Shopee (data/shopee-basic-template.xlsx) tidak ditemukan di server. Upload template .xlsx dari Seller Centre terlebih dahulu."
  );
}

/**
 * Menghasilkan Sheet "Mass Update Harga & Stok" (untuk sinkronisasi cepat ke listing Shopee yang sudah live)
 */
export async function generateShopeeMassUpdateWorkbook(
  items: ShopeeMassProductInput[]
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Mass_Update_Harga_Stok");
  const header = sheet.addRow([
    "SKU Induk",
    "Kode Variasi",
    "Nama Produk",
    "Harga Jual Shopee (IDR)",
    "Stok Aman Rekomendasi",
    "Status Listing",
  ]);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };

  for (const item of items) {
    const variants =
      Array.isArray(item.variants) && item.variants.length > 0
        ? item.variants
        : [{ option_name: "", price_idr: item.price_idr, stock: item.stock, sku_variant: item.sku_parent }];
    variants.forEach((v, idx) => {
      sheet.addRow([
        item.sku_parent,
        v.sku_variant || `${item.sku_parent}-V${idx + 1}`,
        item.seo_title || item.title,
        Math.round(Number(v.price_idr) || item.price_idr),
        Math.max(0, Math.round(Number(v.stock) ?? item.stock)),
        "AKTIF",
      ]);
    });
  }

  sheet.columns = [
    { width: 24 },
    { width: 24 },
    { width: 48 },
    { width: 24 },
    { width: 22 },
    { width: 16 },
  ];

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}
