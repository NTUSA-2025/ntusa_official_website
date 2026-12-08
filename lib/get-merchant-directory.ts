import "server-only";

import { fillMissingLocations } from "./merchant-locations";
import { toMerchantDraft } from "./merchant-admin";
import { toPublishedListings, todayInTaipei, type MerchantListing } from "./merchants";
import prisma from "./prisma";

/** Ordering shared by the public directory and the admin list. */
export const MERCHANT_ORDER = [{ number: "asc" as const }];
export const OFFER_ORDER = [{ sortOrder: "asc" as const }, { createdAt: "asc" as const }];

export async function getMerchantDirectory(): Promise<MerchantListing[]> {
  // Local testing without a database. Ignored outside `next dev`.
  if (process.env.NODE_ENV === "development" && process.env.MERCHANTS_FIXTURE === "1") {
    const { DEV_MERCHANT_FIXTURE } = await import("./merchant-dev-fixture");
    return DEV_MERCHANT_FIXTURE;
  }
  const records = await prisma.merchant.findMany({
    where: { isPublished: true },
    orderBy: MERCHANT_ORDER,
    include: {
      category: true,
      offers: { where: { isPublished: true }, orderBy: OFFER_ORDER, include: { eligibility: true } },
    },
  });
  // Apply expiry at request time, so midnight in Taipei does not depend on any cache.
  return fillMissingLocations(toPublishedListings(records.map(toMerchantDraft), todayInTaipei()));
}
