import { NextResponse } from "next/server";
import { callGemini } from "@/lib/gemini";
import { formatCleanShopeeTitle, stripEmojisAndUnsafeSymbols } from "@/lib/shopeeCompliance";

interface ThumbnailCopyRequest {
  game_title: string;
  platform?: string;
  category?: string;
  selling_price?: string | number;
}

function getPlatformBadge(game: string, platformStr?: string): string {
  const p = (platformStr || "").toLowerCase();
  const g = game.toLowerCase();

  if (p.includes("netflix") || g.includes("netflix")) return "netflix";
  if (p.includes("spotify") || g.includes("spotify")) return "spotify";
  if (p.includes("youtube") || g.includes("youtube")) return "youtube";
  if (p.includes("chatgpt") || p.includes("openai") || g.includes("chatgpt") || g.includes("openai")) return "chatgpt";
  if (p.includes("discord") || g.includes("discord") || g.includes("nitro")) return "discord";
  if (p.includes("disney") || g.includes("disney")) return "disney";
  if (p.includes("canva") || g.includes("canva")) return "canva";
  if (p.includes("capcut") || g.includes("capcut")) return "capcut";
  if (p.includes("prime") || g.includes("prime video") || g.includes("amazon prime")) return "prime";
  if (p.includes("valorant") || p.includes("riot") || g.includes("valorant") || g.includes("riot")) return "valorant";
  if (p.includes("roblox") || g.includes("roblox") || g.includes("robux")) return "roblox";
  if (p.includes("ubisoft") || g.includes("assassin") || g.includes("rainbow six") || g.includes("far cry")) return "ubisoft";
  if (p.includes("battle") || p.includes("blizzard") || g.includes("overwatch") || g.includes("diablo") || g.includes("warcraft")) return "battlenet";
  if (p.includes("rockstar") || g.includes("gta") || g.includes("red dead") || g.includes("rdr")) return "rockstar";
  if (p.includes("mojang") || g.includes("minecraft")) return "mojang";
  if (p.includes("ea") || p.includes("origin") || g.includes("fifa") || g.includes("fc 25") || g.includes("fc 26") || g.includes("battlefield") || g.includes("sims")) return "ea";
  if (p.includes("playstation") || p.includes("psn") || g.includes("ps5") || g.includes("ps4") || g.includes("god of war") || g.includes("gran turismo")) return "playstation";
  if (p.includes("xbox") || p.includes("microsoft") || g.includes("forza") || g.includes("halo")) return "xbox";
  if (p.includes("epic") || g.includes("fortnite")) return "epic";
  return "steam";
}

function resolveAccessTypeLabel(category?: string): string {
  const cat = (category || "").toLowerCase();
  if (/redeem/i.test(cat)) return "Redeem Code";
  if (/key|cdkey|license/i.test(cat)) return "CD-Key";
  return "Private";
}

