import "server-only";

import { unstable_cache } from "next/cache";
import { isMerchantTableMissing, toMerchantDraft } from "./merchant-admin";
import { fillMissingLocations } from "./merchant-locations";
import { fetchMerchantSheetRows, isMerchantSheetConfigured } from "./merchant-sheet-import";
import { chooseMerchantSource, readMerchantSourceSetting, type MerchantSource } from "./merchant-source";
import { parseMerchantDirectory, toPublishedListings, todayInTaipei, type MerchantListing } from "./merchants";
import prisma from "./prisma";

/** Ordering shared by the public directory and the admin list. */
export const MERCHANT_ORDER = [{ number: "asc" as const }];
export const OFFER_ORDER = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }];

// The sheet is read at most every six hours, as before the database existed.
const getCachedSheetRows = unstable_cache(fetchMerchantSheetRows, ["merchant-directory-rows", "v2"], { revalidate: 21_600 });

/** Which source the public directory reads right now (see lib/merchant-source.ts). */
export async function getMerchantSource(): Promise<MerchantSource> {
  const setting = readMerchantSourceSetting(process.env.MERCHANTS_SOURCE);
  if (setting !== "auto") return setting;
  let merchantCount: number | null;
  try {
    merchantCount = await prisma.merchant.count();
  } catch (error) {
    if (!isMerchantTableMissing(error)) throw error;
    merchantCount = null;
  }
  return chooseMerchantSource({ setting, merchantCount, sheetConfigured: isMerchantSheetConfigured() });
}

async function getDatabaseDirectory(today: string): Promise<MerchantListing[]> {
  const records = await prisma.merchant.findMany({
    where: { isPublished: true },
    orderBy: MERCHANT_ORDER,
    include: {
      category: true,
      offers: { where: { isPublished: true }, orderBy: OFFER_ORDER, include: { eligibility: true } },
    },
  });
  return toPublishedListings(records.map(toMerchantDraft), today);
}

export async function getMerchantDirectory(): Promise<MerchantListing[]> {
  // Local testing without a database or sheet. Ignored outside `next dev`.
  if (process.env.NODE_ENV === "development" && process.env.MERCHANTS_FIXTURE === "1") {
    const { DEV_MERCHANT_FIXTURE } = await import("./merchant-dev-fixture");
    return DEV_MERCHANT_FIXTURE;
  }
  // Apply expiry at request time, so midnight in Taipei does not depend on any cache.
  const today = todayInTaipei();
  const listings = (await getMerchantSource()) === "sheet"
    ? parseMerchantDirectory(await getCachedSheetRows(), today)
    : await getDatabaseDirectory(today);
  return fillMissingLocations(listings);
}
