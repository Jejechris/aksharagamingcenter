import ExcelJS from "exceljs";
import { auditShopeeTextSafety } from "@/lib/shopeeCompliance";
import { buildPureDigitalListingCopy } from "@/lib/shopeeMassUpload";

export type ShopeeMassUpdateTemplateType =
  | "basic_info"
  | "sales_info"
  | "shipping_info"
  | "dts_info"
  | "republish"
  | "media_info";

export interface ShopeeTemplateTokenMeta {
  type: ShopeeMassUpdateTemplateType;
  hash: string;
  flag: string;
  shop_id: string;
  search_condition: string;
  updated_at?: string;
}

export interface ShopeeLiveProductEntry {
  product_id: string;
  catalog_id: string; // Resolved catalog id (e.g., "game-terraria-02" for 29595994986)
  parent_sku: string; // Raw SKU Induk on Shopee ("" if missing on Shopee)
  product_name: string;
  category_label: string;
  variation_id: string;
  variation_name: string;
  variation_sku: string;
  price_shopee_idr: number;
  stock_shopee: number;
  min_purchase: number;
  cover_image_cf: string;
  image_1_cf: string;
  weight_grams: number;
  length_cm: number;
  width_cm: number;
  height_cm: number;
  shipping_active: boolean;
  shipping_fee: string;
  dts_days: number;
  republish_action: string; // e.g., "" | "Arsipkan" | "Tampilkan"
  needs_basic_cleanup: boolean; // true if missing SKU Induk or legacy Article 14080 description
  is_legacy_duplicate: boolean; // true for dummy/duplicate rows (53268833539, 51668842305, 49368859166)
  last_description?: string; // Last imported Shopee description from basic_info
  last_price_changed_at?: string | null; // Track 7-day Shopee discount penalty lock
  last_synced_at: string;
}

export interface ShopeeLiveStorePayload {
  shop_id: string;
  tokens: Record<ShopeeMassUpdateTemplateType, ShopeeTemplateTokenMeta>;
  products: Record<string, ShopeeLiveProductEntry>; // Keyed by Shopee product_id
}

export const DEFAULT_SHOPEE_TEMPLATE_TOKENS: Record<
  ShopeeMassUpdateTemplateType,
  ShopeeTemplateTokenMeta
> = {
  basic_info: {
    type: "basic_info",
    hash: "31088f6adee4ec7cf043840b511a8b1d",
    flag: "0",
    shop_id: "1935832174",
    search_condition: '{"search_condition":{}}',
  },
  media_info: {
    type: "media_info",
    hash: "cfddb314ca042a3d7436035a13c2e124",
    flag: "0",
    shop_id: "1935832174",
    search_condition: '{"search_condition":{}}',
  },
  dts_info: {
    type: "dts_info",
    hash: "9b84858d694944bc0631e9ebad24e68c",
    flag: "0",
    shop_id: "1935832174",
    search_condition: '{"search_condition":{}}',
  },
  republish: {
    type: "republish",
    hash: "66b3453a1919512f20c3a6ad0b61f0c1",
    flag: "0",
    shop_id: "1935832174",
    search_condition: '{"search_condition":{}}',
  },
  shipping_info: {
    type: "shipping_info",
    hash: "9a4a1531ad86bf7dbe5760183fb607d5",
    flag: "0",
    shop_id: "1935832174",
    search_condition: '{"search_condition":{}}',
  },
  sales_info: {
    type: "sales_info",
    hash: "35b74571cd927608dc4cc2b998b916cb",
    flag: "0",
    shop_id: "1935832174",
    search_condition: '{"search_condition":{}}',
  },
};

export interface ShopeeMassUpdateDiffRow {
  product_id: string;
  catalog_id: string;
  parent_sku: string;
  variation_id: string;
  product_name: string;
  recommended_title: string;
  recommended_description: string;
  category_label: string;
  catalog_status: string;
  // Shopee live values
  shopee_price_idr: number;
  shopee_stock: number;
  shopee_dts: number;
  shopee_weight_g: number;
  shopee_length_cm: number;
  shopee_width_cm: number;
  shopee_height_cm: number;
  shopee_shipping_active: boolean;
  shopee_shipping_fee: string;
  shopee_republish_action: string;
  shopee_description?: string;
  shopee_cover_cf: string;
  shopee_image_1_cf: string;
  // Website recommended / editable target values
  cogs_net_idr?: number;
  break_even_price_idr?: number;
  target_price_idr: number;
  target_stock: number;
  target_dts: number;
  target_weight_g: number;
  target_length_cm: number;
  target_width_cm: number;
  target_height_cm: number;
  target_shipping_active: boolean;
  target_shipping_fee: string;
  target_republish_action: "Arsipkan" | "Tampilkan" | "";
  target_cover_url: string;
  target_image_1_url: string;
  is_instant_supplier: boolean;
  // Diff / action telemetry
  price_diff_idr: number;
  stock_diff: number;
  needs_sales_sync: boolean;
  needs_basic_cleanup: boolean;
  needs_shipping_sync: boolean;
  needs_dts_sync: boolean;
  needs_republish_archive: boolean;
  is_legacy_duplicate: boolean;
  price_raised_within_7d: boolean;
  days_since_price_raise: number | null;
  delta_reasons: string[];
}

