"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  Download,
  Edit3,
  FileSpreadsheet,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Truck,
  Upload,
  X,
} from "lucide-react";
import { renderAndHostBatchCover, renderAndHostBatchRulesSlide } from "@/lib/batchThumbnailRenderer";
import { auditShopeeTextSafety } from "@/lib/shopeeCompliance";
import type {
  ShopeeMassUpdateDiffRow,
  ShopeeMassUpdateTemplateType,
} from "@/lib/shopeeMassUpdateTemplates";

interface MassUpdateSummary {
  total_live_shopee: number;
  linked_catalog_count: number;
  delta_sales_count: number;
  needs_basic_cleanup_count: number;
  needs_shipping_sync_count: number;
  needs_dts_sync_count: number;
  needs_archive_count: number;
  legacy_duplicates_count: number;
  price_lock_7d_count: number;
}

interface MassUpdatePanelProps {
  publicOrigin: string;
  onToast: (msg: string, type?: "success" | "error") => void;
  onUploadedMapSynced?: () => void;
  standaloneMode?: boolean;
}

const TEMPLATE_CARDS: Array<{
  id: ShopeeMassUpdateTemplateType;
  label: string;
  shortLabel: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeKey: keyof MassUpdateSummary | null;
}> = [
  {
    id: "sales_info",
    label: "1. Informasi Penjualan",
    shortLabel: "Penjualan (Harga & Stok)",
    subtitle: "Edit Harga, Stok & Anti-Penalti 7 Hari",
    icon: Sparkles,
    badgeKey: "delta_sales_count",
  },
  {
    id: "basic_info",
    label: "2. Informasi Dasar",
    shortLabel: "Informasi Dasar (Nama & Deskripsi)",
    subtitle: "Edit Nama, Deskripsi Pasal 14080 & SKU Induk",
    icon: ShieldCheck,
    badgeKey: "needs_basic_cleanup_count",
  },
  {
    id: "republish",
    label: "3. Arsip / Tampilkan Ulang",
    shortLabel: "Arsip / Tampilkan Ulang",
    subtitle: "Atur Tampilkan / Arsipkan Massal",
    icon: Archive,
    badgeKey: "needs_archive_count",
  },
  {
    id: "shipping_info",
    label: "4. Informasi Pengiriman",
    shortLabel: "Pengiriman (Berat & Dimensi)",
    subtitle: "Berat (g), P/L/T (cm) & Status Aktif",
    icon: Truck,
    badgeKey: "needs_shipping_sync_count",
  },
  {
    id: "dts_info",
    label: "5. Dikirim Dalam (PO/Instan)",
    shortLabel: "Dikirim Dalam (DTS)",
    subtitle: "Edit Waktu Kirim 2–30 Hari",
    icon: Clock,
    badgeKey: "needs_dts_sync_count",
  },
  {
    id: "media_info",
    label: "6. Informasi Media",
    shortLabel: "Media (Cover & Slide 2)",
    subtitle: "Edit URL Cover Signature SMA + Foto 1",
    icon: ImageIcon,
    badgeKey: null,
  },
];

const DEFAULT_ROW_TEMPLATE_LABEL: Record<ShopeeMassUpdateTemplateType, string> = {
  sales_info: "Informasi Penjualan (sales_info)",
  basic_info: "Informasi Dasar (basic_info)",
  republish: "Tampilkan Ulang / Arsip (republish)",
  shipping_info: "Informasi Pengiriman (shipping_info)",
  dts_info: "Dikirim Dalam (dts_info)",
  media_info: "Informasi Media (media_info)",
};

