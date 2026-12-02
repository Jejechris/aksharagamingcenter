"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Truck,
  Upload,
} from "lucide-react";
import { renderAndHostBatchCover, renderAndHostBatchRulesSlide } from "@/lib/batchThumbnailRenderer";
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
}

const TEMPLATE_CARDS: Array<{
  id: ShopeeMassUpdateTemplateType;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeKey: keyof MassUpdateSummary | null;
}> = [
  {
    id: "sales_info",
    label: "1. Informasi Penjualan",
    subtitle: "Delta Harga, Stok & Anti-Penalti 7 Hari",
    icon: Sparkles,
    badgeKey: "delta_sales_count",
  },
  {
    id: "basic_info",
    label: "2. Informasi Dasar",
    subtitle: "Nama, Deskripsi Pasal 14080 & SKU Induk",
    icon: ShieldCheck,
    badgeKey: "needs_basic_cleanup_count",
  },
  {
    id: "republish",
    label: "3. Arsip / Tampilkan Ulang",
    subtitle: "Arsipkan Duplikat & Supplier Kosong",
    icon: Archive,
    badgeKey: "needs_archive_count",
  },
  {
    id: "shipping_info",
    label: "4. Informasi Pengiriman",
    subtitle: "Standar Berat 1g & Dimensi 0 (Digital)",
    icon: Truck,
    badgeKey: "needs_shipping_sync_count",
  },
  {
    id: "dts_info",
    label: "5. Dikirim Dalam (PO/Instan)",
    subtitle: "Sync Waktu Kirim 2–3 Hari Otomatis",
    icon: Clock,
    badgeKey: "needs_dts_sync_count",
  },
  {
    id: "media_info",
    label: "6. Informasi Media",
    subtitle: "Sync Cover Signature SMA + Slide 2",
    icon: ImageIcon,
    badgeKey: null,
  },
];

