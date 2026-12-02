"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  FileSpreadsheet,
  Globe,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  AlertTriangle,
} from "lucide-react";
import MassUpdatePanel from "@/app/dashboard/shopee-launchpad/components/MassUpdatePanel";

export default function ShopeeMassUpdatePage() {
  const [publicOrigin, setPublicOrigin] = useState("https://aksharagaming.vercel.app");
  const [toast, setToast] = useState<{ msg: string; type: "success" | "error" } | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("akshara_public_origin");
      if (saved && saved.startsWith("https://")) {
        setPublicOrigin(saved);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const handlePublicOriginChange = (val: string) => {
    setPublicOrigin(val);
    try {
      window.localStorage.setItem("akshara_public_origin", val);
    } catch {
      // Ignore storage access errors
    }
  };

  const showToast = useCallback((msg: string, type: "success" | "error" = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 5000);
  }, []);

  return (
    <div className="min-h-screen bg-slate-50/70 pb-16">
      {/* Header Bar */}
      <div className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-slate-900">
                  Shopee Mass Update &amp; Sync Studio
                </h1>
                <span className="px-2 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200 text-[10px] font-bold">
                  6 TEMPLATE RESMI
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Auto-deteksi file Excel/CSV Shopee, edit fleksibel inline semua kolom, lalu sinkronkan 2 arah dengan database website &amp; download balik ke Seller Centre.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
              <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="url"
                value={publicOrigin}
                onChange={(e) => handlePublicOriginChange(e.target.value)}
                placeholder="https://domain-public-anda.vercel.app"
                className="bg-transparent text-xs font-mono text-slate-700 focus:outline-none w-52 sm:w-64"
                title="Domain HTTPS publik untuk upload foto Media Info Shopee"
              />
            </div>

            <Link
              href="/dashboard/shopee-launchpad"
              className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold flex items-center gap-1.5"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-orange-600" />
              <span>Shopee Launchpad</span>
            </Link>

            <Link
              href="/dashboard"
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Catalog</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 space-y-5">
        {/* Automation & 4-8h Sentry Highlight Strip */}
        <div className="rounded-2xl bg-slate-900 text-white p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-slate-800">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-white/10 text-emerald-400 shrink-0 mt-0.5">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="space-y-1">
              <div className="text-xs sm:text-sm font-bold flex flex-wrap items-center gap-2">
                <span>Alur Kerja 2-Arah + Otomatisasi Stok/Harga 4–8 Jam Sentry</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
                1. Drop salah satu dari 6 template <code className="text-emerald-300">.xlsx</code> /{" "}
                <code className="text-emerald-300">.csv</code> Seller Centre di bawah (terdeteksi otomatis) →
                2. Edit bebas harga, stok, SKU, judul, deskripsi Pasal 14080, dimensi, atau status arsip →
                3. Klik <strong className="text-white">Sync ke Database Website</strong> agar katalog sinkron, lalu{" "}
                <strong className="text-white">Download .xlsx</strong> untuk diupload balik ke Shopee!
              </p>
            </div>
          </div>

          <Link
            href="/dashboard/alerts"
            className="shrink-0 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 self-start lg:self-center"
          >
            <RefreshCw className="w-3.5 h-3.5 text-emerald-400" />
            <span>Lihat Notifikasi Delta Sentry</span>
          </Link>
        </div>

        <MassUpdatePanel
          publicOrigin={publicOrigin}
          onToast={showToast}
          standaloneMode={true}
        />
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 max-w-md px-4 py-3 rounded-xl shadow-xl border text-xs font-semibold flex items-center gap-2.5 animate-in fade-in slide-in-from-bottom-3 ${
            toast.type === "error"
              ? "bg-rose-950 text-white border-rose-800"
              : "bg-slate-900 text-white border-slate-700"
          }`}
        >
          {toast.type === "error" ? (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}
    </div>
  );
}
