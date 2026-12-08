import { describe, expect, it } from "vitest";
import { DEV_MERCHANT_FIXTURE } from "./merchant-dev-fixture";
import { parseLocation, pickRandomMerchant, searchMerchants } from "./merchants";

describe("DEV_MERCHANT_FIXTURE", () => {
  it("uses unique merchant ids and offer ids scoped to their merchant", () => {
    const ids = DEV_MERCHANT_FIXTURE.map((listing) => listing.id);
    expect(new Set(ids).size).toBe(ids.length);

    const offerIds = DEV_MERCHANT_FIXTURE.flatMap((listing) => listing.offers.map((offer) => offer.id));
    expect(new Set(offerIds).size).toBe(offerIds.length);
    for (const listing of DEV_MERCHANT_FIXTURE) {
      for (const offer of listing.offers) expect(offer.id.startsWith(`${listing.id}:`)).toBe(true);
    }
  });

  it("gives every merchant at least one offer, since cards show the first offer", () => {
    for (const listing of DEV_MERCHANT_FIXTURE) expect(listing.offers.length).toBeGreaterThan(0);
  });

  it("marks every merchant as test data in both languages", () => {
    for (const listing of DEV_MERCHANT_FIXTURE) {
      expect(listing.name.zh).toMatch(/^【測試】/);
      expect(listing.name.en).toMatch(/^\[Test\] /);
    }
  });

  it("keeps coordinates valid and leaves at least one merchant off the map", () => {
    const located = DEV_MERCHANT_FIXTURE.filter((listing) => listing.location);
    for (const { location } of located) expect(parseLocation(location!.lat, location!.lng)).toEqual(location);
    expect(located.length).toBeGreaterThan(1);
    expect(located.length).toBeLessThan(DEV_MERCHANT_FIXTURE.length);
  });

  it("covers several categories, with more than one dining merchant to draw from", () => {
    const categories = new Set(DEV_MERCHANT_FIXTURE.map((listing) => listing.category?.zh));
    expect(categories.size).toBeGreaterThan(2);

    const dining = searchMerchants(DEV_MERCHANT_FIXTURE, "", "餐飲");
    expect(dining.length).toBeGreaterThan(1);
    expect(pickRandomMerchant(dining, null, () => 0)?.category?.zh).toBe("餐飲");
  });
});