export default function MassUpdatePanel({
  publicOrigin,
  onToast,
  onUploadedMapSynced,
  standaloneMode = false,
}: MassUpdatePanelProps) {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<ShopeeMassUpdateDiffRow[]>([]);
  const [summary, setSummary] = useState<MassUpdateSummary | null>(null);
  const [shopId, setShopId] = useState<string>("1935832174");

  const [activeTemplate, setActiveTemplate] =
    useState<ShopeeMassUpdateTemplateType>("sales_info");
  const [scope, setScope] = useState<"delta" | "all" | "selected">("delta");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [edits, setEdits] = useState<Record<string, Partial<ShopeeMassUpdateDiffRow>>>({});
  const [republishAction, setRepublishAction] = useState<"Arsipkan" | "Tampilkan">("Arsipkan");

  const [isDragging, setIsDragging] = useState(false);
  const [detectedBanner, setDetectedBanner] = useState<{
    template: ShopeeMassUpdateTemplateType;
    filenames: string[];
    rowCount: number;
  } | null>(null);

  const [descModalRowId, setDescModalRowId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isScanningSentry, setIsScanningSentry] = useState(false);
  const [isMarkingSynced, setIsMarkingSynced] = useState(false);
  const [isSyncingDb, setIsSyncingDb] = useState(false);
  const [isRenderingMedia, setIsRenderingMedia] = useState(false);
  const [mediaProgress, setMediaProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [mediaOverrides, setMediaOverrides] = useState<
    Record<string, { cover_url?: string; image_1_url?: string }>
  >({});
  const [videoMap, setVideoMap] = useState<
    Record<string, { filename: string; duration_s: number; size_mb: number; available: boolean }>
  >({});

  const loadMassUpdate = useCallback(async () => {
    setLoading(true);
    try {
      const [res, vidRes] = await Promise.all([
        fetch("/api/shopee/mass-update", { cache: "no-store" }),
        fetch("/api/shopee/videos", { cache: "no-store" }).catch(() => null),
      ]);
      const json = await res.json();
      if (json?.status === "success" && Array.isArray(json.data)) {
        setRows(json.data);
        setSummary(json.summary || null);
        if (json.shop_id) setShopId(String(json.shop_id));
      } else {
        onToast(json?.message || "Gagal memuat data Shopee Mass Update.", "error");
      }
      if (vidRes && vidRes.ok) {
        const vidJson = await vidRes.json().catch(() => null);
        if (vidJson?.status === "success" && Array.isArray(vidJson.videos)) {
          const nextMap: Record<
            string,
            { filename: string; duration_s: number; size_mb: number; available: boolean }
          > = {};
          for (const v of vidJson.videos) {
            if (v?.product_id) {
              nextMap[String(v.product_id)] = {
                filename: String(v.filename || ""),
                duration_s: Number(v.duration_s || 0),
                size_mb: Number(v.size_mb || 0),
                available: Boolean(v.available),
              };
            }
          }
          setVideoMap(nextMap);
        }
      }
    } catch {
      onToast("Gagal terhubung ke API Shopee Mass Update.", "error");
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadMassUpdate();
  }, [loadMassUpdate]);

  const effectiveRows = useMemo(() => {
    return rows.map((r) => {
      const patch = edits[r.product_id];
      const mediaOv = mediaOverrides[r.catalog_id || r.product_id];
      if (!patch && !mediaOv) return r;
      return {
        ...r,
        ...(patch || {}),
        target_cover_url:
          patch?.target_cover_url ?? mediaOv?.cover_url ?? r.target_cover_url,
        target_image_1_url:
          patch?.target_image_1_url ?? mediaOv?.image_1_url ?? r.target_image_1_url,
      };
    });
  }, [rows, edits, mediaOverrides]);

  const editedCount = useMemo(() => Object.keys(edits).length, [edits]);

  const setRowEdit = useCallback(
    (productId: string, patch: Partial<ShopeeMassUpdateDiffRow>) => {
      setEdits((prev) => ({
        ...prev,
        [productId]: {
          ...(prev[productId] || {}),
          ...patch,
        },
      }));
    },
    []
  );

  const resetRowEdit = useCallback((productId: string) => {
    setEdits((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  }, []);

  const templateNeedsUpdate = useCallback(
    (row: ShopeeMassUpdateDiffRow, tpl: ShopeeMassUpdateTemplateType) => {
      switch (tpl) {
        case "sales_info":
          return row.needs_sales_sync;
        case "basic_info":
          return row.needs_basic_cleanup && !row.is_legacy_duplicate;
        case "shipping_info":
          return row.needs_shipping_sync && !row.is_legacy_duplicate;
        case "dts_info":
          return row.needs_dts_sync && !row.is_legacy_duplicate;
        case "republish":
          return row.needs_republish_archive;
        case "media_info":
          return !row.is_legacy_duplicate;
      }
    },
    []
  );

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base =
      scope === "delta"
        ? effectiveRows.filter((r) => templateNeedsUpdate(r, activeTemplate))
        : scope === "selected"
        ? effectiveRows.filter((r) => Boolean(selectedIds[r.product_id]))
        : activeTemplate === "republish"
        ? effectiveRows
        : effectiveRows.filter((r) => !r.is_legacy_duplicate);

    if (!q) return base;
    return base.filter(
      (r) =>
        r.product_name.toLowerCase().includes(q) ||
        r.recommended_title.toLowerCase().includes(q) ||
        r.product_id.toLowerCase().includes(q) ||
        r.parent_sku.toLowerCase().includes(q) ||
        r.catalog_id.toLowerCase().includes(q)
    );
  }, [effectiveRows, scope, selectedIds, activeTemplate, templateNeedsUpdate, searchQuery]);

  const processUploadedFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      setIsImporting(true);
      try {
        const fd = new FormData();
        files.forEach((f) => fd.append("files", f));
        const res = await fetch("/api/shopee/mass-update", {
          method: "POST",
          body: fd,
        });
        const json = await res.json();
        if (!res.ok || json.status !== "success") {
          throw new Error(json.message || "Gagal mem-parse file Shopee (.xlsx / .csv).");
        }

        const detectedTpl = json.detected_template as ShopeeMassUpdateTemplateType | null;
        const detectedIds: string[] = Array.isArray(json.detected_product_ids)
          ? json.detected_product_ids
          : [];

        if (detectedTpl) {
          setActiveTemplate(detectedTpl);
        }

        if (detectedIds.length > 0) {
          const nextSel: Record<string, boolean> = {};
          for (const pid of detectedIds) {
            nextSel[pid] = true;
          }
          setSelectedIds(nextSel);
          setScope("selected");
        }

        const totalRowsParsed = (json.imported_files || []).reduce(
          (acc: number, f: any) => acc + (Number(f.rowsParsed) || 0),
          0
        );

        if (detectedTpl) {
          setDetectedBanner({
            template: detectedTpl,
            filenames: (json.imported_files || []).map((f: any) => String(f.filename)),
            rowCount: totalRowsParsed,
          });
        }

        const fileDesc = (json.imported_files || [])
          .map((f: any) => `${f.templateType} (${f.rowsParsed} produk)`)
          .join(", ");
        const newlyChecked = Array.isArray(json.newly_checked_catalog_ids)
          ? json.newly_checked_catalog_ids.length
          : 0;

        onToast(
          `Auto-deteksi berhasil: ${fileDesc}.${newlyChecked > 0 ? ` +${newlyChecked} produk otomatis dicentang Sudah Upload!` : ""}`
        );
        setEdits({});
        await loadMassUpdate();
        onUploadedMapSynced?.();
      } catch (err: any) {
        onToast(err?.message || "Gagal mem-parse file Mass Update Shopee.", "error");
      } finally {
        setIsImporting(false);
      }
    },
    [loadMassUpdate, onToast, onUploadedMapSynced]
  );

  const handleImportInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await processUploadedFiles(e.target.files);
      e.target.value = "";
    }
  };

  const handleDropZone = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      await processUploadedFiles(e.dataTransfer.files);
    }
  };

  const handleRunSentryScan = async () => {
    setIsScanningSentry(true);
    try {
      const res = await fetch("/api/cron/sentry", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || json.status !== "success") {
        throw new Error(json.message || "Gagal menjalankan audit stok & harga supplier.");
      }
      await loadMassUpdate();
      const deltaCount = json?.shopeeDelta?.salesCount ?? 0;
      onToast(
        deltaCount > 0
          ? `Sentry selesai: terdeteksi ${deltaCount} SKU Shopee perlu update stok/harga.`
          : "Sentry selesai: seluruh stok & harga supplier sudah sinkron dengan Shopee!"
      );
    } catch (err: any) {
      onToast(err?.message || "Audit supplier gagal dijalankan.", "error");
    } finally {
      setIsScanningSentry(false);
    }
  };

  const handleRenderFreshCovers = async () => {
    if (!publicOrigin.trim().startsWith("https://")) {
      onToast(
        "Isi Domain Publik HTTPS (contoh: https://aksharagaming.vercel.app) untuk host gambar Media Shopee.",
        "error"
      );
      return;
    }

    const targets = visibleRows.filter((r) => !r.is_legacy_duplicate);
    if (targets.length === 0) {
      onToast("Tidak ada produk target untuk dirender.", "error");
      return;
    }

    setIsRenderingMedia(true);
    setMediaProgress({ done: 0, total: targets.length });
    try {
      const slide2 = await renderAndHostBatchRulesSlide({
        publicOrigin: publicOrigin.trim(),
        warrantyDays: 30,
      });

      const nextOverrides: Record<string, { cover_url?: string; image_1_url?: string }> = {
        ...mediaOverrides,
      };
      let done = 0;
      for (const row of targets) {
        const cleanBase = row.product_name
          .replace(/\([^)]*\)\s*-\s*(Private|CD-Key|Redeem Code).*$/i, "")
          .trim();
        const cover = await renderAndHostBatchCover({
          id: row.catalog_id || row.product_id,
          title: cleanBase || row.product_name,
          seoTitle: row.recommended_title || row.product_name,
          platform: row.product_name.includes("PC / Microsoft")
            ? "PC / Microsoft"
            : row.product_name.includes("Rockstar")
            ? "Rockstar Games"
            : "Steam",
          category: row.product_name.includes("CD-Key")
            ? "Digital Key / CDKey"
            : row.product_name.includes("Redeem Code")
            ? "Redeem Code / CD-Key"
            : "Account - Private",
          priceIdr: row.target_price_idr,
          warrantyDays: 30,
          publicOrigin: publicOrigin.trim(),
        });

        nextOverrides[row.catalog_id || row.product_id] = {
          cover_url: cover.publicUrl,
          image_1_url: slide2.publicUrl,
        };
        setRowEdit(row.product_id, {
          target_cover_url: cover.publicUrl,
          target_image_1_url: slide2.publicUrl,
        });
        done++;
        setMediaProgress({ done, total: targets.length });
      }
      setMediaOverrides(nextOverrides);
      onToast(`Cover Signature SMA + Slide 2 siap untuk ${targets.length} produk live Shopee!`);
    } catch (err: any) {
      onToast(err?.message || "Gagal merender cover Signature SMA.", "error");
    } finally {
      setIsRenderingMedia(false);
    }
  };

  const handleSyncToWebsite = async () => {
    const targetIds = visibleRows.map((r) => r.product_id);
    if (targetIds.length === 0) {
      onToast("Tidak ada baris yang terlihat untuk disinkronkan ke website.", "error");
      return;
    }

    setIsSyncingDb(true);
    try {
      const res = await fetch("/api/shopee/mass-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync_to_website",
          templateType: activeTemplate,
          product_ids: targetIds,
          editedRows: visibleRows,
          mediaOverrides,
          republishAction,
        }),
      });
      const json = await res.json();
      if (!res.ok || json.status !== "success") {
        throw new Error(json.message || "Gagal menyinkronkan perubahan ke database website.");
      }
      setEdits({});
      onToast(
        `Sync 2 arah sukses! ${json.synced_shopee_count} produk Shopee & ${json.synced_catalog_count} item Katalog Website diperbarui.`
      );
      await loadMassUpdate();
      onUploadedMapSynced?.();
    } catch (err: any) {
      onToast(err?.message || "Sinkronisasi ke website gagal.", "error");
    } finally {
      setIsSyncingDb(false);
    }
  };

  const handleExportTemplate = async () => {
    const productIds = visibleRows.map((r) => r.product_id);
    if (productIds.length === 0) {
      onToast("Tidak ada baris untuk diekspor pada filter ini.", "error");
      return;
    }

    setIsExporting(true);
    try {
      const res = await fetch("/api/shopee/mass-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "export",
          templateType: activeTemplate,
          scope: "selected",
          product_ids: productIds,
          editedRows: visibleRows,
          mediaOverrides,
          republishAction,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Gagal mengekspor Excel Mass Update.");
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `shopee-mass-update-${activeTemplate}-${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      onToast(`File resmi ${activeTemplate}.xlsx (${productIds.length} produk, termasuk edit manual) siap diupload ke Shopee!`);
    } catch (err: any) {
      onToast(err?.message || "Export gagal.", "error");
    } finally {
      setIsExporting(false);
    }
  };

  const handleMarkSynced = async () => {
    const productIds = visibleRows.map((r) => r.product_id);
    if (productIds.length === 0) {
      onToast("Tidak ada produk pada tampilan saat ini untuk ditandai sinkron.", "error");
      return;
    }

    setIsMarkingSynced(true);
    try {
      const res = await fetch("/api/shopee/mass-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "mark_synced",
          templateType: activeTemplate,
          product_ids: productIds,
          editedRows: visibleRows,
          mediaOverrides,
          republishAction,
        }),
      });
      const json = await res.json();
      if (!res.ok || json.status !== "success") {
        throw new Error(json.message || "Gagal memperbarui snapshot database.");
      }
      onToast(
        `${json.updated_count} produk ditandai sudah sinkron dengan Shopee (${activeTemplate === "sales_info" ? "timer 7-hari proteksi penalti diperbarui" : "status bersih disimpan"}).`
      );
      await loadMassUpdate();
    } catch (err: any) {
      onToast(err?.message || "Gagal memperbarui status sinkron.", "error");
    } finally {
      setIsMarkingSynced(false);
    }
  };

  const applyStandardDigitalShippingToVisible = () => {
    for (const r of visibleRows) {
      setRowEdit(r.product_id, {
        target_weight_g: 1,
        target_length_cm: 0,
        target_width_cm: 0,
        target_height_cm: 0,
        target_shipping_active: true,
      });
    }
    onToast(`Standar digital (1g, 0x0x0 cm, Aktif) diterapkan ke ${visibleRows.length} produk di editor.`);
  };

  const allVisibleSelected =
    visibleRows.length > 0 && visibleRows.every((r) => Boolean(selectedIds[r.product_id]));

  const toggleAllVisible = () => {
    const next = { ...selectedIds };
    const nextVal = !allVisibleSelected;
    for (const r of visibleRows) {
      next[r.product_id] = nextVal;
    }
    setSelectedIds(next);
  };

  const activeDescRow = useMemo(
    () => (descModalRowId ? effectiveRows.find((r) => r.product_id === descModalRowId) || null : null),
    [descModalRowId, effectiveRows]
  );

  const activeDescIssues = useMemo(() => {
    if (!activeDescRow) return [];
    return auditShopeeTextSafety({
      seoTitle: activeDescRow.recommended_title,
      description: activeDescRow.recommended_description,
    });
  }, [activeDescRow]);

  return (
    <div className="space-y-4">
      {/* Auto-Detect Dropzone Card */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDropZone}
        className={`rounded-2xl border-2 border-dashed p-5 transition-all ${
          isDragging
            ? "border-orange-500 bg-orange-50/70 scale-[0.998]"
            : "border-slate-300 bg-white hover:border-slate-400"
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border ${
                isDragging
                  ? "bg-orange-600 text-white border-orange-600"
                  : "bg-slate-900 text-white border-slate-900"
              }`}
            >
              {isImporting ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-5 h-5" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  Dropzone Auto-Deteksi 6 File Mass Update Shopee
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                  .XLSX &amp; .CSV
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
                Drag &amp; drop atau pilih <strong>salah satu dari 6 file Mass Update Shopee</strong>{" "}
                (Informasi Dasar, Penjualan, Pengiriman, Republish, Dikirim Dalam, atau Media). Sistem
                otomatis mengenali jenis file, membuka editor tabel sesuai kolomnya, lalu siap{" "}
                <strong>Sync ke Website</strong> atau <strong>Download .xlsx balik ke Shopee</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-[0.98] text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-sm transition-all">
              {isImporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{isImporting ? "Memproses File..." : "Pilih File (.xlsx / .csv)"}</span>
              <input
                type="file"
                accept=".xlsx,.csv"
                multiple
                onChange={handleImportInput}
                className="hidden"
                disabled={isImporting}
              />
            </label>

            {!standaloneMode && (
              <Link
                href="/dashboard/mass-update"
                className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold flex items-center gap-1.5"
              >
                <span>Buka Full Workspace</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>
        </div>

        {detectedBanner && (
          <div className="mt-4 pt-3.5 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-emerald-900">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 font-bold border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Terdeteksi Otomatis: {DEFAULT_ROW_TEMPLATE_LABEL[detectedBanner.template]}
              </span>
              <span className="text-slate-600 font-medium">
                {detectedBanner.filenames.join(", ")} ({detectedBanner.rowCount} produk dimuat)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setScope("all")}
                className="text-slate-600 hover:text-slate-900 font-semibold underline cursor-pointer"
              >
                Tampilkan Semua Live
              </button>
              <button
                type="button"
                onClick={() => setDetectedBanner(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                title="Tutup banner"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Top Bar: Sync Telemetry + 6-Template Switcher + Actions */}
      <div className="app-card p-5 bg-white border border-slate-200 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-orange-600" />
              Editor &amp; Sinkronisasi 6-Template Shopee (Shop ID: {shopId})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Edit langsung harga, stok, judul SEO, deskripsi Pasal 14080, SKU Induk, dimensi 1g, DTS, maupun arsip secara fleksibel.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {editedCount > 0 && (
              <button
                type="button"
                onClick={() => setEdits({})}
                className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset {editedCount} Edit</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleRunSentryScan}
              disabled={isScanningSentry}
              className="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isScanningSentry ? "animate-spin" : ""}`} />
              <span>{isScanningSentry ? "Memeriksa Supplier..." : "Scan Supplier & Delta"}</span>
            </button>

            <button
              type="button"
              onClick={() => void loadMassUpdate()}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Telemetry Summary Strip */}
        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[10px] text-slate-500 uppercase font-semibold">Live Shopee</div>
              <div className="text-base font-bold text-slate-900 tabular-nums">{summary.total_live_shopee} Produk</div>
            </div>
            <div className="p-2.5 rounded-xl bg-orange-50 border border-orange-200">
              <div className="text-[10px] text-orange-700 uppercase font-semibold">Delta Harga/Stok</div>
              <div className="text-base font-bold text-orange-900 tabular-nums">{summary.delta_sales_count} SKU</div>
            </div>
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
              <div className="text-[10px] text-amber-800 uppercase font-semibold">Bersihkan Pasal 14080</div>
              <div className="text-base font-bold text-amber-950 tabular-nums">{summary.needs_basic_cleanup_count} SKU</div>
            </div>
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200">
              <div className="text-[10px] text-rose-700 uppercase font-semibold">Siap Diarsipkan</div>
              <div className="text-base font-bold text-rose-900 tabular-nums">{summary.needs_archive_count} Item</div>
            </div>
            <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200">
              <div className="text-[10px] text-sky-700 uppercase font-semibold">Dimensi Pengiriman</div>
              <div className="text-base font-bold text-sky-950 tabular-nums">{summary.needs_shipping_sync_count} Item</div>
            </div>
            <div className="p-2.5 rounded-xl bg-purple-50 border border-purple-200">
              <div className="text-[10px] text-purple-700 uppercase font-semibold">Lock Harga &lt; 7 Hari</div>
              <div className="text-base font-bold text-purple-950 tabular-nums">{summary.price_lock_7d_count} SKU</div>
            </div>
          </div>
        )}

        {/* 6 Template Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {TEMPLATE_CARDS.map((tpl) => {
            const Icon = tpl.icon;
            const active = activeTemplate === tpl.id;
            const countVal = tpl.badgeKey && summary ? summary[tpl.badgeKey] : summary?.linked_catalog_count ?? 0;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => setActiveTemplate(tpl.id)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-start justify-between gap-2 ${
                  active
                    ? "bg-slate-900 border-slate-900 text-white shadow-sm"
                    : "bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100"
                }`}
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? "text-emerald-400" : "text-slate-600"}`} />
                    <span className="truncate">{tpl.label}</span>
                  </div>
                  <p className={`text-[10.5px] leading-snug ${active ? "text-slate-300" : "text-slate-500"}`}>
                    {tpl.subtitle}
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold shrink-0 ${
                    active
                      ? "bg-white/15 text-white"
                      : countVal > 0 && tpl.badgeKey
                      ? "bg-orange-100 text-orange-800"
                      : "bg-slate-200 text-slate-700"
                  }`}
                >
                  {countVal}
                </span>
              </button>
            );
          })}
        </div>

        {/* Filter, Search & Primary Export/Sync Action Bar */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <div className="relative mr-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari judul / SKU / ID..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 w-44 sm:w-52"
              />
            </div>

            <button
              type="button"
              onClick={() => setScope("delta")}
              className={`px-3 py-1.5 rounded-lg font-semibold border cursor-pointer ${
                scope === "delta"
                  ? "bg-orange-600 text-white border-orange-600"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              Perlu Update ({rows.filter((r) => templateNeedsUpdate(r, activeTemplate)).length})
            </button>
            <button
              type="button"
              onClick={() => setScope("all")}
              className={`px-3 py-1.5 rounded-lg font-semibold border cursor-pointer ${
                scope === "all"
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              Semua Live ({activeTemplate === "republish" ? rows.length : rows.filter((r) => !r.is_legacy_duplicate).length})
            </button>
            <button
              type="button"
              onClick={() => setScope("selected")}
              className={`px-3 py-1.5 rounded-lg font-semibold border cursor-pointer ${
                scope === "selected"
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              File / Terpilih ({Object.values(selectedIds).filter(Boolean).length})
            </button>

            {activeTemplate === "republish" && (
              <select
                value={republishAction}
                onChange={(e) => setRepublishAction(e.target.value as "Arsipkan" | "Tampilkan")}
                className="ml-1 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800"
              >
                <option value="Arsipkan">Default: Arsipkan</option>
                <option value="Tampilkan">Default: Tampilkan</option>
              </select>
            )}

            {activeTemplate === "shipping_info" && visibleRows.length > 0 && (
              <button
                type="button"
                onClick={applyStandardDigitalShippingToVisible}
                className="ml-1 px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-semibold cursor-pointer"
              >
                Set Semua Digital (1g, 0cm, Aktif)
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTemplate === "media_info" && (
              <button
                type="button"
                onClick={handleRenderFreshCovers}
                disabled={isRenderingMedia || visibleRows.length === 0}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isRenderingMedia ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5" />
                )}
                <span>
                  {isRenderingMedia
                    ? `Render Cover ${mediaProgress.done}/${mediaProgress.total}...`
                    : `Render Cover SMA + Slide 2 (${visibleRows.length})`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSyncToWebsite}
              disabled={isSyncingDb || visibleRows.length === 0}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98] text-white font-bold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50 transition-all"
              title="Simpan hasil edit di tabel ke Database Website & Katalog Utama (2 arah)"
            >
              {isSyncingDb ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Database className="w-3.5 h-3.5" />
              )}
              <span>
                Sync ke Database Website ({visibleRows.length})
              </span>
            </button>

            <button
              type="button"
              onClick={handleMarkSynced}
              disabled={isMarkingSynced || visibleRows.length === 0}
              className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Tandai snapshot live Shopee sudah cocok tanpa ubah harga katalog"
            >
              {isMarkingSynced ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              )}
              <span>Tandai Sudah Upload</span>
            </button>

            <button
              type="button"
              onClick={handleExportTemplate}
              disabled={isExporting || visibleRows.length === 0}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white font-bold text-xs flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-50 transition-all"
            >
              {isExporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>
                Download .xlsx ({visibleRows.length})
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Flexible Editable Table */}
      <div className="app-card bg-white border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleAllVisible}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                </th>
                <th className="p-3 min-w-[220px]">Produk Shopee &amp; SKU Induk</th>
                <th className="p-3 min-w-[155px]">Kondisi Live Shopee</th>
                <th className="p-3 min-w-[270px]">Editor Nilai Target ({TEMPLATE_CARDS.find((t) => t.id === activeTemplate)?.shortLabel})</th>
                <th className="p-3 min-w-[185px]">Status Audit &amp; Guard</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-500">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-emerald-600" />
                    Memuat data sinkronisasi produk Shopee...
                  </td>
                </tr>
              ) : visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-500">
                    <ShieldCheck className="w-6 h-6 text-emerald-600 mx-auto mb-1.5" />
                    Semua produk sudah sinkron pada filter ini. Ubah filter ke &quot;Semua Live&quot; atau drop file Shopee untuk langsung mengedit semua produk.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const checked = Boolean(selectedIds[row.product_id]);
                  const isEdited = Boolean(edits[row.product_id]);
                  const priceBelowBep =
                    typeof row.break_even_price_idr === "number" &&
                    row.target_price_idr > 0 &&
                    row.target_price_idr < row.break_even_price_idr;

                  return (
                    <tr
                      key={row.product_id}
                      className={isEdited ? "bg-indigo-50/35 hover:bg-indigo-50/55" : "hover:bg-slate-50/70"}
                    >
                      <td className="p-3 align-top">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedIds((prev) => ({
                              ...prev,
                              [row.product_id]: !prev[row.product_id],
                            }))
                          }
                          className="rounded border-slate-300 text-emerald-600"
                        />
                      </td>

                      {/* Col 1: Product Identity */}
                      <td className="p-3 align-top space-y-1">
                        <div className="flex items-start gap-1.5">
                          <span className="font-bold text-slate-900 leading-snug">{row.product_name}</span>
                          {isEdited && (
                            <button
                              type="button"
                              onClick={() => resetRowEdit(row.product_id)}
                              className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold hover:bg-indigo-200 cursor-pointer"
                              title="Batalkan edit baris ini"
                            >
                              Diedit <X className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono text-slate-500">
                          <span>ID: {row.product_id}</span>
                          <span>•</span>
                          {row.parent_sku ? (
                            <span className="text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">
                              SKU: {row.parent_sku}
                            </span>
                          ) : (
                            <span className="text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-semibold">
                              SKU Induk Kosong
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Col 2: Live Snapshot */}
                      <td className="p-3 align-top space-y-1 font-mono tabular-nums">
                        <div className="font-semibold text-slate-800">
                          Rp {row.shopee_price_idr.toLocaleString("id-ID")}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Stok: <strong className="text-slate-800">{row.shopee_stock}</strong> • DTS {row.shopee_dts}h
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {row.shopee_weight_g}g • {row.shopee_length_cm}x{row.shopee_width_cm}x{row.shopee_height_cm}cm
                        </div>
                      </td>

                      {/* Col 3: Flexible Inline Target Editor */}
                      <td className="p-3 align-top">
                        {activeTemplate === "sales_info" && (
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2">
                              <label className="text-[10.5px] font-semibold text-slate-500 w-12 shrink-0">
                                Harga
                              </label>
                              <input
                                type="number"
                                min={99}
                                step={100}
                                value={row.target_price_idr}
                                onChange={(e) =>
                                  setRowEdit(row.product_id, {
                                    target_price_idr: Math.max(99, Number(e.target.value) || 0),
                                  })
                                }
                                className={`w-28 px-2 py-1 rounded-md border font-mono text-xs tabular-nums focus:outline-none focus:ring-2 ${
                                  priceBelowBep
                                    ? "border-rose-400 bg-rose-50 text-rose-900 focus:ring-rose-500/20"
                                    : "border-slate-300 bg-white text-slate-900 focus:ring-emerald-500/20"
                                }`}
                              />
                              <label className="text-[10.5px] font-semibold text-slate-500 ml-1">
                                Stok
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={9999}
                                value={row.target_stock}
                                onChange={(e) =>
                                  setRowEdit(row.product_id, {
                                    target_stock: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-16 px-2 py-1 rounded-md border border-slate-300 bg-white font-mono text-xs tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                              />
                            </div>
                            {typeof row.break_even_price_idr === "number" && (
                              <div className={`text-[10px] font-mono ${priceBelowBep ? "text-rose-700 font-bold" : "text-slate-500"}`}>
                                BEP Katalog: Rp {row.break_even_price_idr.toLocaleString("id-ID")}
                                {priceBelowBep && " (Rugi di bawah BEP!)"}
                              </div>
                            )}
                          </div>
                        )}

                        {activeTemplate === "basic_info" && (
                          <div className="space-y-1.5">
                            <input
                              type="text"
                              value={row.recommended_title}
                              onChange={(e) =>
                                setRowEdit(row.product_id, { recommended_title: e.target.value })
                              }
                              placeholder="Nama produk SEO Shopee..."
                              className="w-full px-2.5 py-1 rounded-md border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                            />
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={row.parent_sku}
                                onChange={(e) =>
                                  setRowEdit(row.product_id, { parent_sku: e.target.value })
                                }
                                placeholder="SKU Induk..."
                                className="flex-1 px-2 py-1 rounded-md border border-slate-300 bg-white font-mono text-[11px] text-slate-800 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setDescModalRowId(row.product_id)}
                                className="px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>Edit Deskripsi</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {activeTemplate === "republish" && (
                          <div className="flex items-center gap-2">
                            <select
                              value={row.target_republish_action}
                              onChange={(e) =>
                                setRowEdit(row.product_id, {
                                  target_republish_action: e.target.value as
                                    | "Arsipkan"
                                    | "Tampilkan"
                                    | "",
                                })
                              }
                              className={`px-2.5 py-1 rounded-md border text-xs font-bold ${
                                row.target_republish_action === "Arsipkan"
                                  ? "border-rose-300 bg-rose-50 text-rose-800"
                                  : "border-emerald-300 bg-emerald-50 text-emerald-800"
                              }`}
                            >
                              <option value="Tampilkan">Tampilkan</option>
                              <option value="Arsipkan">Arsipkan</option>
                              <option value="">Lewati (Kosong)</option>
                            </select>
                            <label className="text-[10.5px] font-semibold text-slate-500">Stok:</label>
                            <input
                              type="number"
                              min={0}
                              value={row.target_stock}
                              onChange={(e) =>
                                setRowEdit(row.product_id, {
                                  target_stock: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                })
                              }
                              className="w-16 px-2 py-1 rounded-md border border-slate-300 bg-white font-mono text-xs tabular-nums"
                            />
                          </div>
                        )}

                        {activeTemplate === "shipping_info" && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <div className="flex items-center gap-1">
                              <span className="text-slate-500">Berat(g):</span>
                              <input
                                type="number"
                                min={1}
                                value={row.target_weight_g}
                                onChange={(e) =>
                                  setRowEdit(row.product_id, {
                                    target_weight_g: Math.max(1, Math.round(Number(e.target.value) || 1)),
                                  })
                                }
                                className="w-14 px-1.5 py-1 rounded border border-slate-300 font-mono text-xs tabular-nums"
                              />
                            </div>
                            <div className="flex items-center gap-1">
                              <span className="text-slate-500">P/L/T:</span>
                              <input
                                type="number"
                                min={0}
                                value={row.target_length_cm}
                                onChange={(e) =>
                                  setRowEdit(row.product_id, {
                                    target_length_cm: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-10 px-1 py-1 rounded border border-slate-300 font-mono text-xs text-center"
                              />
                              <input
                                type="number"
                                min={0}
                                value={row.target_width_cm}
                                onChange={(e) =>
                                  setRowEdit(row.product_id, {
                                    target_width_cm: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-10 px-1 py-1 rounded border border-slate-300 font-mono text-xs text-center"
                              />
                              <input
                                type="number"
                                min={0}
                                value={row.target_height_cm}
                                onChange={(e) =>
                                  setRowEdit(row.product_id, {
                                    target_height_cm: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-10 px-1 py-1 rounded border border-slate-300 font-mono text-xs text-center"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setRowEdit(row.product_id, {
                                  target_shipping_active: !row.target_shipping_active,
                                })
                              }
                              className={`px-2 py-1 rounded border font-semibold cursor-pointer ${
                                row.target_shipping_active
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-slate-100 text-slate-600 border-slate-300"
                              }`}
                            >
                              {row.target_shipping_active ? "Aktif" : "Nonaktif"}
                            </button>
                          </div>
                        )}

                        {activeTemplate === "dts_info" && (
                          <div className="flex items-center gap-2">
                            <label className="text-[11px] font-semibold text-slate-600">
                              Dikirim Dalam (Hari):
                            </label>
                            <input
                              type="number"
                              min={2}
                              max={30}
                              value={row.target_dts}
                              onChange={(e) =>
                                setRowEdit(row.product_id, {
                                  target_dts: Math.max(2, Math.min(30, Math.round(Number(e.target.value) || 2))),
                                })
                              }
                              className="w-16 px-2 py-1 rounded-md border border-slate-300 font-mono text-xs tabular-nums"
                            />
                            <span className="text-[10.5px] text-slate-500">
                              {row.target_dts <= 2 ? "Reguler (Non-PO)" : "Pre-Order"}
                            </span>
                          </div>
                        )}

                        {activeTemplate === "media_info" && (
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2">
                              {row.target_cover_url?.startsWith("https://") && (
                                <img
                                  src={row.target_cover_url}
                                  alt={row.product_name}
                                  className="w-8 h-8 rounded object-cover border border-slate-200 shrink-0"
                                />
                              )}
                              <input
                                type="url"
                                value={row.target_cover_url}
                                onChange={(e) =>
                                  setRowEdit(row.product_id, { target_cover_url: e.target.value })
                                }
                                placeholder="URL Foto Sampul (https://...)"
                                className="w-full px-2 py-1 rounded border border-slate-300 font-mono text-[11px] text-slate-700"
                              />
                            </div>
                            <input
                              type="url"
                              value={row.target_image_1_url}
                              onChange={(e) =>
                                setRowEdit(row.product_id, { target_image_1_url: e.target.value })
                              }
                              placeholder="URL Foto Produk 1 / Slide Rules (https://...)"
                              className="w-full px-2 py-1 rounded border border-slate-300 font-mono text-[11px] text-slate-700"
                            />
                            {videoMap[row.product_id]?.available && (
                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                <a
                                  href={`/api/shopee/videos?file=${encodeURIComponent(videoMap[row.product_id].filename)}`}
                                  download={videoMap[row.product_id].filename}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-[10.5px] font-semibold"
                                >
                                  <Film className="w-3 h-3 text-emerald-400" />
                                  <span>
                                    Download Video .mp4 ({videoMap[row.product_id].duration_s}s •{" "}
                                    {videoMap[row.product_id].size_mb} MB)
                                  </span>
                                </a>
                                <a
                                  href={`/api/shopee/videos?file=${encodeURIComponent(videoMap[row.product_id].filename)}&preview=1`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[10.5px] font-semibold text-indigo-700 hover:underline"
                                >
                                  Preview
                                </a>
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Col 4: Audit & Protection Guards */}
                      <td className="p-3 align-top">
                        <div className="flex flex-wrap gap-1">
                          {row.delta_reasons.length === 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                              <CheckCircle2 className="w-3 h-3" />
                              Sinkron dengan Katalog
                            </span>
                          ) : (
                            row.delta_reasons.map((reason, idx) => (
                              <span
                                key={idx}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                  reason.includes("Arsipkan") || reason.includes("14080")
                                    ? "bg-rose-50 text-rose-700 border-rose-200"
                                    : "bg-amber-50 text-amber-800 border-amber-200"
                                }`}
                              >
                                <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                                {reason}
                              </span>
                            ))
                          )}
                          {row.price_raised_within_7d && (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-200 text-[10px] font-semibold"
                              title="Harga baru dinaikkan dalam 7 hari terakhir. Hindari promo diskon 7 hari ke depan agar bebas penalti Shopee."
                            >
                              <Lock className="w-2.5 h-2.5" />
                              Lock 7H ({row.days_since_price_raise ?? 0}h lalu)
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inline Description Modal for basic_info */}
      {activeDescRow && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full p-5 space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Edit Deskripsi — {activeDescRow.product_name}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  ID: {activeDescRow.product_id} • Otomatis diaudit terhadap kata sensitif / Pasal 14080 Shopee.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDescModalRowId(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <textarea
              rows={13}
              value={activeDescRow.recommended_description}
              onChange={(e) =>
                setRowEdit(activeDescRow.product_id, {
                  recommended_description: e.target.value,
                })
              }
              className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-slate-900/15 resize-y flex-1"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-1.5">
                {activeDescIssues.length === 0 ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Lolos Guard Shopee (0 Pelanggaran)
                  </span>
                ) : (
                  activeDescIssues.slice(0, 2).map((issue, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {issue.message}
                    </span>
                  ))
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const orig = rows.find((r) => r.product_id === activeDescRow.product_id);
                    if (orig) {
                      setRowEdit(activeDescRow.product_id, {
                        recommended_description: orig.recommended_description,
                      });
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Reset ke Standar Pure Digital
                </button>
                <button
                  type="button"
                  onClick={() => setDescModalRowId(null)}
                  className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  Simpan Edit Tabel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
