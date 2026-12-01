import "server-only";

import { unstable_cache } from "next/cache";
import { findAddressCoordinates } from "./address-lookup.mjs";
import { logger } from "./logger";
import { resolveMapsLink } from "./maps-link.mjs";
import type { LatLng, MerchantListing } from "./merchants";
import { prisma } from "./prisma";

/**
 * Finds a merchant's position from its Google Maps link when the sheet has no coordinates:
 * desktop links carry the place pin; phone links carry an address, matched against AddressPoint.
 * Cached per link for a day, so Google and the database are not hit on every page view.
 */
const locationFromMapsLink = unstable_cache(
  async (mapsUrl: string): Promise<LatLng | null> => {
    const resolved = await resolveMapsLink(mapsUrl);
    if (resolved.status === "found") return { lat: resolved.lat, lng: resolved.lng };
    if (!resolved.address) return null;
    return findAddressCoordinates(resolved.address, (sql, params) => prisma.$queryRawUnsafe(sql, ...params));
  },
  ["merchant-location-from-maps-link"],
  { revalidate: 86_400 },
);

/** Fills `location` for listings without sheet coordinates. Failures leave the merchant as "location pending". */
export async function fillMissingLocations(listings: MerchantListing[]): Promise<MerchantListing[]> {
  return Promise.all(
    listings.map(async (listing) => {
      if (listing.location || !listing.mapsUrl) return listing;
      try {
        return { ...listing, location: await locationFromMapsLink(listing.mapsUrl) };
      } catch (error) {
        logger.warn("merchants.location_lookup_failed", { merchantId: listing.id, error });
        return listing;
      }
    }),
  );
}
