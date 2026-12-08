import "server-only";

import { google } from "googleapis";
import prisma from "./prisma";
import { auditSnapshot } from "./merchant-admin";
import { readMerchantSheet, type MerchantSheetContents, type MerchantSheetRows } from "./merchants";

const RANGES = [
  "'分類'!A:B",
  "'適用對象'!A:B",
  // Read past column F so optional columns such as latitude/longitude are included.
  "'優惠店家'!A:Z",
  "'優惠內容'!A:J",
];

export class MerchantImportError extends Error {
  constructor(readonly code: "notConfigured" | "missingTabs" | "notEmpty") {
    super(code);
  }
}

export function isMerchantSheetConfigured(): boolean {
  return Boolean(process.env.MERCHANTS_SHEET_ID && process.env.MERCHANTS_SERVICE_ACCOUNT_EMAIL && process.env.MERCHANTS_PRIVATE_KEY);
}

/** Reads the four tabs of the legacy Google Sheet workbook (read-only scope). */
export async function fetchMerchantSheetRows(): Promise<MerchantSheetRows> {
  const spreadsheetId = process.env.MERCHANTS_SHEET_ID;
  const email = process.env.MERCHANTS_SERVICE_ACCOUNT_EMAIL;
  const key = process.env.MERCHANTS_PRIVATE_KEY?.replace(/^["']|["']$/g, "").replace(/\\n/g, "\n");
  if (!spreadsheetId || !email || !key) throw new MerchantImportError("notConfigured");
  const auth = new google.auth.JWT({
    email,
    key,
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
    // Share the specific workbook with this account. Do not impersonate a Workspace admin.
  });
  const response = await google.sheets({ version: "v4", auth }).spreadsheets.values.batchGet({
    spreadsheetId,
    ranges: RANGES,
    valueRenderOption: "UNFORMATTED_VALUE",
    dateTimeRenderOption: "SERIAL_NUMBER",
  });
  const valueRanges = response.data.valueRanges;
  if (!valueRanges || valueRanges.length !== RANGES.length) throw new MerchantImportError("missingTabs");
  const [categories, eligibilities, merchants, offers] = valueRanges.map((range) => range.values ?? []);
  return { categories, eligibilities, merchants, offers };
}

export interface MerchantImportSummary {
  categories: number;
  eligibilities: number;
  merchants: number;
  offers: number;
}

/**
 * One-time move from the Google Sheet into Postgres. Refuses to run once any merchant exists,
 * so edits made in the admin are never overwritten. Merchant numbers keep the sheet's mer_id,
 * which keeps public URLs (/merchants/{mer_id}) unchanged.
 */
export async function importMerchantSheet(contents: MerchantSheetContents, actor: string): Promise<MerchantImportSummary> {
  return prisma.$transaction(async (tx) => {
    // Serialize concurrent imports; the lock is released when the transaction ends.
    await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('merchant-sheet-import'))`);
    if ((await tx.merchant.count()) > 0) throw new MerchantImportError("notEmpty");

    const categoryIds = new Map<string, string>();
    for (const [index, category] of contents.categories.entries()) {
      const row = await tx.merchantCategory.upsert({
        where: { nameZh: category.zh },
        create: { nameZh: category.zh, nameEn: category.en, sortOrder: index },
        update: {},
      });
      categoryIds.set(category.zh, row.id);
    }
    const eligibilityIds = new Map<string, string>();
    for (const [index, eligibility] of contents.eligibilities.entries()) {
      const row = await tx.merchantEligibility.upsert({
        where: { nameZh: eligibility.zh },
        create: { nameZh: eligibility.zh, nameEn: eligibility.en, sortOrder: index },
        update: {},
      });
      eligibilityIds.set(eligibility.zh, row.id);
    }

    let offers = 0;
    for (const draft of contents.merchants) {
      await tx.merchant.create({
        data: {
          number: Number(draft.id),
          nameZh: draft.name.zh,
          nameEn: draft.name.en,
          categoryId: draft.category ? categoryIds.get(draft.category.zh) ?? null : null,
          mapsUrl: draft.mapsUrl,
          latitude: draft.location?.lat ?? null,
          longitude: draft.location?.lng ?? null,
          isPublished: draft.isPublished,
          createdBy: actor,
          updatedBy: actor,
          offers: {
            create: draft.offers.map((offer, index) => ({
              titleZh: offer.title.zh,
              titleEn: offer.title.en,
              descriptionZh: offer.description.zh,
              descriptionEn: offer.description.en,
              eligibilityId: offer.eligibility ? eligibilityIds.get(offer.eligibility.zh) ?? null : null,
              limitationsZh: offer.limitations?.zh ?? null,
              limitationsEn: offer.limitations?.en ?? null,
              dueDate: offer.dueDate ? new Date(`${offer.dueDate}T00:00:00.000Z`) : null,
              isPublished: offer.isPublished,
              sortOrder: index,
              createdBy: actor,
              updatedBy: actor,
            })),
          },
        },
      });
      offers += draft.offers.length;
    }

    // Numbers were inserted explicitly; move the sequence past them so new merchants do not collide.
    await tx.$executeRawUnsafe(
      `SELECT setval(pg_get_serial_sequence('"Merchant"', 'number'), GREATEST((SELECT COALESCE(MAX("number"), 0) FROM "Merchant"), 1))`,
    );

    const summary = {
      categories: contents.categories.length,
      eligibilities: contents.eligibilities.length,
      merchants: contents.merchants.length,
      offers,
    };
    await tx.merchantAuditLog.create({
      data: { actor, action: "IMPORT_SHEET", targetType: "MERCHANT_DIRECTORY", targetId: "sheet", after: auditSnapshot(summary) },
    });
    return summary;
  }, { timeout: 60_000 });
}

export async function importMerchantSheetFromGoogle(actor: string): Promise<MerchantImportSummary> {
  return importMerchantSheet(readMerchantSheet(await fetchMerchantSheetRows()), actor);
}