function getFallbackCopy(game: string, userPlatform?: string, category?: string) {
  const g = game.toLowerCase();
  const platformBadge = getPlatformBadge(game, userPlatform);
  const accessType = resolveAccessTypeLabel(category);
  const resolvedPlatform =
    userPlatform ||
    (platformBadge === "mojang"
      ? "PC / Microsoft"
      : platformBadge === "rockstar"
      ? "Rockstar Games"
      : platformBadge === "ea"
      ? "EA App"
      : "Steam");
  const cleanTitle = formatCleanShopeeTitle({ title: game, platform: resolvedPlatform, category });

  if (g.includes("inzoi")) {
    return {
      recommended_layout: "classic_sma",
      frame_color: "#1897fe",
      clean_title: cleanTitle,
      platform_logo: "steam",
      access_type: accessType,
      ai_reasoning:
        "Signature SMA: Frame Biru Langit (#1897fe) harmonis dengan cover inZOI, judul bersih seragam Mass Upload, dan emblem Steam resmi.",
    };
  }

  if (g.includes("sons of the forest")) {
    return {
      recommended_layout: "classic_sma",
      frame_color: "#1c1917",
      clean_title: cleanTitle,
      platform_logo: "steam",
      access_type: accessType,
      ai_reasoning: "Signature SMA: Frame Gelap Hutan (#1c1917) khas Sons Of The Forest dengan emblem Steam otentik.",
    };
  }

  if (g.includes("the forest")) {
    return {
      recommended_layout: "classic_sma",
      frame_color: "#14532d",
      clean_title: cleanTitle,
      platform_logo: "steam",
      access_type: accessType,
      ai_reasoning: "Signature SMA: Frame Hijau Hutan Gelap (#14532d) khas The Forest dengan emblem Steam otentik.",
    };
  }

  if (g.includes("spider-man") || g.includes("spiderman")) {
    const isMiles = g.includes("miles");
    return {
      recommended_layout: "classic_sma",
      frame_color: isMiles ? "#383345" : "#3d1a1a",
      clean_title: cleanTitle,
      platform_logo: "steam",
      access_type: accessType,
      ai_reasoning: "Signature SMA: Frame Crimson/Slate khas Marvel Spider-Man agar artwork tampil gagah dan bersih.",
    };
  }

  if (g.includes("helldivers")) {
    return {
      recommended_layout: "classic_sma",
      frame_color: "#1f607e",
      clean_title: cleanTitle,
      platform_logo: "steam",
      access_type: accessType,
      ai_reasoning: "Signature SMA: Frame Teal Navy (#1f607e) matching atmosfer Super Earth Helldivers 2.",
    };
  }

  if (g.includes("gta")) {
    return {
      recommended_layout: "classic_sma",
      frame_color: "#18181b",
      clean_title: cleanTitle,
      platform_logo: "rockstar",
      access_type: accessType,
      ai_reasoning: "Signature SMA: Frame Dark Graphite (#18181b) dan emblem Rockstar Games otentik.",
    };
  }

  if (g.includes("wukong")) {
    return {
      recommended_layout: "classic_sma",
      frame_color: "#1e3a8a",
      clean_title: cleanTitle,
      platform_logo: "steam",
      access_type: accessType,
      ai_reasoning: "Signature SMA: Frame Deep Cobalt (#1e3a8a) khas Black Myth: Wukong.",
    };
  }

  if (g.includes("minecraft")) {
    return {
      recommended_layout: "classic_sma",
      frame_color: "#059669",
      clean_title: cleanTitle,
      platform_logo: "mojang",
      access_type: accessType,
      ai_reasoning: "Signature SMA: Frame Emerald (#059669) dengan emblem resmi Mojang Studios.",
    };
  }

  if (g.includes("fc") || g.includes("fifa")) {
    return {
      recommended_layout: "classic_sma",
      frame_color: "#1e3a8a",
      clean_title: cleanTitle,
      platform_logo: "ea",
      access_type: accessType,
      ai_reasoning: "Signature SMA: Frame Deep Blue (#1e3a8a) dan emblem resmi EA App.",
    };
  }

  if (g.includes("playstation") || g.includes("god of war") || g.includes("gran turismo")) {
    return {
      recommended_layout: "classic_sma",
      frame_color: "#003791",
      clean_title: cleanTitle,
      platform_logo: "playstation",
      access_type: accessType,
      ai_reasoning: "Signature SMA: Frame PlayStation Deep Blue (#003791) dan emblem resmi PlayStation.",
    };
  }

  return {
    recommended_layout: "classic_sma",
    frame_color: "#1e40af",
    clean_title: cleanTitle,
    platform_logo: platformBadge,
    access_type: accessType,
    ai_reasoning: `Signature SMA: AI memilih frame warna harmonis dan emblem ${platformBadge.toUpperCase()} untuk ${game}.`,
  };
}

