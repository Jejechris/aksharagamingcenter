import { NextRequest, NextResponse } from "next/server";
import {
  calculateItemMetrics,
  readAuthoritativeCatalog,
  readShopeeLiveProducts,
  readShopeeUploadedMap,
  saveShopeeLiveProducts,
  saveShopeeUploadedMap,
  writeAuthoritativeCatalog,
} from "@/lib/catalog";
import {
  buildSeededShopeeLiveStore,
  computeShopeeMassUpdateDiffs,
  generateShopeeOfficialMassUpdateXlsx,
  parseShopeeMassUpdateWorkbook,
  ShopeeLiveProductEntry,
  ShopeeMassUpdateDiffRow,
  ShopeeMassUpdateTemplateType,
} from "@/lib/shopeeMassUpdateTemplates";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function applyEditedRows(
  diffs: ShopeeMassUpdateDiffRow[],
  editedRows?: unknown
): ShopeeMassUpdateDiffRow[] {
  if (!Array.isArray(editedRows) || editedRows.length === 0) return diffs;
  const editMap = new Map<string, Record<string, any>>();
  for (const item of editedRows) {
    if (item && typeof item === "object" && (item as any).product_id) {
      editMap.set(String((item as any).product_id), item as Record<string, any>);
    }
  }
  return diffs.map((d) => {
    const patch = editMap.get(d.product_id);
    if (!patch) return d;
    return {
      ...d,
      parent_sku: typeof patch.parent_sku === "string" ? patch.parent_sku : d.parent_sku,
      recommended_title:
        typeof patch.recommended_title === "string" && patch.recommended_title.trim()
          ? patch.recommended_title
          : d.recommended_title,
      recommended_description:
        typeof patch.recommended_description === "string"
          ? patch.recommended_description
          : d.recommended_description,
      target_price_idr:
        patch.target_price_idr !== undefined && Number.isFinite(Number(patch.target_price_idr))
          ? Math.max(99, Math.round(Number(patch.target_price_idr)))
          : d.target_price_idr,
      target_stock:
        patch.target_stock !== undefined && Number.isFinite(Number(patch.target_stock))
          ? Math.max(0, Math.round(Number(patch.target_stock)))
          : d.target_stock,
      target_dts:
        patch.target_dts !== undefined && Number.isFinite(Number(patch.target_dts))
          ? Math.max(2, Math.min(30, Math.round(Number(patch.target_dts))))
          : d.target_dts,
      target_weight_g:
        patch.target_weight_g !== undefined && Number.isFinite(Number(patch.target_weight_g))
          ? Math.max(1, Math.round(Number(patch.target_weight_g)))
          : d.target_weight_g,
      target_length_cm:
        patch.target_length_cm !== undefined && Number.isFinite(Number(patch.target_length_cm))
          ? Math.max(0, Math.round(Number(patch.target_length_cm)))
          : d.target_length_cm,
      target_width_cm:
        patch.target_width_cm !== undefined && Number.isFinite(Number(patch.target_width_cm))
          ? Math.max(0, Math.round(Number(patch.target_width_cm)))
          : d.target_width_cm,
      target_height_cm:
        patch.target_height_cm !== undefined && Number.isFinite(Number(patch.target_height_cm))
          ? Math.max(0, Math.round(Number(patch.target_height_cm)))
          : d.target_height_cm,
      target_shipping_active:
        typeof patch.target_shipping_active === "boolean"
          ? patch.target_shipping_active
          : d.target_shipping_active,
      target_shipping_fee:
        typeof patch.target_shipping_fee === "string" && patch.target_shipping_fee.trim()
          ? patch.target_shipping_fee.trim()
          : d.target_shipping_fee,
      target_republish_action:
        patch.target_republish_action === "Arsipkan" ||
        patch.target_republish_action === "Tampilkan" ||
        patch.target_republish_action === ""
          ? patch.target_republish_action
          : d.target_republish_action,
      target_cover_url:
        typeof patch.target_cover_url === "string" ? patch.target_cover_url.trim() : d.target_cover_url,
      target_image_1_url:
        typeof patch.target_image_1_url === "string"
          ? patch.target_image_1_url.trim()
          : d.target_image_1_url,
    };
  });
}