export function buildSeededShopeeLiveStore(): ShopeeLiveStorePayload {
  const now = "2026-12-02T06:13:27.000Z";
  const rows: Array<
    Omit<ShopeeLiveProductEntry, "last_synced_at" | "min_purchase" | "length_cm" | "width_cm" | "height_cm" | "shipping_active" | "shipping_fee" | "dts_days" | "republish_action"> & {
      lwh?: number;
      republish?: string;
    }
  > = [
    { product_id: "54222336356", catalog_id: "eneba-assetto-corsa-cdkey", parent_sku: "eneba-assetto-corsa-cdkey", product_name: "Assetto Corsa (Steam) - CD-Key", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "441789251614", variation_name: "", variation_sku: "eneba-assetto-corsa-cdkey", price_shopee_idr: 115000, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/br-11134275-820mf-mw33cp1pl69vcd", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "54222336348", catalog_id: "eneba-trend-borderlands3-82784", parent_sku: "eneba-trend-borderlands3-82784", product_name: "Borderlands 3 (Steam) - CD-Key", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "416789258994", variation_name: "", variation_sku: "eneba-trend-borderlands3-82784", price_shopee_idr: 112900, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81ztj-mw33cpkv4ft63a", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "54222336344", catalog_id: "eneba-trend-thehuntercalloft-82782", parent_sku: "eneba-trend-thehuntercalloft-82782", product_name: "theHunter: Call of the Wild™ (Steam) - CD-Key", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "411789259098", variation_name: "", variation_sku: "eneba-trend-thehuntercalloft-82782", price_shopee_idr: 73900, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81zti-mw33cpa6k2ko25", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "54122336384", catalog_id: "eneba-rdr2-cdkey", parent_sku: "eneba-rdr2-cdkey", product_name: "Red Dead Redemption 2 (Rockstar Games) - CD-Key", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "436789261681", variation_name: "", variation_sku: "eneba-rdr2-cdkey", price_shopee_idr: 300000, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81ztl-mw33cp148v7x0b", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "53972392787", catalog_id: "eneba-trend-psychonauts2-07910", parent_sku: "eneba-trend-psychonauts2-07910", product_name: "Psychonauts 2 (Steam) - CD-Key", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "436789261844", variation_name: "", variation_sku: "eneba-trend-psychonauts2-07910", price_shopee_idr: 58900, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/br-11134275-820mg-mw33cp3nmjnn6d", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "53972392727", catalog_id: "eneba-trend-humanfallflat-82780", parent_sku: "eneba-trend-humanfallflat-82780", product_name: "Human Fall Flat (Steam) - CD-Key", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "336789286319", variation_name: "", variation_sku: "eneba-trend-humanfallflat-82780", price_shopee_idr: 49900, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81ztk-mw33coxv40sk40", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "53972392672", catalog_id: "g2g-left4dead2", parent_sku: "g2g-left4dead2", product_name: "Left 4 Dead 2 (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "336789286246", variation_name: "", variation_sku: "g2g-left4dead2", price_shopee_idr: 50000, stock_shopee: 1, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81ztp-mw33cp9cju9z58", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "53972392671", catalog_id: "g2g-forza-horizon5", parent_sku: "g2g-forza-horizon5", product_name: "Forza Horizon 5: Standard Edition (PC / Microsoft) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "436789261682", variation_name: "", variation_sku: "g2g-forza-horizon5", price_shopee_idr: 279000, stock_shopee: 5, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81zth-mw33coyzvxtzc3", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "53772546971", catalog_id: "g2g-the-forest", parent_sku: "g2g-the-forest", product_name: "The Forest (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "386801222891", variation_name: "", variation_sku: "g2g-the-forest", price_shopee_idr: 16900, stock_shopee: 5, cover_image_cf: "https://cf.shopee.co.id/file/br-11134275-820ll-mw87m5w1tloge9", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztq-mw87m5kzoe166a", weight_grams: 1, needs_basic_cleanup: false, is_legacy_duplicate: false },
    { product_id: "53772546905", catalog_id: "g2g-lethal-company", parent_sku: "g2g-lethal-company", product_name: "Lethal Company (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "426801213280", variation_name: "", variation_sku: "g2g-lethal-company", price_shopee_idr: 88900, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81zti-mw87m56k3xfw3d", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztq-mw87m5kzoe166a", weight_grams: 1, needs_basic_cleanup: false, is_legacy_duplicate: false },
    { product_id: "53268833539", catalog_id: "", parent_sku: "", product_name: "Don't Starve Together (Steam) - Redeem Code", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "426581595773", variation_name: "", variation_sku: "", price_shopee_idr: 130000, stock_shopee: 99, cover_image_cf: "https://cf.shopee.co.id/file/id-11134207-81ztl-mu040efta9kz6f", image_1_cf: "", weight_grams: 1, lwh: 1, republish: "Arsipkan", needs_basic_cleanup: true, is_legacy_duplicate: true },
    { product_id: "51668842305", catalog_id: "", parent_sku: "", product_name: "NBA 2K24 for Xbox Series S/X", category_label: "101082 - Gaming & Consoles/Video Games/Playstation", variation_id: "381581411941", variation_name: "", variation_sku: "", price_shopee_idr: 999999, stock_shopee: 99, cover_image_cf: "https://cf.shopee.co.id/file/id-11134201-81ztq-mu032e0ox3ii64", image_1_cf: "", weight_grams: 1, lwh: 1, republish: "Arsipkan", needs_basic_cleanup: true, is_legacy_duplicate: true },
    { product_id: "50972410646", catalog_id: "eneba-ai-hogwartslegacy-9821", parent_sku: "eneba-ai-hogwartslegacy-9821", product_name: "Hogwarts Legacy (Steam) - CD-Key", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "356789488193", variation_name: "", variation_sku: "eneba-ai-hogwartslegacy-9821", price_shopee_idr: 148900, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81zto-mw378olv3mkv0e", image_1_cf: "https://cf.shopee.co.id/file/br-11134275-820m4-mw378onemf43fd", weight_grams: 1, needs_basic_cleanup: false, is_legacy_duplicate: false },
    { product_id: "50972410645", catalog_id: "eneba-ai-overcooked2-4269", parent_sku: "eneba-ai-overcooked2-4269", product_name: "Overcooked! 2 (Steam) - CD-Key", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "336789478688", variation_name: "", variation_sku: "eneba-ai-overcooked2-4269", price_shopee_idr: 164900, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81ztj-mw378ok3uo05c8", image_1_cf: "https://cf.shopee.co.id/file/br-11134275-820m4-mw378onemf43fd", weight_grams: 1, needs_basic_cleanup: false, is_legacy_duplicate: false },
    { product_id: "49772587952", catalog_id: "g2g-elden-ring", parent_sku: "g2g-elden-ring", product_name: "Elden Ring (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "356801235747", variation_name: "", variation_sku: "g2g-elden-ring", price_shopee_idr: 472900, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81ztk-mw87m5uzthc5a1", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztq-mw87m5kzoe166a", weight_grams: 1, needs_basic_cleanup: false, is_legacy_duplicate: false },
    { product_id: "49772587951", catalog_id: "g2g-phasmophobia", parent_sku: "g2g-phasmophobia", product_name: "Phasmophobia (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "426801213279", variation_name: "", variation_sku: "g2g-phasmophobia", price_shopee_idr: 117900, stock_shopee: 1, cover_image_cf: "https://cf.shopee.co.id/file/br-11134275-820lw-mw87m5o3p6gz67", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztq-mw87m5kzoe166a", weight_grams: 1, needs_basic_cleanup: false, is_legacy_duplicate: false },
    { product_id: "49772587950", catalog_id: "g2g-content-warning", parent_sku: "g2g-content-warning", product_name: "Content Warning (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "426801213278", variation_name: "", variation_sku: "g2g-content-warning", price_shopee_idr: 24900, stock_shopee: 2, cover_image_cf: "https://cf.shopee.co.id/file/br-11134275-820lz-mw87m5wqws1ud9", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztq-mw87m5kzoe166a", weight_grams: 1, needs_basic_cleanup: false, is_legacy_duplicate: false },
    { product_id: "49368859166", catalog_id: "", parent_sku: "", product_name: "Assetto Corsa (Steam) - Redeem Code", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "386581777480", variation_name: "", variation_sku: "", price_shopee_idr: 130000, stock_shopee: 999, cover_image_cf: "https://cf.shopee.co.id/file/id-11134207-81ztf-mu040eftbo5f5f", image_1_cf: "", weight_grams: 1, lwh: 1, republish: "Arsipkan", needs_basic_cleanup: true, is_legacy_duplicate: true },
    { product_id: "48372589484", catalog_id: "g2g-split-fiction", parent_sku: "g2g-split-fiction", product_name: "Split Fiction (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "386801225784", variation_name: "", variation_sku: "g2g-split-fiction", price_shopee_idr: 376900, stock_shopee: 6, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81ztc-mw87m6x44wzn17", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztq-mw87m5kzoe166a", weight_grams: 1, needs_basic_cleanup: false, is_legacy_duplicate: false },
    { product_id: "48372589483", catalog_id: "g2g-mh-wilds", parent_sku: "g2g-mh-wilds", product_name: "Monster Hunter Wilds (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "386801222739", variation_name: "", variation_sku: "g2g-mh-wilds", price_shopee_idr: 430900, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81ztm-mw87m60ketcgfd", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztq-mw87m5kzoe166a", weight_grams: 1, needs_basic_cleanup: false, is_legacy_duplicate: false },
    { product_id: "48272589485", catalog_id: "g2g-sons-of-the-forest", parent_sku: "g2g-sons-of-the-forest", product_name: "Sons Of The Forest (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "336801241100", variation_name: "", variation_sku: "g2g-sons-of-the-forest", price_shopee_idr: 97900, stock_shopee: 9, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81ztl-mw87m5k3dbsw8c", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztq-mw87m5kzoe166a", weight_grams: 1, needs_basic_cleanup: false, is_legacy_duplicate: false },
    { product_id: "44722425093", catalog_id: "g2g-rdr2", parent_sku: "g2g-rdr2", product_name: "Red Dead Redemption 2 (Rockstar / Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "416789259062", variation_name: "", variation_sku: "g2g-rdr2", price_shopee_idr: 239000, stock_shopee: 2, cover_image_cf: "https://cf.shopee.co.id/file/br-11134275-820mc-mw33cpggxvya36", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "44722425092", catalog_id: "game-1790138468497", parent_sku: "game-1790138468497", product_name: "EA SPORTS FC 26 Standard Edition (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "431789266676", variation_name: "", variation_sku: "game-1790138468497", price_shopee_idr: 130000, stock_shopee: 2, cover_image_cf: "https://cf.shopee.co.id/file/br-11134275-820me-mw33couzd0qr9d", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "44722425086", catalog_id: "eneba-trend-huntingsimulator-11560", parent_sku: "eneba-trend-huntingsimulator-11560", product_name: "Hunting Simulator 2 (Steam) - CD-Key", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "416789258996", variation_name: "", variation_sku: "eneba-trend-huntingsimulator-11560", price_shopee_idr: 53900, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/br-11134275-820lz-mw33cp24ar5t19", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "44722425085", catalog_id: "eneba-gta-v-cdkey", parent_sku: "eneba-gta-v-cdkey", product_name: "Grand Theft Auto V: Premium Edition (Rockstar Games) - CD-Key", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "416789258993", variation_name: "", variation_sku: "eneba-gta-v-cdkey", price_shopee_idr: 270000, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/id-11134207-81zth-mw33ppk7mhah52", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "44722425080", catalog_id: "g2g-among-us", parent_sku: "g2g-among-us", product_name: "Among Us (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "411789259099", variation_name: "", variation_sku: "g2g-among-us", price_shopee_idr: 73000, stock_shopee: 3, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81ztf-mw33cp01qgpa04", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "44722425079", catalog_id: "g2g-palworld", parent_sku: "g2g-palworld", product_name: "Palworld (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "436789261696", variation_name: "", variation_sku: "g2g-palworld", price_shopee_idr: 159000, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81zte-mw33cpdw1ds3c3", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "44722425070", catalog_id: "eneba-dont-starve-cdkey", parent_sku: "eneba-dont-starve-cdkey", product_name: "Don't Starve Together (Steam) - CD-Key", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "436789261680", variation_name: "", variation_sku: "eneba-dont-starve-cdkey", price_shopee_idr: 129000, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81ztl-mw33cp9pff9gb3", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "44722413696", catalog_id: "game-1795887440975", parent_sku: "game-1795887440975", product_name: "It Takes Two (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "356789488192", variation_name: "", variation_sku: "game-1795887440975", price_shopee_idr: 155000, stock_shopee: 7, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81ztm-mw378ot2xa8f47", image_1_cf: "https://cf.shopee.co.id/file/br-11134275-820m4-mw378onemf43fd", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "44722413695", catalog_id: "game-1795886865555", parent_sku: "game-1795886865555", product_name: "Euro Truck Simulator 2 (Steam) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "396789468290", variation_name: "", variation_sku: "game-1795886865555", price_shopee_idr: 84000, stock_shopee: 19, cover_image_cf: "https://cf.shopee.co.id/file/br-11134275-820lk-mw378okpgtts78", image_1_cf: "https://cf.shopee.co.id/file/br-11134275-820m4-mw378onemf43fd", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "43337091615", catalog_id: "g2g-witcher3", parent_sku: "g2g-witcher3", product_name: "The Witcher 3: Wild Hunt Complete Edition (Steam / GOG) - Private", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "436789261695", variation_name: "", variation_sku: "g2g-witcher3", price_shopee_idr: 129000, stock_shopee: 25, cover_image_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33coun3yfl6c", image_1_cf: "https://cf.shopee.co.id/file/id-11134275-81ztn-mw33cpiztcld8d", weight_grams: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
    { product_id: "29595994986", catalog_id: "game-terraria-02", parent_sku: "", product_name: "Terraria (Steam) - Redeem Code", category_label: "101090 - Gaming & Consoles/Video Games/PC Game", variation_id: "308000853302", variation_name: "", variation_sku: "", price_shopee_idr: 80000, stock_shopee: 99, cover_image_cf: "https://cf.shopee.co.id/file/id-11134207-81ztm-mu040eftli4k96", image_1_cf: "", weight_grams: 1, lwh: 1, needs_basic_cleanup: true, is_legacy_duplicate: false },
  ];

  const products: Record<string, ShopeeLiveProductEntry> = {};
  for (const r of rows) {
    products[r.product_id] = {
      product_id: r.product_id,
      catalog_id: r.catalog_id,
      parent_sku: r.parent_sku,
      product_name: r.product_name,
      category_label: r.category_label,
      variation_id: r.variation_id,
      variation_name: r.variation_name,
      variation_sku: r.variation_sku,
      price_shopee_idr: r.price_shopee_idr,
      stock_shopee: r.stock_shopee,
      min_purchase: 1,
      cover_image_cf: r.cover_image_cf,
      image_1_cf: r.image_1_cf,
      weight_grams: r.weight_grams,
      length_cm: r.lwh ?? 0,
      width_cm: r.lwh ?? 0,
      height_cm: r.lwh ?? 0,
      shipping_active: true,
      shipping_fee: "8000.00",
      dts_days: 2,
      republish_action: r.republish || "",
      needs_basic_cleanup: r.needs_basic_cleanup,
      is_legacy_duplicate: r.is_legacy_duplicate,
      last_price_changed_at: null,
      last_synced_at: now,
    };
  }

  return {
    shop_id: "1935832174",
    tokens: { ...DEFAULT_SHOPEE_TEMPLATE_TOKENS },
    products,
  };
}

/**
 * Helper: Hitung stok aman Shopee dari stok supplier (konsisten across Sentry, Alerts & Mass Upload).
 */
export function computeRecommendedShopeeStock(game: any): {
  stock: number;
  isInstant: boolean;
} {
  const status = String(game?.status || "active").toLowerCase();
  const sellers = Array.isArray(game?.sellers) ? game.sellers : [];
  const selected =
    sellers.find((s: any) => s.seller_id === game.selected_seller_id) || sellers[0];
  const rawStock = Number(selected?.stock ?? 0);
  const isInstant = selected?.is_instant !== false;
  if (status === "paused" || status === "archived" || !Number.isFinite(rawStock) || rawStock <= 0) {
    return { stock: 0, isInstant };
  }
  return {
    stock: Math.max(1, Math.min(25, Math.floor(rawStock * 0.7))),
    isInstant,
  };
}

/**
 * Hitung diff antara data live Shopee dan kondisi katalog + supplier terbaru (termasuk Anti-Penalti 7 Hari).
 */
export function computeShopeeMassUpdateDiffs(params: {
  liveStore: ShopeeLiveStorePayload;
  catalogItems: any[];
  mediaOverrides?: Record<string, { cover_url?: string; image_1_url?: string }>;
}): ShopeeMassUpdateDiffRow[] {
  const catalogById = new Map<string, any>();
  for (const g of params.catalogItems) {
    if (g?.id) catalogById.set(String(g.id), g);
  }

  const nowMs = Date.now();
  const results: ShopeeMassUpdateDiffRow[] = [];

  for (const entry of Object.values(params.liveStore.products)) {
    const matchedCatalog = entry.catalog_id ? catalogById.get(entry.catalog_id) : undefined;
    const catStatus = matchedCatalog
      ? String(matchedCatalog.status || "active").toLowerCase()
      : entry.is_legacy_duplicate
      ? "legacy_duplicate"
      : "unlinked";

    const cleanCopy = matchedCatalog
      ? buildPureDigitalListingCopy({
          title: matchedCatalog.title,
          platform: matchedCatalog.platform || "Steam",
          category: matchedCatalog.category,
          warrantyDays: 30,
        })
      : {
          seoTitle: entry.product_name,
          description: "",
        };

    const { stock: targetStock, isInstant } = matchedCatalog
      ? computeRecommendedShopeeStock(matchedCatalog)
      : { stock: entry.is_legacy_duplicate ? 0 : entry.stock_shopee, isInstant: true };

    const targetPrice = matchedCatalog
      ? Math.max(1000, Math.round(Number(matchedCatalog.selling_price_shopee_idr) || entry.price_shopee_idr))
      : entry.price_shopee_idr;

    const targetDts = !isInstant && targetStock > 0 ? 3 : 2;
    const priceDiff = targetPrice - entry.price_shopee_idr;
    const stockDiff = targetStock - entry.stock_shopee;

    const needsSalesSync =
      Boolean(matchedCatalog) &&
      !entry.is_legacy_duplicate &&
      (Math.abs(priceDiff) >= 100 || stockDiff !== 0);

    const missingParentSku = Boolean(matchedCatalog && !entry.parent_sku.trim());
    const missingDisclaimer = Boolean(
      matchedCatalog &&
        !entry.is_legacy_duplicate &&
        !String(entry.last_description || "").includes("CATATAN PENTING PEMBELI")
    );
    const needsBasicCleanup = Boolean(
      entry.needs_basic_cleanup || missingParentSku || missingDisclaimer
    );
    const needsShippingSync =
      entry.weight_grams !== 1 ||
      entry.length_cm !== 0 ||
      entry.width_cm !== 0 ||
      entry.height_cm !== 0 ||
      !entry.shipping_active;
    const needsDtsSync = entry.dts_days !== targetDts;
    const needsRepublishArchive =
      entry.is_legacy_duplicate || catStatus === "archived" || catStatus === "paused";

    let daysSinceRaise: number | null = null;
    let raisedWithin7d = false;
    if (entry.last_price_changed_at) {
      const diffMs = nowMs - new Date(entry.last_price_changed_at).getTime();
      if (Number.isFinite(diffMs) && diffMs >= 0) {
        daysSinceRaise = Math.floor(diffMs / 86400000);
        raisedWithin7d = daysSinceRaise < 7;
      }
    }

    const mediaOverride = params.mediaOverrides?.[entry.catalog_id || entry.product_id];

    const reasons: string[] = [];
    if (stockDiff !== 0 && matchedCatalog && !entry.is_legacy_duplicate) {
      reasons.push(`Stok ${entry.stock_shopee} -> ${targetStock}`);
    }
    if (Math.abs(priceDiff) >= 100 && matchedCatalog && !entry.is_legacy_duplicate) {
      reasons.push(
        `Harga Rp ${entry.price_shopee_idr.toLocaleString("id-ID")} -> Rp ${targetPrice.toLocaleString("id-ID")}`
      );
    }
    if (missingParentSku) reasons.push("SKU Induk kosong");
    if (entry.needs_basic_cleanup && !entry.is_legacy_duplicate) reasons.push("Deskripsi lama (Pasal 14080)");
    if (missingDisclaimer) reasons.push("Tambah Disclaimer Pembeli");
    if (needsRepublishArchive) {
      reasons.push(
        entry.is_legacy_duplicate
          ? "Duplikat/dummy -> Arsipkan"
          : `Status ${catStatus} -> Arsipkan`
      );
    }
    if (needsShippingSync && !entry.is_legacy_duplicate) reasons.push("Dimensi/Ongkir non-standar");
    if (needsDtsSync) reasons.push(`DTS ${entry.dts_days}h -> ${targetDts}h`);

    results.push({
      product_id: entry.product_id,
      catalog_id: entry.catalog_id,
      parent_sku: entry.parent_sku || entry.catalog_id,
      variation_id: entry.variation_id,
      product_name: entry.product_name,
      recommended_title: cleanCopy.seoTitle,
      recommended_description: cleanCopy.description,
      category_label: entry.category_label,
      catalog_status: catStatus,
      shopee_price_idr: entry.price_shopee_idr,
      shopee_stock: entry.stock_shopee,
      shopee_dts: entry.dts_days,
      shopee_weight_g: entry.weight_grams,
      shopee_length_cm: entry.length_cm,
      shopee_width_cm: entry.width_cm,
      shopee_height_cm: entry.height_cm,
      shopee_shipping_active: entry.shipping_active,
      shopee_shipping_fee: entry.shipping_fee || "8000.00",
      shopee_republish_action: entry.republish_action || "",
      shopee_description: entry.last_description || "",
      shopee_cover_cf: entry.cover_image_cf,
      shopee_image_1_cf: entry.image_1_cf,
      cogs_net_idr: matchedCatalog?.metrics?.cogs_net_idr,
      break_even_price_idr: matchedCatalog?.metrics?.break_even_price_idr,
      target_price_idr: targetPrice,
      target_stock: targetStock,
      target_dts: targetDts,
      target_weight_g: 1,
      target_length_cm: 0,
      target_width_cm: 0,
      target_height_cm: 0,
      target_shipping_active: true,
      target_shipping_fee: entry.shipping_fee || "8000.00",
      target_republish_action: needsRepublishArchive ? "Arsipkan" : "Tampilkan",
      target_cover_url: mediaOverride?.cover_url || entry.cover_image_cf,
      target_image_1_url: mediaOverride?.image_1_url || entry.image_1_cf,
      is_instant_supplier: isInstant,
      price_diff_idr: priceDiff,
      stock_diff: stockDiff,
      needs_sales_sync: needsSalesSync,
      needs_basic_cleanup: needsBasicCleanup,
      needs_shipping_sync: needsShippingSync,
      needs_dts_sync: needsDtsSync,
      needs_republish_archive: needsRepublishArchive,
      is_legacy_duplicate: entry.is_legacy_duplicate,
      price_raised_within_7d: raisedWithin7d,
      days_since_price_raise: daysSinceRaise,
      delta_reasons: reasons,
    });
  }

  return results.sort((a, b) => {
    const aScore = (a.needs_sales_sync ? 4 : 0) + (a.needs_republish_archive ? 2 : 0) + (a.needs_basic_cleanup ? 1 : 0);
    const bScore = (b.needs_sales_sync ? 4 : 0) + (b.needs_republish_archive ? 2 : 0) + (b.needs_basic_cleanup ? 1 : 0);
    if (aScore !== bScore) return bScore - aScore;
    return a.product_name.localeCompare(b.product_name);
  });
}

function getTemplateMetaRows(
  type: ShopeeMassUpdateTemplateType,
  tokenMeta: ShopeeTemplateTokenMeta
): Array<Array<string | number>> {
  const tok: Array<string | number> = [
    tokenMeta.type,
    tokenMeta.hash,
    tokenMeta.flag || "0",
    tokenMeta.shop_id || "1935832174",
    tokenMeta.search_condition || '{"search_condition":{}}',
  ];

  switch (type) {
    case "basic_info":
      return [
        ["et_title_product_id", "et_title_parent_sku", "et_title_product_name", "et_title_product_description", "et_title_reason"],
        [...tok],
        ["Kode Produk", "SKU Induk", "Nama Produk", "Deskripsi Produk", "Alasan Gagal"],
        ["", "", "", "", ""],
        ["", "", "", "", ""],
        ["", "", "", "", ""],
      ];
    case "sales_info":
      return [
        [
          "et_title_product_id", "et_title_product_name", "et_title_variation_id", "et_title_variation_name",
          "et_title_parent_sku", "et_title_variation_sku", "et_title_variation_price", "ps_gtin_code",
          "et_title_variation_stock", "ps_minimum_purchase_quantity", "ps_maximum_purchase_quantity",
          "ps_maximum_purchase_quantity_start_date", "ps_maximum_purchase_quantity_time_period",
          "ps_maximum_purchase_quantity_end_date", "et_title_reason",
        ],
        [...tok, "", "", "", "", "", "", "", "", "", ""],
        [
          "Kode Produk", "Nama Produk", "Kode Variasi", "Nama Variasi", "SKU Induk", "SKU", "Harga", "GTIN",
          "Stok", "Min. Jumlah Pembelian", "Maks. Jumlah Pembelian", "Maks. Jumlah Pembelian - Tanggal Mulai",
          "Maks. Jumlah Pembelian - Jumlah Hari", "Maks. Jumlah Pembelian - Tanggal Berakhir", "Alasan Gagal",
        ],
        ["", "", "", "", "", "", "Wajib", "", "Wajib", "", "", "", "", "", ""],
        ["", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
        [
          "", "", "", "", "", "",
          "Mohon masukkan 99 sampai 150000000 untuk harga produk.",
          "", "",
          "Min. jumlah pembelian otomatis bernilai 1 jika dikosongkan.",
          "", "", "", "", "",
        ],
      ];
    case "shipping_info":
      return [
        [
          "et_title_product_id", "et_title_parent_sku", "et_title_product_name", "et_title_variation_id",
          "et_title_variation_name", "et_title_product_weight", "et_title_product_length", "et_title_product_width",
          "et_title_product_height", "et_title_product_channel_toggle.8003", "et_title_product_channel_fee.8003",
          "et_title_reason",
        ],
        [...tok, "", "", "", "", "", "", ""],
        ["", "", "", "", "", "", "", "", "", "Reguler (Cashless)", "", ""],
        [
          "Kode Produk", "SKU Induk", "Nama Produk", "Kode Variasi", "Nama Variasi", "Berat Produk/g",
          "Panjang", "Lebar", "Tinggi", "Pengaturan Pengiriman", "Pengaturan Jasa Kirim", "Alasan Gagal",
        ],
        [
          "", "", "", "", "",
          "Dapat digunakan untuk mengatur setiap variasi",
          "Dapat digunakan untuk mengatur setiap variasi",
          "Dapat digunakan untuk mengatur setiap variasi",
          "Dapat digunakan untuk mengatur setiap variasi",
          "", "", "",
        ],
        [
          "", "", "", "", "", "", "", "", "",
          "Batas berat: Min0.000g-Maks100000.000g", "", "",
        ],
      ];
    case "dts_info":
      return [
        [
          "et_title_product_id", "et_title_parent_sku", "et_title_product_name", "et_title_variation_id",
          "et_title_variation_name", "et_title_product_category", "et_title_non_pre_order_dts",
          "et_title_pre_order_dts_range", "et_title_product_dts", "et_title_reason",
        ],
        [...tok, "", "", "", "", ""],
        [
          "Kode Produk", "SKU Induk", "Nama Produk", "Kode Variasi", "Nama Variasi", "Kategori",
          "Non Pre-Order Dikirim Dalam", "Jangka Dikirim Dalam Pre-order", "Dikirim dalam", "Alasan Gagal",
        ],
        ["", "", "", "", "", "", "", "", "", ""],
        ["", "", "", "", "", "", "", "", 'Please refer to the allowed input value range in "Non Pre-order DTS" and "Pre-order DTS Range".', ""],
        ["", "", "", "", "", "", "", "", "", ""],
      ];
    case "republish":
      return [
        [
          "et_title_product_id", "et_title_product_name", "et_title_parent_sku",
          "et_title_product_sales", "et_title_variation_stock", "et_title_action", "et_title_reason",
        ],
        [...tok, "", ""],
        ["Kode Produk", "Nama Produk", "SKU Induk", "Penjualan", "Stok", "Aksi", "Alasan Gagal"],
        ["", "", "", "", "", "", ""],
        ["", "", "", "", "", "", ""],
        ["", "", "", "", "", "", ""],
      ];
    case "media_info":
      return [
        [
          "et_title_product_id", "et_title_parent_sku", "et_title_product_name", "et_title_product_category",
          "ps_item_cover_image", "ps_item_image.1", "ps_item_image.2", "ps_item_image.3", "ps_item_image.4",
          "ps_item_image.5", "ps_item_image.6", "ps_item_image.7", "ps_item_image.8",
          "ps_new_size_chart", "et_title_size_chart", "et_title_variation_1",
          "et_title_option_1_for_variation_1", "et_title_option_image_1_for_variation_1", "et_title_reason",
        ],
        [...tok, "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
        [
          "Kode Produk", "SKU Induk", "Nama Produk", "Kategori", "Foto Sampul",
          "Foto Produk 1", "Foto Produk 2", "Foto Produk 3", "Foto Produk 4",
          "Foto Produk 5", "Foto Produk 6", "Foto Produk 7", "Foto Produk 8",
          "Template Panduan Ukuran", "Foto Panduan Ukuran", "Nama Variasi 1",
          "Nama Variasi 1", "Foto Variasi 1", "Alasan Gagal",
        ],
        ["", "", "", "", "Wajib", "Opsional", "Opsional", "Opsional", "Opsional", "Opsional", "Opsional", "Opsional", "Opsional", "Wajib Bersyarat", "Wajib Bersyarat", "Tidak Dapat Diubah", "Tidak Dapat Diubah", "Opsional", ""],
        ["", "", "", "", "Mohon masukkan link foto.", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
        ["", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
      ];
  }
}

/**
 * Hasilkan file .xlsx resmi Shopee Mass Update untuk salah satu dari 6 template Seller Centre.
 */
export async function generateShopeeOfficialMassUpdateXlsx(params: {
  templateType: ShopeeMassUpdateTemplateType;
  rows: ShopeeMassUpdateDiffRow[];
  tokens?: Record<ShopeeMassUpdateTemplateType, ShopeeTemplateTokenMeta>;
  republishAction?: "Arsipkan" | "Tampilkan";
}): Promise<Buffer> {
  const { templateType, rows } = params;
  const tokenMeta =
    params.tokens?.[templateType] || DEFAULT_SHOPEE_TEMPLATE_TOKENS[templateType];

  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Template");

  const metaRows = getTemplateMetaRows(templateType, tokenMeta);
  for (const r of metaRows) {
    sheet.addRow(r);
  }

  for (const item of rows) {
    const sku = item.parent_sku || item.catalog_id || "";
    switch (templateType) {
      case "basic_info":
        sheet.addRow([
          item.product_id,
          sku,
          item.recommended_title || item.product_name,
          item.recommended_description || "",
          "",
        ]);
        break;
      case "sales_info":
        sheet.addRow([
          item.product_id,
          item.recommended_title || item.product_name,
          item.variation_id,
          "",
          sku,
          sku,
          Math.max(99, Math.round(item.target_price_idr)),
          "",
          Math.max(0, Math.round(item.target_stock)),
          1,
          "",
          "",
          "",
          "",
          "",
        ]);
        break;
      case "shipping_info":
        sheet.addRow([
          item.product_id,
          sku,
          item.recommended_title || item.product_name,
          item.variation_id,
          "",
          Math.max(1, Math.round(item.target_weight_g ?? 1)),
          Math.max(0, Math.round(item.target_length_cm ?? 0)),
          Math.max(0, Math.round(item.target_width_cm ?? 0)),
          Math.max(0, Math.round(item.target_height_cm ?? 0)),
          item.target_shipping_active === false ? "Tidak Aktif" : "Aktif",
          item.target_shipping_fee || "8000.00",
          "",
        ]);
        break;
      case "dts_info":
        sheet.addRow([
          item.product_id,
          sku,
          item.recommended_title || item.product_name,
          item.variation_id,
          "",
          item.category_label || "101090 - Gaming & Consoles/Video Games/PC Game",
          item.target_dts,
          "3 - 30",
          item.target_dts,
          "",
        ]);
        break;
      case "republish": {
        const repubAction =
          item.target_republish_action ||
          params.republishAction ||
          (item.needs_republish_archive ? "Arsipkan" : "Tampilkan");
        sheet.addRow([
          item.product_id,
          item.product_name,
          sku,
          0,
          Math.max(0, Math.round(item.target_stock ?? item.shopee_stock)),
          repubAction,
          "",
        ]);
        break;
      }
      case "media_info":
        sheet.addRow([
          item.product_id,
          sku,
          item.recommended_title || item.product_name,
          item.category_label || "101090 - Gaming & Consoles/Video Games/PC Game",
          item.target_cover_url || item.shopee_cover_cf || "",
          item.target_image_1_url || item.shopee_image_1_cf || "",
          "", "", "", "", "", "", "", "", "", "", "", "", "",
        ]);
        break;
    }
  }

  // Format sheet kolom agar rapi dibaca di Excel & Shopee
  sheet.getRow(1).font = { size: 9, color: { argb: "FF64748B" } };
  sheet.getRow(2).font = { size: 9, color: { argb: "FF64748B" } };
  const labelRowIdx = templateType === "shipping_info" ? 4 : 3;
  sheet.getRow(labelRowIdx).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(labelRowIdx).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0F172A" },
  };
  sheet.columns = Array.from({ length: metaRows[0].length }, (_, idx) => ({
    width: idx === 2 || idx === 3 ? 36 : 22,
  }));

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

function cellToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "object") {
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText.map((t) => t.text).join("");
    }
    if ("result" in val) return String(val.result ?? "");
    if ("text" in val) return String(val.text ?? "");
  }
  return String(val);
}

/**
 * Parser CSV RFC-4180 multi-line & auto-delimiter (koma atau titik-koma Excel ID) untuk file Mass Update Shopee.
 */
function parseRfc4180Csv(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] || "";
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter = semiCount > commaCount ? ";" : ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/**
 * Parser Reconciler: Baca file .xlsx atau .csv Mass Update Shopee (auto-deteksi 1 dari 6 template)
 * lalu kembalikan token template terbaru + patch data produk live untuk sinkronisasi ke database.
 */
export async function parseShopeeMassUpdateWorkbook(params: {
  buffer: Buffer;
  filename?: string;
  catalogItems: any[];
}): Promise<{
  templateType: ShopeeMassUpdateTemplateType;
  tokenMeta?: ShopeeTemplateTokenMeta;
  importedCount: number;
  entries: Array<Partial<ShopeeLiveProductEntry> & { product_id: string }>;
}> {
  const isZipXlsx = params.buffer.length >= 2 && params.buffer[0] === 0x50 && params.buffer[1] === 0x4b;
  const isCsv =
    !isZipXlsx &&
    (params.filename?.toLowerCase().endsWith(".csv") ||
      params.buffer.toString("utf8", 0, 256).includes("et_title_"));

  let row1: string[] = [];
  let row2: string[] = [];
  const dataRows: string[][] = [];

  if (isCsv) {
    const allRows = parseRfc4180Csv(params.buffer.toString("utf8"));
    row1 = (allRows[0] || []).map((v) => v.trim());
    row2 = (allRows[1] || []).map((v) => v.trim());
    for (let i = 2; i < allRows.length; i++) {
      dataRows.push((allRows[i] || []).map((v) => v.trim()));
    }
  } else {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(params.buffer as unknown as ArrayBuffer);
    const sheet = wb.worksheets[0];
    if (!sheet) {
      throw new Error("File Excel tidak memiliki worksheet yang valid.");
    }

    sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
      row1[col - 1] = cellToString(cell.value).trim();
    });
    sheet.getRow(2).eachCell({ includeEmpty: true }, (cell, col) => {
      row2[col - 1] = cellToString(cell.value).trim();
    });

    const rowCount = sheet.rowCount;
    for (let r = 3; r <= rowCount; r++) {
      const vals: string[] = [];
      sheet.getRow(r).eachCell({ includeEmpty: true }, (cell, col) => {
        vals[col - 1] = cellToString(cell.value).trim();
      });
      dataRows.push(vals);
    }
  }

  const colIndexByKey = new Map<string, number>();
  row1.forEach((k, idx) => {
    if (k) colIndexByKey.set(k, idx);
  });

  let templateType: ShopeeMassUpdateTemplateType | null = null;
  const r2Type = row2[0];
  if (
    r2Type === "basic_info" ||
    r2Type === "sales_info" ||
    r2Type === "shipping_info" ||
    r2Type === "dts_info" ||
    r2Type === "republish" ||
    r2Type === "media_info"
  ) {
    templateType = r2Type;
  } else if (colIndexByKey.has("et_title_product_description")) {
    templateType = "basic_info";
  } else if (colIndexByKey.has("et_title_variation_price")) {
    templateType = "sales_info";
  } else if (colIndexByKey.has("et_title_product_channel_toggle.8003")) {
    templateType = "shipping_info";
  } else if (colIndexByKey.has("et_title_product_dts")) {
    templateType = "dts_info";
  } else if (colIndexByKey.has("et_title_action")) {
    templateType = "republish";
  } else if (colIndexByKey.has("ps_item_cover_image")) {
    templateType = "media_info";
  }

  if (!templateType) {
    throw new Error(
      "Format template Shopee tidak dikenali. Pastikan menggunakan file asli hasil download Mass Update Shopee Seller Centre."
    );
  }

  const tokenMeta: ShopeeTemplateTokenMeta | undefined = row2[1]
    ? {
        type: templateType,
        hash: row2[1],
        flag: row2[2] || "0",
        shop_id: row2[3] || "1935832174",
        search_condition: row2[4] || '{"search_condition":{}}',
        updated_at: new Date().toISOString(),
      }
    : undefined;

  const catalogById = new Map<string, any>();
  const catalogByNormalizedTitle = new Map<string, any>();
  for (const g of params.catalogItems) {
    if (g?.id) catalogById.set(String(g.id), g);
    if (g?.title && g?.category) {
      const suffix = /redeem/i.test(g.category)
        ? "redeem"
        : /key|cdkey|license/i.test(g.category)
        ? "cdkey"
        : "private";
      catalogByNormalizedTitle.set(`${String(g.title).toLowerCase().trim()}::${suffix}`, g);
    }
  }

  const entries: Array<Partial<ShopeeLiveProductEntry> & { product_id: string }> = [];
  for (const vals of dataRows) {
    const getVal = (key: string) => {
      const idx = colIndexByKey.get(key);
      return idx !== undefined ? (vals[idx] ?? "").trim() : "";
    };

    const productId = getVal("et_title_product_id");
    if (!productId || !/^\d{6,}$/.test(productId)) continue;

    const parentSku = getVal("et_title_parent_sku");
    const productName = getVal("et_title_product_name");

    let resolvedCatalogId = parentSku && catalogById.has(parentSku) ? parentSku : "";
    if (!resolvedCatalogId && productName) {
      const lowName = productName.toLowerCase();
      const suffix = lowName.includes("redeem code")
        ? "redeem"
        : lowName.includes("cd-key")
        ? "cdkey"
        : "private";
      const baseName = productName.replace(/\([^)]*\)\s*-\s*(Private|CD-Key|Redeem Code).*$/i, "").trim().toLowerCase();
      const matched = catalogByNormalizedTitle.get(`${baseName}::${suffix}`);
      if (matched?.id) {
        resolvedCatalogId = String(matched.id);
      }
    }

    const partial: Partial<ShopeeLiveProductEntry> & { product_id: string } = {
      product_id: productId,
      last_synced_at: new Date().toISOString(),
    };
    if (parentSku) partial.parent_sku = parentSku;
    if (resolvedCatalogId) partial.catalog_id = resolvedCatalogId;
    if (productName) partial.product_name = productName;

    const categoryLabel = getVal("et_title_product_category");
    if (categoryLabel) partial.category_label = categoryLabel;

    const varId = getVal("et_title_variation_id");
    if (varId) partial.variation_id = varId;

    const varSku = getVal("et_title_variation_sku");
    if (varSku) partial.variation_sku = varSku;

    const priceRaw = getVal("et_title_variation_price");
    if (priceRaw && Number.isFinite(Number(priceRaw))) {
      partial.price_shopee_idr = Math.round(Number(priceRaw));
    }

    const stockRaw = getVal("et_title_variation_stock");
    if (stockRaw !== "" && Number.isFinite(Number(stockRaw))) {
      partial.stock_shopee = Math.round(Number(stockRaw));
    }

    const descRaw = getVal("et_title_product_description");
    if (descRaw) {
      partial.last_description = descRaw;
      const issues = auditShopeeTextSafety({
        seoTitle: productName || resolvedCatalogId || "Game Original",
        description: descRaw,
      });
      partial.needs_basic_cleanup =
        !parentSku ||
        !descRaw.includes("CATATAN PENTING PEMBELI") ||
        issues.some((i) => i.severity === "error" || /14080|amplop/i.test(i.message));
    }

    const coverCf = getVal("ps_item_cover_image");
    if (coverCf) partial.cover_image_cf = coverCf;
    const img1Cf = getVal("ps_item_image.1");
    if (img1Cf) partial.image_1_cf = img1Cf;

    const weightRaw = getVal("ps_weight") || getVal("et_title_product_weight");
    if (weightRaw && Number.isFinite(Number(weightRaw))) {
      partial.weight_grams = Math.round(Number(weightRaw));
    }
    const lenRaw = getVal("et_title_product_length");
    if (lenRaw !== "" && Number.isFinite(Number(lenRaw))) partial.length_cm = Math.round(Number(lenRaw));
    const widRaw = getVal("et_title_product_width");
    if (widRaw !== "" && Number.isFinite(Number(widRaw))) partial.width_cm = Math.round(Number(widRaw));
    const hgtRaw = getVal("et_title_product_height");
    if (hgtRaw !== "" && Number.isFinite(Number(hgtRaw))) partial.height_cm = Math.round(Number(hgtRaw));

    const toggleRaw = getVal("et_title_product_channel_toggle.8003");
    if (toggleRaw) partial.shipping_active = toggleRaw.toLowerCase() === "aktif";

    const dtsRaw = getVal("et_title_product_dts") || getVal("et_title_non_pre_order_dts");
    if (dtsRaw && Number.isFinite(Number(dtsRaw))) {
      partial.dts_days = Math.round(Number(dtsRaw));
    }

    const actionRaw = getVal("et_title_action");
    if (actionRaw) {
      partial.republish_action = actionRaw;
      if (actionRaw.toLowerCase() === "arsipkan" && !parentSku) {
        partial.is_legacy_duplicate = true;
      }
    }

    entries.push(partial);
  }

  return {
    templateType,
    tokenMeta,
    importedCount: entries.length,
    entries,
  };
}