export async function POST(req: Request) {
  try {
    const body: ThumbnailCopyRequest = await req.json();
    const game = (body.game_title || "inZOI").trim();
    const platform = body.platform || "Steam";
    const category = body.category || "Account - Private (Anti-Hackback)";
    const price = body.selling_price || "Rp 249.900";

    const standardCleanTitle = formatCleanShopeeTitle({ title: game, platform, category });
    const standardAccessType = resolveAccessTypeLabel(category);

    const prompt = `Anda adalah Autonomous E-Commerce Art Director untuk toko game ternama "Akshara Gaming Center".
Toko ini HANYA menggunakan 1 Signature Design Klasik Edisi SMA yang seragam 100% dengan Standar Shopee Mass Upload:
- Konsep: Minimalis, bersih, elegan, tanpa emoji, tanpa kata clickbait ("100% Original", "Langsung Main!", "Sharing", "Termurah").
- Anatomi Desain:
  1. Outer Solid Frame (1080x1080 px): Bingkai luar solid dengan warna HEX yang HARMONIS & MATCHING dengan cover game (misal inZOI = #1897fe, The Forest = #14532d, GTA V = #18181b, Spider-Man = #3d1a1a, Helldivers 2 = #1f607e, Minecraft = #059669).
  2. Top Clean Header Text: Wajib persis memakai "${standardCleanTitle}" (konsisten dengan Judul SEO Mass Upload).
  3. Inner Artwork: Poster resmi game tampil murni di tengah tanpa ditutup stiker promo atau simbol pagar/pipe.
  4. Dog-Ear Folded Corner & Platform Badge: Sudut kertas terlipat menampilkan emblem platform ("steam", "rockstar", "mojang", "xbox", "ea", "epic", "playstation", "netflix", "capcut").

Input:
- Game: "${game}"
- Platform: "${platform}"
- Estimasi Harga: "${price}"

Tugas Anda:
1. "clean_title": Wajib persis "${standardCleanTitle}".
2. "frame_color": Kode HEX warna bingkai luar yang PALING COCOK dengan tema cover game tersebut.
3. "platform_logo": pilih salah satu dari: "steam" | "rockstar" | "mojang" | "xbox" | "ea" | "epic" | "playstation" | "netflix" | "capcut".
4. "access_type": "${standardAccessType}".
5. "ai_reasoning": 1 kalimat santun bahasa Indonesia menjelaskan alasan pemilihan warna bingkai dan emblem (bebas kata "akun"/"sharing"/"100% original").

Format JSON:
{
  "clean_title": "${standardCleanTitle}",
  "frame_color": "#hexcode",
  "platform_logo": "steam | rockstar | mojang | xbox | ea | epic | playstation | netflix | capcut",
  "access_type": "${standardAccessType}",
  "ai_reasoning": "Penjelasan singkat alasan pemilihan warna dan emblem"
}`;

    let aiResultText = "";
    try {
      aiResultText = await callGemini(prompt, "Hasilkan output murni JSON valid tanpa pembungkus markdown.", {
        jsonMode: true,
      });
    } catch (e) {
      console.warn("Gemini call failed, using heuristic fallback:", e);
    }

    if (aiResultText) {
      try {
        const cleaned = aiResultText.replace(/```json/gi, "").replace(/```/g, "").trim();
        const parsed = JSON.parse(cleaned);
        if (parsed.frame_color || parsed.clean_title) {
          return NextResponse.json({
            status: "success",
            source: "gemini",
            data: {
              recommended_layout: "classic_sma",
              clean_title: standardCleanTitle,
              frame_color: parsed.frame_color || "#1e293b",
              platform_logo: parsed.platform_logo || getPlatformBadge(game, platform),
              access_type: standardAccessType,
              ai_reasoning: stripEmojisAndUnsafeSymbols(
                String(parsed.ai_reasoning || "AI menyesuaikan warna bingkai dan emblem resmi sesuai tema game.")
              ),
            },
          });
        }
      } catch (e) {
        console.warn("Failed to parse Gemini JSON, falling back to heuristic:", e);
      }
    }

    const fallback = getFallbackCopy(game, platform, category);
    return NextResponse.json({
      status: "success",
      source: "fallback",
      data: fallback,
    });
  } catch (error: any) {
    return NextResponse.json(
      { status: "error", message: error.message || "Failed to generate thumbnail design" },
      { status: 500 }
    );
  }
}