export default function MassUpdatePanel({
  publicOrigin,
  onToast,
  onUploadedMapSynced,
}: MassUpdatePanelProps) {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<ShopeeMassUpdateDiffRow[]>([]);
  const [summary, setSummary] = useState<MassUpdateSummary | null>(null);
  const [shopId, setShopId] = useState<string>("1935832174");

  const [activeTemplate, setActiveTemplate] =
    useState<ShopeeMassUpdateTemplateType>("sales_info");
  const [scope, setScope] = useState<"delta" | "all" | "selected">("delta");
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [republishAction, setRepublishAction] = useState<"Arsipkan" | "Tampilkan">("Arsipkan");

  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isScanningSentry, setIsScanningSentry] = useState(false);
  const [isMarkingSynced, setIsMarkingSynced] = useState(false);
  const [isRenderingMedia, setIsRenderingMedia] = useState(false);
  const [mediaProgress, setMediaProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [mediaOverrides, setMediaOverrides] = useState<
    Record<string, { cover_url?: string; image_1_url?: string }>
  >({});

  const loadMassUpdate = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/shopee/mass-update", { cache: "no-store" });
      const json = await res.json();
      if (json?.status === "success" && Array.isArray(json.data)) {
        setRows(json.data);
        setSummary(json.summary || null);
        if (json.shop_id) setShopId(String(json.shop_id));
      } else {
        onToast(json?.message || "Gagal memuat data Shopee Mass Update.", "error");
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
    if (scope === "delta") {
      return rows.filter((r) => templateNeedsUpdate(r, activeTemplate));
    }
    if (scope === "selected") {
      return rows.filter((r) => Boolean(selectedIds[r.product_id]));
    }
    if (activeTemplate === "republish") {
      return rows;
    }
    return rows.filter((r) => !r.is_legacy_duplicate);
  }, [rows, scope, selectedIds, activeTemplate, templateNeedsUpdate]);

  const handleImportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setIsImporting(true);
    try {
      const fd = new FormData();
      Array.from(fileList).forEach((f) => fd.append("files", f));
      const res = await fetch("/api/shopee/mass-update", {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok || json.status !== "success") {
        throw new Error(json.message || "Gagal mem-parse file .xlsx Shopee.");
      }

      const fileDesc = (json.imported_files || [])
        .map((f: any) => `${f.templateType} (${f.rowsParsed} produk)`)
        .join(", ");
      const newlyChecked = Array.isArray(json.newly_checked_catalog_ids)
        ? json.newly_checked_catalog_ids.length
        : 0;
      onToast(
        `Berhasil import ${fileDesc}.${newlyChecked > 0 ? ` +${newlyChecked} produk otomatis dicentang Sudah Upload!` : ""}`
      );
      await loadMassUpdate();
      onUploadedMapSynced?.();
    } catch (err: any) {
      onToast(err?.message || "Gagal mengimpor file XLSX Shopee.", "error");
    } finally {
      setIsImporting(false);
      e.target.value = "";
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
      onToast("Isi Domain Publik HTTPS (contoh: https://asksharagaming.vercel.app) untuk host gambar Media Shopee.", "error");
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
      onToast(`File resmi ${activeTemplate}.xlsx (${productIds.length} produk) berhasil didownload!`);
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

  return (
    <div className="space-y-4">
      {/* Top Bar: Sync Telemetry + Importer + Sentry Check */}
      <div className="app-card p-5 bg-white border border-slate-200 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-orange-600" />
              Shopee 6-Template Mass Update Engine (Shop ID: {shopId})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Sinkronisasi 2 arah antara etalase Shopee live, audit stok/harga 4–8 jam Sentry, dan pembersihan Pasal 14080 massal.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
              {isImporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{isImporting ? "Mengimpor..." : "Import XLSX Shopee (1–6 File)"}</span>
              <input
                type="file"
                accept=".xlsx"
                multiple
                onChange={handleImportFiles}
                className="hidden"
                disabled={isImporting}
              />
            </label>

            <button
              type="button"
              onClick={handleRunSentryScan}
              disabled={isScanningSentry}
              className="px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isScanningSentry ? "animate-spin" : ""}`} />
              <span>{isScanningSentry ? "Memeriksa Supplier..." : "Scan Supplier & Delta Sekarang"}</span>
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

        {/* Scope Filter & Export Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-semibold text-slate-600 mr-1">Filter Baris:</span>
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
              Terpilih ({Object.values(selectedIds).filter(Boolean).length})
            </button>

            {activeTemplate === "republish" && (
              <select
                value={republishAction}
                onChange={(e) => setRepublishAction(e.target.value as "Arsipkan" | "Tampilkan")}
                className="ml-2 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800"
              >
                <option value="Arsipkan">Aksi: Arsipkan</option>
                <option value="Tampilkan">Aksi: Tampilkan</option>
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTemplate === "media_info" && (
              <button
                type="button"
                onClick={handleRenderFreshCovers}
                disabled={isRenderingMedia || visibleRows.length === 0}
                className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
              onClick={handleMarkSynced}
              disabled={isMarkingSynced || visibleRows.length === 0}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Simpan harga/stok target sebagai kondisi live terbaru setelah kamu upload file Excel ke Shopee Seller Centre"
            >
              {isMarkingSynced ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              )}
              <span>Konfirmasi Sudah Upload ke Shopee</span>
            </button>

            <button
              type="button"
              onClick={handleExportTemplate}
              disabled={isExporting || visibleRows.length === 0}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-50"
            >
              {isExporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>
                Download {TEMPLATE_CARDS.find((t) => t.id === activeTemplate)?.label.replace(/^\d+\.\s*/, "")} ({visibleRows.length})
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Diff Table */}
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
                <th className="p-3 min-w-[230px]">Produk Shopee &amp; SKU Induk</th>
                <th className="p-3 min-w-[155px]">Live Di Shopee Saat Ini</th>
                <th className="p-3 min-w-[175px]">Target Update Website</th>
                <th className="p-3 min-w-[210px]">Status Audit &amp; Guard</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-500">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-emerald-600" />
                    Memuat sinkronisasi 32 produk Shopee...
                  </td>
                </tr>
              ) : visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-500">
                    <ShieldCheck className="w-6 h-6 text-emerald-600 mx-auto mb-1.5" />
                    Semua produk sudah 100% sinkron untuk template ini! Ubah filter ke &quot;Semua Live&quot; jika tetap ingin ekspor penuh.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const checked = Boolean(selectedIds[row.product_id]);
                  return (
                    <tr key={row.product_id} className="hover:bg-slate-50/70">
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
                      <td className="p-3 align-top space-y-1">
                        <div className="font-bold text-slate-900 leading-snug">{row.product_name}</div>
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
                      <td className="p-3 align-top space-y-1 font-mono tabular-nums">
                        <div className="font-semibold text-slate-800">
                          Rp {row.shopee_price_idr.toLocaleString("id-ID")}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Stok Shopee: <strong className="text-slate-800">{row.shopee_stock}</strong> • DTS {row.shopee_dts}h
                        </div>
                      </td>
                      <td className="p-3 align-top space-y-1 font-mono tabular-nums">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-emerald-700">
                            Rp {row.target_price_idr.toLocaleString("id-ID")}
                          </span>
                          {row.price_diff_idr !== 0 && !row.is_legacy_duplicate && (
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                row.price_diff_idr > 0
                                  ? "bg-amber-50 text-amber-800"
                                  : "bg-sky-50 text-sky-700"
                              }`}
                            >
                              {row.price_diff_idr > 0 ? "+" : ""}
                              {row.price_diff_idr.toLocaleString("id-ID")}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          Target Stok:{" "}
                          <strong className={row.target_stock === 0 ? "text-rose-600" : "text-emerald-700"}>
                            {row.target_stock}
                          </strong>{" "}
                          {row.stock_diff !== 0 && !row.is_legacy_duplicate && (
                            <span className="text-[10px] text-orange-700">
                              ({row.stock_diff > 0 ? `+${row.stock_diff}` : row.stock_diff})
                            </span>
                          )}{" "}
                          • {row.is_instant_supplier ? "Instan" : `PO ${row.target_dts}h`}
                        </div>
                      </td>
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
    </div>
  );
}