function filterRowsByTemplateScope(
  diffs: ShopeeMassUpdateDiffRow[],
  templateType: ShopeeMassUpdateTemplateType,
  scope: string,
  selectedIds?: string[]
): ShopeeMassUpdateDiffRow[] {
  if (scope === "selected" && Array.isArray(selectedIds) && selectedIds.length > 0) {
    const idSet = new Set(selectedIds.map((s) => String(s).trim()));
    return diffs.filter((d) => idSet.has(d.product_id));
  }

  if (scope === "all") {
    if (templateType === "republish") {
      return diffs.filter((d) => d.needs_republish_archive);
    }
    return diffs.filter((d) => !d.is_legacy_duplicate);
  }

  // Default "delta" / "legacy_cleanup"
  switch (templateType) {
    case "sales_info":
      return diffs.filter((d) => d.needs_sales_sync);
    case "basic_info":
      return diffs.filter((d) => d.needs_basic_cleanup && !d.is_legacy_duplicate);
    case "shipping_info":
      return diffs.filter((d) => d.needs_shipping_sync && !d.is_legacy_duplicate);
    case "dts_info":
      return diffs.filter((d) => d.needs_dts_sync && !d.is_legacy_duplicate);
    case "republish":
      return diffs.filter((d) => d.needs_republish_archive);
    case "media_info":
      return diffs.filter((d) => !d.is_legacy_duplicate);
  }
}

