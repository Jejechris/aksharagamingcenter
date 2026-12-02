"use client";

import React, { useState, useEffect, useCallback, useRef, Suspense, useMemo } from "react";
import { fetchSmartCatalog } from "@/lib/catalogClient";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import GameSelectorCombobox from "@/app/components/GameSelectorCombobox";
import { auditShopeeTextSafety, formatCleanShopeeTitle } from "@/lib/shopeeCompliance";
import { renderSignatureCoverToCanvas, ArtworkCandidate } from "@/lib/batchThumbnailRenderer";
import {
  FileText, Sparkles, Copy, Check, ArrowLeft, ArrowRight, RefreshCw,
  Download, ShoppingBag, ShieldCheck, CheckCircle2, Sliders,
  AlertTriangle, Smartphone, Tag, Zap, Store, Info, Palette, Image as ImageIcon
} from "lucide-react";

interface CatalogItem {
  id: string;
  title: string;
  platform: string;
  category: string;
  selling_price_shopee_idr: number;
}

interface CoverRecommendation {
  suggested_ratio: string;
  headline_badges: string[];
  theme_color: string;
  ai_image_prompt: string;
  design_tips: string[];
}

function DescriptionMakerContent() {
  const searchParams = useSearchParams();
  const initialGameParam = searchParams.get("game") || "";

  // Catalog items from DB
  const [catalogGames, setCatalogGames] = useState<CatalogItem[]>([]);
  const [selectedGameId, setSelectedGameId] = useState<string>("");

  // Input states
  const [gameTitle, setGameTitle] = useState("Minecraft: Java & Bedrock Edition");
  const [platform, setPlatform] = useState("PC / Microsoft");
  const [category, setCategory] = useState("Account - Private (Anti-Hackback)");
  const [price, setPrice] = useState<number>(190900);
  const [warrantyDays, setWarrantyDays] = useState<number>(30);
  const [style, setStyle] = useState<"ultimate" | "clean" | "flash_sale" | "security">("ultimate");
  const [coverTheme, setCoverTheme] = useState<"auto" | "violet" | "emerald" | "amber" | "cyan">("auto");
  const [artworkCandidates, setArtworkCandidates] = useState<ArtworkCandidate[]>([]);
  const [customArtworkUrl, setCustomArtworkUrl] = useState<string>("");
  const [isRenderingCover, setIsRenderingCover] = useState(false);

  // Options toggles (default includeFaq=false agar 100% identik dengan Batch Mass Upload Shopee)
  const [includeUnboxingSop, setIncludeUnboxingSop] = useState(true);
  const [includeFaq, setIncludeFaq] = useState(false);
  const [includeActivationSteps, setIncludeActivationSteps] = useState(true);
  const [customNotes, setCustomNotes] = useState("");

  // Output states
  const [seoTitle, setSeoTitle] = useState("");
  const [fullDescription, setFullDescription] = useState("");
  const [seoHashtags, setSeoHashtags] = useState("");
  const [quickSpecs, setQuickSpecs] = useState<string[]>([]);
  const [coverRec, setCoverRec] = useState<CoverRecommendation | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationSource, setGenerationSource] = useState<string>("");

  // UI tabs & copy feedbacks
  const [viewTab, setViewTab] = useState<"editor" | "shopee_preview" | "cover_canvas">("editor");
  const [copiedTitle, setCopiedTitle] = useState(false);
  const [copiedDesc, setCopiedDesc] = useState(false);
  const [copiedTags, setCopiedTags] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedBadges, setCopiedBadges] = useState(false);
  const [copiedAllInOne, setCopiedAllInOne] = useState(false);
  const [toastMsg, setToastMsg] = useState("");

  // Canvas ref for 1080x1080 generator
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(""), 3500);
  };

  // Fetch catalog games on mount
  useEffect(() => {
    async function fetchCatalog() {
      try {
        const mergedData = await fetchSmartCatalog();
        if (mergedData && mergedData.length > 0) {
          setCatalogGames(mergedData);

          // If URL param provided, auto-select
          if (initialGameParam) {
            const found = mergedData.find((g: any) =>
              g.title.toLowerCase().includes(initialGameParam.toLowerCase())
            );
            if (found) {
              setSelectedGameId(found.id);
              setGameTitle(found.title);
              setPlatform(found.platform);
              setCategory(found.category);
              setPrice(found.selling_price_shopee_idr);
              return;
            }
          }

          // Default to first game (Minecraft)
          const first = mergedData[0];
          if (first) {
            setSelectedGameId(first.id);
            setGameTitle(first.title);
            setPlatform(first.platform);
            setCategory(first.category);
            setPrice(first.selling_price_shopee_idr);
          }
        }
      } catch (err) {
        console.error("Failed to load catalog:", err);
      }
    }
    fetchCatalog();
  }, [initialGameParam]);

  // Generate Description & Cover Recommendations (sinkron 100% dengan Shopee Mass Upload)
  const runGenerate = useCallback(
    async (overrides?: {
      gameTitle?: string;
      platform?: string;
      category?: string;
      price?: number;
      useAiEnrich?: boolean;
    }) => {
      const targetTitle = overrides?.gameTitle ?? gameTitle;
      if (!targetTitle.trim()) return;
      setIsGenerating(true);

      try {
        const res = await fetch("/api/ai/description", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            gameTitle: targetTitle,
            platform: overrides?.platform ?? platform,
            category: overrides?.category ?? category,
            price: overrides?.price ?? price,
            warrantyDays,
            style,
            includeUnboxingSop,
            includeFaq,
            includeActivationSteps,
            customNotes,
            useAiEnrich: Boolean(overrides?.useAiEnrich),
          }),
        });

        const json = await res.json();
        if (json.status === "success" && json.data) {
          setSeoTitle(json.data.seo_title || "");
          setFullDescription(json.data.full_description || "");
          setSeoHashtags(json.data.seo_hashtags || "");
          setQuickSpecs(json.data.quick_specs || []);
          if (json.data.cover_recommendation) {
            setCoverRec(json.data.cover_recommendation);
          }
          setGenerationSource(json.source || "mass-upload-standard");
          showToast(
            overrides?.useAiEnrich
              ? "Standar Mass Upload + Sorotan Game AI berhasil disusun!"
              : "Listing 100% Standar Shopee Mass Upload siap digunakan!"
          );
        } else {
          showToast("Gagal menghasilkan deskripsi.");
        }
      } catch (e) {
        console.error("Generate error:", e);
        showToast("Terjadi kesalahan jaringan.");
      } finally {
        setIsGenerating(false);
      }
    },
    [
      gameTitle,
      platform,
      category,
      price,
      warrantyDays,
      style,
      includeUnboxingSop,
      includeFaq,
      includeActivationSteps,
      customNotes,
    ]
  );

  // Handle Preset Game Click -> State update triggers 180ms debounced Mass Upload sync cleanly
  const handleSelectPresetGame = (g: CatalogItem) => {
    setSelectedGameId(g.id);
    setGameTitle(g.title);
    setPlatform(g.platform);
    setCategory(g.category);
    setPrice(g.selling_price_shopee_idr);
    setCustomArtworkUrl("");
    setCoverTheme("auto");
  };

  // Auto-sync deterministic Mass Upload copy when parameters change
  useEffect(() => {
    if (!gameTitle.trim()) return;
    const timer = setTimeout(() => {
      void runGenerate({ useAiEnrich: false });
    }, 180);
    return () => clearTimeout(timer);
  }, [gameTitle, runGenerate]);

  // Live Shopee Compliance Audit (seragam dengan Batch Mass Upload Studio)
  const complianceFindings = useMemo(
    () =>
      auditShopeeTextSafety({
        seoTitle,
        description: fullDescription,
        baseTitle: gameTitle,
        platform,
        category,
      }),
    [seoTitle, fullDescription, gameTitle, platform, category]
  );

  // Render Signature SMA 1080x1080 Shopee Cover Canvas (seragam dengan Batch Mass Upload)
  const renderCoverCanvas = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const THEME_FRAME_HEX: Record<string, string | undefined> = {
      auto: undefined,
      emerald: "#059669",
      amber: "#b45309",
      violet: "#1e1b4b",
      cyan: "#0f172a",
    };

    setIsRenderingCover(true);
    try {
      const rendered = await renderSignatureCoverToCanvas(canvas, {
        title: gameTitle,
        seoTitle: seoTitle || formatCleanShopeeTitle({ title: gameTitle, platform, category }),
        platform,
        category,
        customArtworkUrl: customArtworkUrl || undefined,
        customFrameColor: THEME_FRAME_HEX[coverTheme],
      });
      setArtworkCandidates(rendered.artworkCandidates || []);
    } catch (err) {
      console.error("Cover render failed:", err);
    } finally {
      setIsRenderingCover(false);
    }
  }, [gameTitle, seoTitle, platform, category, coverTheme, customArtworkUrl]);

  // Re-render Signature SMA Cover when Cover Tab is active
  useEffect(() => {
    if (viewTab !== "cover_canvas") return;
    const timer = setTimeout(() => {
      void renderCoverCanvas();
    }, 180);
    return () => clearTimeout(timer);
  }, [viewTab, renderCoverCanvas]);

  // Download Canvas as PNG
  const handleDownloadCoverPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `shopee_cover_1080p_${gameTitle.toLowerCase().replace(/[^a-z0-9]/g, "_")}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    showToast("Cover Shopee 1080x1080 HD Standar SMA berhasil diunduh!");
  };

  // Copy helpers
  const copyToClipboard = (text: string, type: "title" | "desc" | "tags" | "prompt" | "badges" | "all") => {
    navigator.clipboard.writeText(text);
    if (type === "title") {
      setCopiedTitle(true);
      setTimeout(() => setCopiedTitle(false), 2000);
      showToast("Judul SEO Shopee berhasil disalin!");
    } else if (type === "desc") {
      setCopiedDesc(true);
      setTimeout(() => setCopiedDesc(false), 2000);
      showToast("Deskripsi Shopee berhasil disalin!");
    } else if (type === "tags") {
      setCopiedTags(true);
      setTimeout(() => setCopiedTags(false), 2000);
      showToast("Hashtags SEO berhasil disalin!");
    } else if (type === "prompt") {
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2000);
      showToast("Prompt AI Cover berhasil disalin!");
    } else if (type === "badges") {
      setCopiedBadges(true);
      setTimeout(() => setCopiedBadges(false), 2000);
      showToast("Teks badge cover berhasil disalin!");
    } else if (type === "all") {
      setCopiedAllInOne(true);
      setTimeout(() => setCopiedAllInOne(false), 2500);
      showToast("SEMUA (Judul + Deskripsi + Standar Cover) Berhasil Disalin!");
    }
  };

  // Master All-in-One Copy
  const handleCopyAllInOne = () => {
    const badgesText =
      coverRec?.headline_badges.join(" • ") ||
      `LISENSI RESMI ORIGINAL • GARANSI TOKO ${warrantyDays} HARI • AKSES PENUH PRIBADI • AKTIVASI DIPANDU ADMIN`;
    const textAll = [
      "=== JUDUL SHOPEE (MAKS 120 KARAKTER) ===",
      seoTitle,
      "",
      "=== REKOMENDASI COVER SHOPEE (1080x1080 PX) ===",
      `Rasio: 1:1 (Signature SMA Clean Artwork)`,
      `Headline Badges: ${badgesText}`,
      `Prompt AI: ${coverRec?.ai_image_prompt || ""}`,
      "",
      "=== DESKRIPSI PRODUK LENGKAP ===",
      fullDescription,
      "",
      "=== HASHTAGS SEO ===",
      seoHashtags,
    ].join("\n");

    copyToClipboard(textAll, "all");
  };

  // Download as TXT
  const handleDownloadTxt = () => {
    const badgesText =
      coverRec?.headline_badges.join(" • ") ||
      `LISENSI RESMI ORIGINAL • GARANSI TOKO ${warrantyDays} HARI • AKSES PENUH PRIBADI • AKTIVASI DIPANDU ADMIN`;
    const fileData = [
      "=== JUDUL SHOPEE (MAX 120 KARAKTER) ===",
      seoTitle,
      "",
      "=== REKOMENDASI COVER 1080x1080 ===",
      `Rasio: 1:1 (Signature SMA)`,
      `Badges: ${badgesText}`,
      `AI Image Prompt: ${coverRec?.ai_image_prompt || ""}`,
      "",
      "=== DESKRIPSI LENGKAP ===",
      fullDescription,
      "",
      "=== HASHTAGS SEO ===",
      seoHashtags
    ].join("\n");

    const blob = new Blob([fileData], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `shopee_listing_${gameTitle.toLowerCase().replace(/[^a-z0-9]/g, "_")}.txt`;
    link.click();
    URL.revokeObjectURL(url);
    showToast("File listing lengkap berhasil didownload!");
  };

  const formatRp = (num: number) => {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(num || 0);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">

        {/* Breadcrumb & Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
            <Link href="/dashboard" className="hover:text-slate-900 transition-colors flex items-center gap-1">
              <ArrowLeft className="w-3.5 h-3.5" /> Command Deck
            </Link>
            <span className="text-slate-300">/</span>
            <span className="text-slate-900 font-semibold">Shopee Listing & Cover</span>
            <span className="text-slate-300">/</span>
            <span className="text-emerald-700 text-xs px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 flex items-center gap-1.5 font-semibold">
              <Sparkles className="w-3 h-3 text-emerald-600" />
              Listing Engine v3.0 Ready
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href={`/dashboard/formatter?game=${encodeURIComponent(gameTitle)}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-sm transition-colors"
              title="Buka AI Account Formatter untuk serah terima akun"
            >
              <Smartphone className="w-3.5 h-3.5 text-indigo-600" /> Formatter Pesanan
            </Link>
            <Link
              href="/dashboard/catalog"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-sm transition-colors"
            >
              <Store className="w-3.5 h-3.5 text-amber-600" /> Katalog
            </Link>
            <Link
              href="/dashboard/quant"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-sm transition-colors"
            >
              <Sliders className="w-3.5 h-3.5 text-emerald-600" /> The Quant
            </Link>
          </div>
        </div>

        {/* Compact Banner to Shopee 1-Flow Launchpad */}
        <Link
          href="/dashboard/shopee-launchpad"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-orange-50 border border-orange-200 text-orange-950 hover:bg-orange-100/80 transition-colors shadow-sm group"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-orange-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-orange-900">Butuh alur kilat siap listing di 1 layar berdampingan?</span>
                <span className="text-[10px] font-bold bg-orange-200/80 text-orange-800 px-2 py-0.5 rounded-full uppercase">
                  Rekomendasi
                </span>
              </div>
              <p className="text-[11px] text-orange-800/80 mt-0.5">
                Buka <strong>Shopee 1-Flow Launchpad</strong> untuk Cover HD 1080p, Judul SEO, Deskripsi Siap Copas, dan Kalkulasi Margin Bersih 1-Flow.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-bold text-orange-700 group-hover:text-orange-900 shrink-0">
            <span>Buka 1-Flow Launchpad</span>
            <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
          </div>
        </Link>

        {/* Page Header Card */}
        <div className="app-card p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0 shadow-sm">
              <FileText className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl md:text-2xl font-bold tracking-tight text-slate-900">
                Shopee Listing & Cover Generator
              </h1>
              <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
                Pusat komando listing etalase Shopee: Dapatkan <strong className="text-slate-900">Judul SEO (maks 120 char)</strong>, <strong className="text-slate-900">Deskripsi Lengkap Siap Copas</strong>, dan <strong className="text-emerald-700">Rekomendasi Cover HD 1080x1080</strong> dengan 1-klik tanpa ribet.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={() => void runGenerate({ useAiEnrich: false })}
              disabled={isGenerating || !gameTitle.trim()}
              className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50"
            >
              {isGenerating ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              <span>{isGenerating ? "Menyusun..." : "Standar Mass Upload"}</span>
            </button>
            <button
              onClick={() => void runGenerate({ useAiEnrich: true })}
              disabled={isGenerating || !gameTitle.trim()}
              className="px-3.5 py-2.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-medium text-xs transition-colors shadow-sm flex items-center gap-1.5 disabled:opacity-50"
              title="Tambahkan 1-2 kalimat sorotan fitur gameplay dari Gemini AI tanpa mengubah struktur Mass Upload"
            >
              <Sparkles className="w-3.5 h-3.5 text-purple-600" />
              <span>+ Sorotan Game AI</span>
            </button>
          </div>
        </div>

        {/* Smart Searchable Game Portfolio Selector */}
        <div className="animate-fade-up">
          {catalogGames.length === 0 ? (
            <div className="p-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-500 flex items-center justify-between w-full shadow-sm">
              <span>Portofolio masih kosong. Tambahkan game baru di <Link href="/dashboard/catalog" className="text-emerald-600 underline font-semibold">Katalog Radar</Link> atau ketik manual di bawah.</span>
              <Link href="/dashboard/catalog" className="px-3 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-medium hover:bg-emerald-100 whitespace-nowrap ml-4">
                + Tambah Game
              </Link>
            </div>
          ) : (
            <GameSelectorCombobox
              label="Pilih Cepat Game dari Portofolio Aktif"
              actionLink={{ label: "+ Kelola di Katalog →", href: "/dashboard/catalog" }}
              games={catalogGames}
              selectedGameId={selectedGameId}
              selectedGameTitle={gameTitle}
              onSelect={(g) => handleSelectPresetGame(g)}
            />
          )}
        </div>

        {/* Master 1-Click Copy Bar */}
        <div className="app-card p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-xs text-slate-900 font-bold">Aksi Cepat Salin (1-Click Paste):</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => copyToClipboard(seoTitle, "title")}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium border border-slate-200 flex items-center gap-1.5 transition-colors"
            >
              {copiedTitle ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
              <span>Salin Judul</span>
            </button>

            <button
              onClick={() => copyToClipboard(fullDescription, "desc")}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium border border-slate-200 flex items-center gap-1.5 transition-colors"
            >
              {copiedDesc ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
              <span>Salin Deskripsi</span>
            </button>

            <button
              onClick={() => copyToClipboard(coverRec?.ai_image_prompt || `High-converting Shopee product cover for ${gameTitle}`, "prompt")}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium border border-slate-200 flex items-center gap-1.5 transition-colors"
            >
              {copiedPrompt ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Palette className="w-3.5 h-3.5 text-purple-600" />}
              <span>Salin Prompt Cover</span>
            </button>

            <button
              onClick={handleCopyAllInOne}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm transition-colors"
              title="Salin Judul, Deskripsi Lengkap, dan Rekomendasi Cover sekaligus dalam 1 clipboard"
            >
              {copiedAllInOne ? <Check className="w-3.5 h-3.5" /> : <Zap className="w-3.5 h-3.5 text-amber-200" />}
              <span>{copiedAllInOne ? "Tersalin Semua!" : "SALIN SEMUA SEKALIGUS"}</span>
            </button>
          </div>
        </div>

        {/* Main Grid: Left Controls, Right Output */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

          {/* Left Column: Form Controls (5 cols) */}
          <div className="lg:col-span-5 space-y-5">

            {/* Product Metadata Card */}
            <div className="app-card p-5 space-y-4">
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                <Sliders className="w-4 h-4 text-emerald-600" />
                Parameter Produk Shopee
              </h2>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-slate-600 mb-1 font-medium">Nama Game / Lisensi</label>
                  <input
                    type="text"
                    value={gameTitle}
                    onChange={(e) => setGameTitle(e.target.value)}
                    placeholder="Contoh: Minecraft: Java & Bedrock Edition"
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-colors"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-600 mb-1 font-medium">Platform</label>
                    <select
                      value={platform}
                      onChange={(e) => setPlatform(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-colors cursor-pointer"
                    >
                      {[
                        "Steam",
                        "PC / Steam",
                        "PC / Microsoft",
                        "Rockstar / Steam",
                        "EA App / PC",
                        "PlayStation 5",
                        "Xbox Series X/S",
                        "Steam Trade",
                        "Epic Games",
                        ...(platform &&
                        ![
                          "Steam",
                          "PC / Steam",
                          "PC / Microsoft",
                          "Rockstar / Steam",
                          "EA App / PC",
                          "PlayStation 5",
                          "Xbox Series X/S",
                          "Steam Trade",
                          "Epic Games",
                        ].includes(platform)
                          ? [platform]
                          : []),
                      ].map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 mb-1 font-medium">Kategori Lisensi</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-colors cursor-pointer"
                    >
                      {[
                        { value: "Account - Private (Anti-Hackback)", label: "Lisensi Private Pribadi (- Private)" },
                        { value: "Redeem Code / CD-Key", label: "Redeem Code / Voucher (- Redeem Code)" },
                        { value: "Digital Key / CDKey", label: "CD-Key Original Resmi (- CD-Key)" },
                        { value: "Digital License", label: "Digital License Standar" },
                        { value: "Account (Full Access)", label: "Full Access Private" },
                        { value: "Steam Gift", label: "Steam Gift" },
                        ...(category &&
                        ![
                          "Account - Private (Anti-Hackback)",
                          "Redeem Code / CD-Key",
                          "Digital Key / CDKey",
                          "Digital License",
                          "Account (Full Access)",
                          "Steam Gift",
                        ].includes(category)
                          ? [{ value: category, label: category }]
                          : []),
                      ].map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-slate-600 mb-1 font-medium">Harga Jual (IDR)</label>
                    <input
                      type="number"
                      step="1000"
                      value={price}
                      onChange={(e) => setPrice(Number(e.target.value))}
                      className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-slate-900 font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-colors"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 mb-1 font-medium">Garansi (Hari)</label>
                    <select
                      value={warrantyDays}
                      onChange={(e) => setWarrantyDays(Number(e.target.value))}
                      className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-colors cursor-pointer"
                    >
                      <option value={7}>7 Hari</option>
                      <option value={14}>14 Hari</option>
                      <option value={30}>30 Hari</option>
                      <option value={90}>90 Hari</option>
                      <option value={365}>365 Hari</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 mb-1 font-medium">Frame Cover SMA</label>
                    <select
                      value={coverTheme}
                      onChange={(e: any) => setCoverTheme(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-colors cursor-pointer"
                    >
                      <option value="auto">Auto SMA (Ikut Game)</option>
                      <option value="emerald">Emerald Pro</option>
                      <option value="amber">Amber Gold</option>
                      <option value="violet">Violet Deep</option>
                      <option value="cyan">Obsidian Slate</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {/* Copywriting Style Selection */}
            <div className="app-card p-5 space-y-4">
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-purple-600" />
                Format &amp; Gaya (Standar Mass Upload)
              </h2>

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => setStyle("ultimate")}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    style === "ultimate"
                      ? "bg-purple-50 border-purple-300 text-purple-900 ring-1 ring-purple-400/30"
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
                >
                  <div className="font-bold">Standar Mass Upload</div>
                  <p className="text-[10px] text-slate-500 mt-1 leading-snug">Format resmi pure-digital seragam Shopee Mass Upload (bebas filter 14080).</p>
                </button>

                <button
                  type="button"
                  onClick={() => setStyle("security")}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    style === "security"
                      ? "bg-emerald-50 border-emerald-300 text-emerald-900 ring-1 ring-emerald-400/30"
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
                >
                  <div className="font-bold">Fokus Keamanan</div>
                  <p className="text-[10px] text-slate-500 mt-1 leading-snug">Menekankan proteksi pribadi, 2FA, dan syarat klaim garansi resmi.</p>
                </button>

                <button
                  type="button"
                  onClick={() => setStyle("flash_sale")}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    style === "flash_sale"
                      ? "bg-amber-50 border-amber-300 text-amber-900 ring-1 ring-amber-400/30"
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
                >
                  <div className="font-bold">Ringkas Persuasif</div>
                  <p className="text-[10px] text-slate-500 mt-1 leading-snug">Ringkas padat, menonjolkan keaslian lisensi dan garansi toko.</p>
                </button>

                <button
                  type="button"
                  onClick={() => setStyle("clean")}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    style === "clean"
                      ? "bg-indigo-50 border-indigo-300 text-indigo-900 ring-1 ring-indigo-400/30"
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                  }`}
                >
                  <div className="font-bold">Minimalis Cepat</div>
                  <p className="text-[10px] text-slate-500 mt-1 leading-snug">Singkat, padat, rapi, fokus pada detail spesifikasi dan aktivasi.</p>
                </button>
              </div>
            </div>

            {/* Shopee Sections Toggles */}
            <div className="app-card p-5 space-y-3.5 text-xs">
              <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Bagian Deskripsi yang Disertakan
              </h2>

              <div className="space-y-2.5">
                <label className="flex items-center gap-2.5 cursor-pointer text-slate-700 hover:text-slate-900 transition-colors">
                  <input
                    type="checkbox"
                    checked={includeUnboxingSop}
                    onChange={(e) => setIncludeUnboxingSop(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="font-medium">Sertakan SOP Video Rekaman Layar (Anti-Fraud No-Cut)</span>
                </label>

                <label className="flex items-center gap-2.5 cursor-pointer text-slate-700 hover:text-slate-900 transition-colors">
                  <input
                    type="checkbox"
                    checked={includeFaq}
                    onChange={(e) => setIncludeFaq(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="font-medium">Sertakan FAQ Pembeli (Ready stok, region, garansi)</span>
                </label>

                <label className="flex items-center gap-2.5 cursor-pointer text-slate-700 hover:text-slate-900 transition-colors">
                  <input
                    type="checkbox"
                    checked={includeActivationSteps}
                    onChange={(e) => setIncludeActivationSteps(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="font-medium">Sertakan Panduan Aktivasi Resmi</span>
                </label>
              </div>

              <div>
                <label className="block text-slate-600 mb-1 mt-3 font-medium">Catatan Khusus Tambahan (Opsional)</label>
                <input
                  type="text"
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  placeholder="Contoh: Server Hypixel unbanned, bonus 5 skins"
                  className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-colors"
                />
              </div>
            </div>

          </div>

          {/* Right Column: Output & Preview (7 cols) */}
          <div className="lg:col-span-7 space-y-5">

            {/* Shopee SEO Title Card */}
            <div className="app-card p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                  <Tag className="w-4 h-4 text-amber-600" />
                  Judul Produk Shopee (SEO Title)
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-[11px] tabular-nums font-semibold px-2 py-0.5 rounded ${
                    seoTitle.length <= 120 ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-rose-50 text-rose-700 border border-rose-200"
                  }`}>
                    {seoTitle.length} / 120 Karakter
                  </span>
                  <button
                    onClick={() => copyToClipboard(seoTitle, "title")}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium flex items-center gap-1 transition-colors"
                  >
                    {copiedTitle ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
                    <span>{copiedTitle ? "Disalin!" : "Salin Judul"}</span>
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={seoTitle}
                onChange={(e) => setSeoTitle(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3.5 py-2.5 text-xs md:text-sm font-semibold text-slate-900 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors"
              />
            </div>

            {/* View Mode Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200 text-xs">
                <button
                  onClick={() => setViewTab("editor")}
                  className={`px-3.5 py-1.5 rounded-lg transition-all flex items-center gap-1.5 font-medium ${
                    viewTab === "editor" ? "bg-white text-slate-900 font-bold shadow-sm" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 text-slate-600" />
                  <span>Editor Teks</span>
                </button>
                <button
                  onClick={() => setViewTab("cover_canvas")}
                  className={`px-3.5 py-1.5 rounded-lg transition-all flex items-center gap-1.5 font-medium ${
                    viewTab === "cover_canvas" ? "bg-white text-purple-700 font-bold shadow-sm" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5 text-purple-600" />
                  <span>Rekomendasi Cover 1080p</span>
                </button>
                <button
                  onClick={() => setViewTab("shopee_preview")}
                  className={`px-3.5 py-1.5 rounded-lg transition-all flex items-center gap-1.5 font-medium ${
                    viewTab === "shopee_preview" ? "bg-white text-orange-700 font-bold shadow-sm" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5 text-orange-600" />
                  <span>Simulasi Shopee HP</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => copyToClipboard(seoHashtags, "tags")}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium border border-slate-200 flex items-center gap-1.5 transition-colors shadow-sm"
                  title="Salin kumpulan hashtag SEO"
                >
                  {copiedTags ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Tag className="w-3.5 h-3.5 text-purple-600" />}
                  <span>Salin Tags</span>
                </button>

                <button
                  onClick={handleDownloadTxt}
                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium border border-slate-200 flex items-center gap-1.5 transition-colors shadow-sm"
                  title="Download sebagai file teks .txt"
                >
                  <Download className="w-3.5 h-3.5 text-sky-600" />
                  <span>.TXT</span>
                </button>

                <button
                  onClick={() => copyToClipboard(fullDescription, "desc")}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs flex items-center gap-1.5 shadow-sm transition-colors"
                >
                  {copiedDesc ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedDesc ? "Tersalin!" : "Salin Deskripsi"}</span>
                </button>
              </div>
            </div>

            {/* TAB 1: Text Editor */}
            {viewTab === "editor" && (
              <div className="app-card p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>Engine: <span className="text-slate-800 font-semibold">{generationSource === "mass-upload-ai-enriched" ? "Mass Upload + Sorotan AI" : "Standar Mass Upload (100% Sinkron)"}</span></span>
                    <span>•</span>
                    {complianceFindings.length === 0 ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        LOLOS AUDIT SHOPEE (0 Pelanggaran)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {complianceFindings.length} Catatan Compliance
                      </span>
                    )}
                  </div>
                  <span className={`px-2 py-0.5 rounded font-semibold tabular-nums ${
                    fullDescription.length <= 3000 ? "text-emerald-700 bg-emerald-50 border border-emerald-200" : "text-rose-700 bg-rose-50 border border-rose-200"
                  }`}>
                    {fullDescription.length} / 3000 Karakter
                  </span>
                </div>

                {complianceFindings.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
                    {complianceFindings.map((item, idx) => (
                      <div key={idx} className={`text-[11px] flex items-start gap-1.5 ${item.severity === "error" ? "text-rose-700 font-semibold" : "text-amber-800"}`}>
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{item.message}</span>
                      </div>
                    ))}
                  </div>
                )}

                <textarea
                  rows={20}
                  value={fullDescription}
                  onChange={(e) => setFullDescription(e.target.value)}
                  placeholder="Deskripsi produk akan muncul di sini..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs font-mono text-slate-900 leading-relaxed focus:outline-none focus:border-emerald-500 focus:bg-white transition-all resize-y"
                />
              </div>
            )}

            {/* TAB 2: Signature SMA 1080x1080 Cover Studio */}
            {viewTab === "cover_canvas" && (
              <div className="app-card p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <ImageIcon className="w-4 h-4 text-purple-600" />
                      Cover Signature SMA (1:1 • 1080x1080 px)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Seragam 100% dengan Batch Mass Upload: artwork resmi game, corner peel, emblem platform, dan bebas spam OCR Shopee.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => void renderCoverCanvas()}
                      disabled={isRenderingCover}
                      className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-xs flex items-center gap-1.5 transition-colors disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRenderingCover ? "animate-spin" : ""}`} />
                      <span>{isRenderingCover ? "Merender..." : "Refresh Artwork"}</span>
                    </button>
                    <button
                      onClick={handleDownloadCoverPng}
                      className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs flex items-center gap-2 shadow-sm transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Unduh Cover HD (PNG)</span>
                    </button>
                  </div>
                </div>

                {/* Canvas Render Element */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">

                  {/* Left: Canvas Live Preview Box */}
                  <div className="md:col-span-6 flex flex-col items-center">
                    <div className="w-full max-w-[360px] aspect-square rounded-2xl overflow-hidden border-2 border-slate-300 shadow-md bg-slate-950 relative group">
                      <canvas
                        ref={canvasRef}
                        className="w-full h-full object-contain block cursor-pointer"
                        onClick={handleDownloadCoverPng}
                        title="Klik untuk mengunduh gambar cover 1080x1080 PNG"
                      />
                      {isRenderingCover && (
                        <div className="absolute inset-0 bg-slate-950/75 flex flex-col items-center justify-center text-white text-xs font-medium gap-2">
                          <RefreshCw className="w-5 h-5 animate-spin text-emerald-400" />
                          <span>Memuat Artwork Resmi SMA...</span>
                        </div>
                      )}
                      {!isRenderingCover && (
                        <div className="absolute inset-0 bg-slate-900/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white text-xs font-medium gap-2 pointer-events-none">
                          <Download className="w-4 h-4" /> Klik untuk Unduh PNG
                        </div>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-500 mt-2">
                      Resolusi asli: 1080x1080 px (Signature SMA Clean Artwork)
                    </span>

                    {artworkCandidates.length > 1 && (
                      <div className="w-full max-w-[360px] mt-3 space-y-1.5">
                        <span className="text-[11px] font-semibold text-slate-700 block">
                          Pilih Alternatif Artwork Resmi ({artworkCandidates.length}):
                        </span>
                        <div className="grid grid-cols-4 gap-1.5">
                          {artworkCandidates.slice(0, 4).map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              onClick={() => setCustomArtworkUrl(cand.rawUrl)}
                              className={`aspect-square rounded-lg overflow-hidden border-2 transition-all ${
                                customArtworkUrl === cand.rawUrl
                                  ? "border-emerald-600 ring-2 ring-emerald-500/30"
                                  : "border-slate-200 hover:border-slate-400"
                              }`}
                              title={cand.label}
                            >
                              <img src={cand.proxyUrl} alt={cand.label} className="w-full h-full object-cover" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right: Badges, Guidelines & AI Image Prompt */}
                  <div className="md:col-span-6 space-y-4 text-xs">

                    {/* Headline Badges Box */}
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          Keunggulan Standar SMA (Safe OCR):
                        </span>
                        <button
                          onClick={() => copyToClipboard((coverRec?.headline_badges || []).join(" • "), "badges")}
                          className="text-[10px] text-purple-600 hover:text-purple-700 font-medium flex items-center gap-1"
                        >
                          {copiedBadges ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          <span>Salin Poin</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-1.5">
                        {(coverRec?.headline_badges || [
                          "LISENSI RESMI ORIGINAL",
                          `GARANSI TOKO ${warrantyDays} HARI`,
                          "AKSES PENUH PRIBADI",
                          "AKTIVASI DIPANDU ADMIN"
                        ]).map((b, i) => (
                          <div key={i} className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 flex items-center gap-2 text-xs">
                            <span className="w-1.5 h-1.5 rounded-full bg-purple-600" />
                            <span>{b}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* AI Prompt Box */}
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                          Prompt AI Generator (Standar SMA):
                        </span>
                        <button
                          onClick={() => copyToClipboard(coverRec?.ai_image_prompt || `Signature SMA clean Shopee product cover for ${gameTitle}`, "prompt")}
                          className="text-[10px] text-purple-600 hover:text-purple-700 font-medium flex items-center gap-1"
                        >
                          {copiedPrompt ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                          <span>Salin Prompt</span>
                        </button>
                      </div>
                      <div className="p-2.5 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-600 leading-relaxed break-words font-mono">
                        {coverRec?.ai_image_prompt || `Signature SMA clean Shopee product cover for "${gameTitle}" (${platform}), 1:1 square 1080x1080, solid curated frame color matching key art, clean crisp top-left title bar, centered official box art with corner peel platform emblem, zero clickbait text overlays.`}
                      </div>
                    </div>

                    {/* Shopee Algorithm Tips */}
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 space-y-1">
                      <span className="font-semibold text-slate-800 block mb-1">Standar Signature SMA Shopee:</span>
                      <div>• Rasio pas 1:1 (1080x1080) &amp; judul atas sinkron 1:1 dengan Judul SEO.</div>
                      <div>• Artwork resmi dominan (&gt;80% frame) + nol teks clickbait agar lolos OCR.</div>
                      <div>• Emblem platform di sudut lipatan kanan bawah &amp; stempel toko terverifikasi.</div>
                    </div>

                  </div>

                </div>
              </div>
            )}

            {/* TAB 3: Shopee Mobile Mockup Preview */}
            {viewTab === "shopee_preview" && (
              <div className="app-card p-6 space-y-4">
                <div className="max-w-md mx-auto bg-white rounded-3xl border-4 border-slate-800 shadow-xl overflow-hidden text-slate-900 font-sans">
                  
                  {/* Shopee Top App Bar Mockup */}
                  <div className="bg-[#ee4d2d] px-4 py-3 flex items-center justify-between text-white text-xs font-medium shadow-sm">
                    <div className="flex items-center gap-2">
                      <ArrowLeft className="w-4 h-4" />
                      <span className="font-bold tracking-tight">Shopee Mall</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <ShoppingBag className="w-4 h-4" />
                    </div>
                  </div>

                  {/* Mockup Product Header */}
                  <div className="p-4 bg-white border-b border-slate-200 space-y-2">
                    <div className="flex items-baseline gap-2">
                      <span className="text-xl font-bold text-[#ee4d2d] tabular-nums">{formatRp(price)}</span>
                      <span className="text-xs text-slate-400 line-through tabular-nums">{formatRp(Math.round(price * 1.35))}</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 bg-red-50 text-[#ee4d2d] border border-red-200 rounded">HEMAT 25%</span>
                    </div>

                    <h3 className="text-sm font-semibold text-slate-900 leading-snug line-clamp-2">
                      {seoTitle || gameTitle}
                    </h3>

                    <div className="flex items-center gap-3 text-[11px] text-slate-500 pt-1">
                      <span className="flex items-center gap-1 text-amber-500 font-medium">4.9</span>
                      <span>•</span>
                      <span>1.8RB Penilaian</span>
                      <span>•</span>
                      <span>2.4RB+ Terjual</span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1 text-[10px]">
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                        Lisensi Resmi Original
                      </span>
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-medium">
                        Kartu Panduan Aktivasi
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
                        Garansi Toko {warrantyDays} Hari
                      </span>
                    </div>
                  </div>

                  {/* Mockup Seller Shop Profile */}
                  <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-[#ee4d2d]/10 border border-[#ee4d2d]/30 flex items-center justify-center text-[#ee4d2d] font-bold text-xs">
                        AG
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 flex items-center gap-1">
                          Akshara Gaming Center
                          <span className="text-[9px] font-semibold px-1 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-200">Star+</span>
                        </div>
                        <div className="text-[10px] text-slate-500">Aktif beberapa menit lalu • Kota Surabaya</div>
                      </div>
                    </div>
                    <button className="px-2.5 py-1 rounded-md text-[11px] font-medium border border-[#ee4d2d] text-[#ee4d2d]">
                      Kunjungi
                    </button>
                  </div>

                  {/* Mockup Product Description Body */}
                  <div className="p-4 space-y-3 bg-white max-h-96 overflow-y-auto text-xs leading-relaxed text-slate-700 font-mono whitespace-pre-wrap">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-200 pb-1.5 font-sans">
                      Spesifikasi & Deskripsi Produk
                    </div>
                    <div>{fullDescription}</div>
                  </div>

                  {/* Mockup Bottom Checkout Bar */}
                  <div className="p-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
                    <div className="text-xs text-slate-600">
                      Garansi Shopee <span className="text-emerald-600 font-semibold">Aktif</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button className="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-800 text-xs font-medium">
                        Chat Penjual
                      </button>
                      <button className="px-4 py-1.5 rounded-lg bg-[#ee4d2d] text-white text-xs font-bold shadow-sm">
                        Beli Sekarang
                      </button>
                    </div>
                  </div>

                </div>
              </div>
            )}

            {/* Quick Tips Card */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1.5">
              <div className="text-slate-900 font-bold flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-blue-600" />
                Tips Lolos Regulasi Shopee (Standar Mass Upload Pure Digital):
              </div>
              <p className="text-[11px] leading-relaxed">
                Listing ini seragam 100% dengan standar Batch Mass Upload: alfanumerik polos tanpa emoji, bebas tautan eksternal, bebas kata clickbait (&quot;100% Original&quot;), dan bebas pemicu Pasal 14080 (&quot;akun/account/login/kartu akses/via chat shopee&quot;). Sertakan
                <span className="text-slate-900 font-semibold"> Kartu Panduan Aktivasi &amp; Sertifikat Garansi Resmi</span> pada komunikasi pesanan setelah checkout.
              </p>
            </div>

          </div>

        </div>

      </div>

      {/* Floating Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 p-4 rounded-xl bg-white border border-emerald-300 text-xs text-slate-900 flex items-center gap-3 shadow-xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-4">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-medium">{toastMsg}</span>
        </div>
      )}
    </div>
  );
}

export default function DescriptionMakerPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F8FAFC] text-slate-500 p-8 font-mono text-xs">Memuat Shopee Listing Generator...</div>}>
      <DescriptionMakerContent />
    </Suspense>
  );
}
