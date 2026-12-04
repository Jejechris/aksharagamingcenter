import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface VideoManifestEntry {
  product_id: string;
  catalog_id: string;
  product_name: string;
  clean_title: string;
  steam_appid?: number | null;
  filename: string;
  duration_s: number;
  size_mb: number;
  status: string;
}

const VIDEOS_DIR = path.resolve(process.cwd(), "..", "output", "shopee-videos");
const MANIFEST_PATH = path.join(VIDEOS_DIR, "manifest.json");

export async function GET(req: NextRequest) {
  try {
    const fileParam = req.nextUrl.searchParams.get("file");
    if (fileParam) {
      const safeName = path.basename(fileParam);
      if (!safeName.endsWith(".mp4") || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
        return NextResponse.json(
          { status: "error", message: "Nama file video tidak valid." },
          { status: 400 }
        );
      }
      const targetPath = path.join(VIDEOS_DIR, safeName);
      if (!fs.existsSync(targetPath)) {
        return NextResponse.json(
          { status: "error", message: "File video tidak ditemukan di server lokal." },
          { status: 404 }
        );
      }
      const fileBuffer = await fs.promises.readFile(targetPath);
      const previewMode = req.nextUrl.searchParams.get("preview") === "1";
      return new NextResponse(new Uint8Array(fileBuffer), {
        status: 200,
        headers: {
          "Content-Type": "video/mp4",
          "Content-Length": String(fileBuffer.length),
          "Content-Disposition": `${previewMode ? "inline" : "attachment"}; filename="${safeName}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    if (!fs.existsSync(MANIFEST_PATH)) {
      return NextResponse.json({
        status: "success",
        videos_dir: VIDEOS_DIR,
        videos: [],
      });
    }

    const raw = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8")) as VideoManifestEntry[];
    const videos = raw.map((item) => ({
      product_id: item.product_id,
      catalog_id: item.catalog_id,
      product_name: item.product_name,
      clean_title: item.clean_title,
      steam_appid: item.steam_appid || null,
      filename: item.filename,
      duration_s: item.duration_s,
      size_mb: item.size_mb,
      status: item.status,
      available: fs.existsSync(path.join(VIDEOS_DIR, item.filename)),
    }));

    return NextResponse.json(
      {
        status: "success",
        videos_dir: VIDEOS_DIR,
        videos,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { status: "error", message: err?.message || "Gagal membaca daftar video Shopee." },
      { status: 500 }
    );
  }
}