export async function GET(req: NextRequest) {
  try {
    const [rawCatalog, liveStore] = await Promise.all([
      readAuthoritativeCatalog(),
      readShopeeLiveProducts(),
    ]);
    const enriched = rawCatalog.map(calculateItemMetrics);
    const diffs = computeShopeeMassUpdateDiffs({ liveStore, catalogItems: enriched });

    const quickDelta = req.nextUrl.searchParams.get("quick_delta") as ShopeeMassUpdateTemplateType | null;
    if (
      quickDelta &&
      ["basic_info", "sales_info", "shipping_info", "dts_info", "republish", "media_info"].includes(
        quickDelta
      )
    ) {
      const targetRows = filterRowsByTemplateScope(diffs, quickDelta, "delta");
      const finalRows =
        targetRows.length > 0
          ? targetRows
          : filterRowsByTemplateScope(diffs, quickDelta, "all");
      const buffer = await generateShopeeOfficialMassUpdateXlsx({
        templateType: quickDelta,
        rows: finalRows,
        tokens: liveStore.tokens,
      });
      const dateTag = new Date().toISOString().slice(0, 10);
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="shopee-mass-update-${quickDelta}-${dateTag}.xlsx"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const summary = {
      total_live_shopee: diffs.length,
      linked_catalog_count: diffs.filter((d) => d.catalog_status !== "legacy_duplicate" && d.catalog_status !== "unlinked").length,
      delta_sales_count: diffs.filter((d) => d.needs_sales_sync).length,
      needs_basic_cleanup_count: diffs.filter((d) => d.needs_basic_cleanup && !d.is_legacy_duplicate).length,
      needs_shipping_sync_count: diffs.filter((d) => d.needs_shipping_sync && !d.is_legacy_duplicate).length,
      needs_dts_sync_count: diffs.filter((d) => d.needs_dts_sync && !d.is_legacy_duplicate).length,
      needs_archive_count: diffs.filter((d) => d.needs_republish_archive).length,
      legacy_duplicates_count: diffs.filter((d) => d.is_legacy_duplicate).length,
      price_lock_7d_count: diffs.filter((d) => d.price_raised_within_7d).length,
    };

    return NextResponse.json(
      {
        status: "success",
        shop_id: liveStore.shop_id,
        tokens: liveStore.tokens,
        summary,
        data: diffs,
      },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0" } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { status: "error", message: err?.message || "Gagal membaca data Shopee Mass Update." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";
    const [rawCatalog, liveStore, uploadedMap] = await Promise.all([
      readAuthoritativeCatalog(),
      readShopeeLiveProducts(),
      readShopeeUploadedMap(),
    ]);
    const enriched = rawCatalog.map(calculateItemMetrics);

    // Handle Multipart FormData XLSX Upload (1..6 Shopee files sekaligus)
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const fileEntries = formData.getAll("files");
      if (!fileEntries || fileEntries.length === 0) {
        return NextResponse.json(
          { status: "error", message: "Tidak ada file .xlsx yang dikirim." },
          { status: 400 }
        );
      }

      const parsedSummary: Array<{
        filename: string;
        templateType: string;
        rowsParsed: number;
        productIds: string[];
      }> = [];
      const newlyCheckedCatalogIds: string[] = [];
      const detectedProductIds = new Set<string>();
      const nowIso = new Date().toISOString();

      for (const f of fileEntries) {
        if (!(f instanceof Blob)) continue;
        const filename = (f as File).name || "shopee-mass-update.xlsx";
        const arrBuf = await f.arrayBuffer();
        const buf = Buffer.from(arrBuf);
        const parsed = await parseShopeeMassUpdateWorkbook({
          buffer: buf,
          filename,
          catalogItems: enriched,
        });

        if (parsed.tokenMeta) {
          liveStore.tokens[parsed.templateType] = parsed.tokenMeta;
          if (parsed.tokenMeta.shop_id) {
            liveStore.shop_id = parsed.tokenMeta.shop_id;
          }
        }

        const fileProductIds: string[] = [];
        for (const patch of parsed.entries) {
          fileProductIds.push(patch.product_id);
          detectedProductIds.add(patch.product_id);
          const existing = liveStore.products[patch.product_id];
          const merged: ShopeeLiveProductEntry = {
            product_id: patch.product_id,
            catalog_id: patch.catalog_id ?? existing?.catalog_id ?? "",
            parent_sku: patch.parent_sku ?? existing?.parent_sku ?? "",
            product_name: patch.product_name ?? existing?.product_name ?? "",
            category_label: patch.category_label ?? existing?.category_label ?? "101090 - Gaming & Consoles/Video Games/PC Game",
            variation_id: patch.variation_id ?? existing?.variation_id ?? "",
            variation_name: patch.variation_name ?? existing?.variation_name ?? "",
            variation_sku: patch.variation_sku ?? existing?.variation_sku ?? "",
            price_shopee_idr: patch.price_shopee_idr ?? existing?.price_shopee_idr ?? 0,
            stock_shopee: patch.stock_shopee ?? existing?.stock_shopee ?? 0,
            min_purchase: existing?.min_purchase ?? 1,
            cover_image_cf: patch.cover_image_cf ?? existing?.cover_image_cf ?? "",
            image_1_cf: patch.image_1_cf ?? existing?.image_1_cf ?? "",
            weight_grams: patch.weight_grams ?? existing?.weight_grams ?? 1,
            length_cm: patch.length_cm ?? existing?.length_cm ?? 0,
            width_cm: patch.width_cm ?? existing?.width_cm ?? 0,
            height_cm: patch.height_cm ?? existing?.height_cm ?? 0,
            shipping_active: patch.shipping_active ?? existing?.shipping_active ?? true,
            shipping_fee: existing?.shipping_fee ?? "8000.00",
            dts_days: patch.dts_days ?? existing?.dts_days ?? 2,
            republish_action: patch.republish_action ?? existing?.republish_action ?? "",
            needs_basic_cleanup: patch.needs_basic_cleanup ?? existing?.needs_basic_cleanup ?? false,
            is_legacy_duplicate: patch.is_legacy_duplicate ?? existing?.is_legacy_duplicate ?? false,
            last_description: patch.last_description ?? existing?.last_description,
            last_price_changed_at: existing?.last_price_changed_at || null,
            last_synced_at: nowIso,
          };
          liveStore.products[patch.product_id] = merged;

          if (merged.catalog_id && !uploadedMap[merged.catalog_id]?.uploaded) {
            uploadedMap[merged.catalog_id] = { uploaded: true, uploaded_at: nowIso };
            newlyCheckedCatalogIds.push(merged.catalog_id);
          }
        }

        parsedSummary.push({
          filename: filename || `${parsed.templateType}.xlsx`,
          templateType: parsed.templateType,
          rowsParsed: parsed.importedCount,
          productIds: fileProductIds,
        });
      }

      await Promise.all([
        saveShopeeLiveProducts(liveStore),
        saveShopeeUploadedMap(uploadedMap),
      ]);

      return NextResponse.json({
        status: "success",
        detected_template: parsedSummary[0]?.templateType || null,
        detected_product_ids: Array.from(detectedProductIds),
        imported_files: parsedSummary,
        total_live_products: Object.keys(liveStore.products).length,
        newly_checked_catalog_ids: newlyCheckedCatalogIds,
      });
    }

    const body = await req.json();
    const action = String(body.action || "export");

    if (action === "restore_seed") {
      const seeded = buildSeededShopeeLiveStore();
      await saveShopeeLiveProducts(seeded);
      return NextResponse.json({
        status: "success",
        total_live_products: Object.keys(seeded.products).length,
      });
    }

    const templateType = (body.templateType || "sales_info") as ShopeeMassUpdateTemplateType;

    if (
      !["basic_info", "sales_info", "shipping_info", "dts_info", "republish", "media_info"].includes(
        templateType
      )
    ) {
      return NextResponse.json(
        { status: "error", message: `Template "${templateType}" tidak valid.` },
        { status: 400 }
      );
    }

    const baseDiffs = computeShopeeMassUpdateDiffs({
      liveStore,
      catalogItems: enriched,
      mediaOverrides: body.mediaOverrides,
    });
    const diffs = applyEditedRows(baseDiffs, body.editedRows);

    if (action === "sync_to_website") {
      const explicitIds: string[] = Array.isArray(body.product_ids)
        ? body.product_ids.map((x: any) => String(x))
        : Array.isArray(body.editedRows)
        ? body.editedRows.map((x: any) => String(x?.product_id || "")).filter(Boolean)
        : [];
      const targetSet = new Set(explicitIds);
      const nowIso = new Date().toISOString();
      const catalogById = new Map<string, any>();
      for (const g of rawCatalog) {
        if (g?.id) catalogById.set(String(g.id), g);
      }

      let syncedShopeeCount = 0;
      const changedCatalogIds: string[] = [];

      for (const row of diffs) {
        if (targetSet.size > 0 && !targetSet.has(row.product_id)) continue;
        const entry = liveStore.products[row.product_id];
        if (!entry) continue;

        const linkedCatalogId = row.catalog_id || entry.catalog_id || row.parent_sku || "";
        if (row.parent_sku) entry.parent_sku = row.parent_sku;
        if (linkedCatalogId && !entry.catalog_id) entry.catalog_id = linkedCatalogId;

        const catGame = linkedCatalogId ? catalogById.get(linkedCatalogId) : undefined;
        let catalogTouched = false;

        if (templateType === "sales_info") {
          if (row.target_price_idr > entry.price_shopee_idr) {
            entry.last_price_changed_at = nowIso;
          }
          entry.price_shopee_idr = row.target_price_idr;
          entry.stock_shopee = row.target_stock;
          if (catGame && catGame.selling_price_shopee_idr !== row.target_price_idr) {
            catGame.selling_price_shopee_idr = row.target_price_idr;
            catalogTouched = true;
          }
        } else if (templateType === "basic_info") {
          entry.product_name = row.recommended_title || entry.product_name;
          entry.last_description = row.recommended_description || entry.last_description;
          entry.needs_basic_cleanup = false;
          if (catGame) {
            const cleanBaseTitle = row.recommended_title
              .replace(/\s*(?:Game PC\s+[^-]+\s*-\s*Original|\([^)]*\)\s*-\s*(?:Private|CD-Key|Redeem Code)).*$/i, "")
              .trim();
            const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
            if (cleanBaseTitle && norm(catGame.title || "") !== norm(cleanBaseTitle)) {
              catGame.title = cleanBaseTitle;
              catalogTouched = true;
            }
          }
        } else if (templateType === "shipping_info") {
          entry.weight_grams = row.target_weight_g;
          entry.length_cm = row.target_length_cm;
          entry.width_cm = row.target_width_cm;
          entry.height_cm = row.target_height_cm;
          entry.shipping_active = row.target_shipping_active;
          entry.shipping_fee = row.target_shipping_fee || "8000.00";
        } else if (templateType === "dts_info") {
          entry.dts_days = row.target_dts;
        } else if (templateType === "media_info") {
          if (row.target_cover_url) entry.cover_image_cf = row.target_cover_url;
          if (row.target_image_1_url) entry.image_1_cf = row.target_image_1_url;
        } else if (templateType === "republish") {
          const repAction = row.target_republish_action || body.republishAction || "Tampilkan";
          entry.republish_action = repAction;
          if (catGame) {
            const nextStatus = repAction === "Arsipkan" ? "paused" : "active";
            if (catGame.status !== nextStatus) {
              catGame.status = nextStatus;
              catalogTouched = true;
            }
          }
        }

        if (linkedCatalogId && !uploadedMap[linkedCatalogId]?.uploaded) {
          uploadedMap[linkedCatalogId] = { uploaded: true, uploaded_at: nowIso };
        }
        if (catalogTouched && linkedCatalogId) {
          changedCatalogIds.push(linkedCatalogId);
        }
        entry.last_synced_at = nowIso;
        syncedShopeeCount++;
      }

      const saves: Array<Promise<unknown>> = [
        saveShopeeLiveProducts(liveStore),
        saveShopeeUploadedMap(uploadedMap),
      ];
      if (changedCatalogIds.length > 0) {
        saves.push(writeAuthoritativeCatalog(rawCatalog, { changedGameIds: changedCatalogIds }));
      }
      await Promise.all(saves);

      return NextResponse.json({
        status: "success",
        templateType,
        synced_shopee_count: syncedShopeeCount,
        synced_catalog_count: changedCatalogIds.length,
        synced_catalog_ids: changedCatalogIds,
      });
    }

    if (action === "mark_synced") {
      const targetIds: string[] = Array.isArray(body.product_ids) ? body.product_ids : [];
      const targetSet = new Set(targetIds.map((x) => String(x)));
      const nowIso = new Date().toISOString();
      let updatedCount = 0;

      for (const diff of diffs) {
        if (targetSet.size > 0 && !targetSet.has(diff.product_id)) continue;
        const entry = liveStore.products[diff.product_id];
        if (!entry) continue;

        if (templateType === "sales_info") {
          if (diff.target_price_idr > entry.price_shopee_idr) {
            entry.last_price_changed_at = nowIso;
          }
          entry.price_shopee_idr = diff.target_price_idr;
          entry.stock_shopee = diff.target_stock;
        } else if (templateType === "basic_info") {
          entry.parent_sku = diff.parent_sku || entry.catalog_id || entry.parent_sku;
          entry.product_name = diff.recommended_title || entry.product_name;
          entry.needs_basic_cleanup = false;
        } else if (templateType === "shipping_info") {
          entry.weight_grams = 1;
          entry.length_cm = 0;
          entry.width_cm = 0;
          entry.height_cm = 0;
          entry.shipping_active = true;
        } else if (templateType === "dts_info") {
          entry.dts_days = diff.target_dts;
        } else if (templateType === "media_info") {
          if (diff.target_cover_url) entry.cover_image_cf = diff.target_cover_url;
          if (diff.target_image_1_url) entry.image_1_cf = diff.target_image_1_url;
        } else if (templateType === "republish") {
          entry.republish_action = body.republishAction || "Arsipkan";
          if ((body.republishAction || "Arsipkan") === "Arsipkan") {
            delete liveStore.products[diff.product_id];
          }
        }

        if (liveStore.products[diff.product_id]) {
          entry.last_synced_at = nowIso;
        }
        updatedCount++;
      }

      await saveShopeeLiveProducts(liveStore);
      return NextResponse.json({
        status: "success",
        templateType,
        updated_count: updatedCount,
      });
    }

    // Export Official Shopee Mass Update XLSX
    const scope = String(body.scope || "delta");
    const targetRows = filterRowsByTemplateScope(
      diffs,
      templateType,
      scope,
      Array.isArray(body.product_ids) ? body.product_ids : undefined
    );

    if (targetRows.length === 0) {
      return NextResponse.json(
        {
          status: "error",
          message: "Tidak ada baris produk yang perlu di-update pada filter ini (semua sudah sinkron!).",
        },
        { status: 400 }
      );
    }

    const buffer = await generateShopeeOfficialMassUpdateXlsx({
      templateType,
      rows: targetRows,
      tokens: liveStore.tokens,
      republishAction: body.republishAction,
    });

    const dateTag = new Date().toISOString().slice(0, 10);
    const filename = `shopee-mass-update-${templateType}-${dateTag}.xlsx`;
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { status: "error", message: err?.message || "Gagal memproses Shopee Mass Update." },
      { status: 500 }
    );
  }
}
