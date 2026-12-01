import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MerchantListing } from "./merchants";

const { resolveMapsLink, findAddressCoordinates, queryRawUnsafe } = vi.hoisted(() => ({
  resolveMapsLink: vi.fn(),
  findAddressCoordinates: vi.fn(),
  queryRawUnsafe: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: (...args: unknown[]) => unknown) => fn }));
vi.mock("./maps-link.mjs", () => ({ resolveMapsLink }));
vi.mock("./address-lookup.mjs", () => ({ findAddressCoordinates }));
vi.mock("./prisma", () => ({ prisma: { $queryRawUnsafe: queryRawUnsafe } }));

const { fillMissingLocations } = await import("./merchant-locations");

function listing(id: string, overrides: Partial<MerchantListing> = {}): MerchantListing {
  return { id, name: { zh: `店家${id}`, en: null }, category: null, mapsUrl: `https://maps.app.goo.gl/${id}`, location: null, offers: [], ...overrides };
}

describe("fillMissingLocations", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps sheet coordinates and skips merchants without a maps link", async () => {
    const fromSheet = listing("1", { location: { lat: 25, lng: 121.5 } });
    const noLink = listing("2", { mapsUrl: null });
    await expect(fillMissingLocations([fromSheet, noLink])).resolves.toEqual([fromSheet, noLink]);
    expect(resolveMapsLink).not.toHaveBeenCalled();
  });

  it("uses the place pin from desktop links", async () => {
    resolveMapsLink.mockResolvedValueOnce({ status: "found", lat: 25.0170553, lng: 121.5323589, finalUrl: "x" });
    const [result] = await fillMissingLocations([listing("1")]);
    expect(result.location).toEqual({ lat: 25.0170553, lng: 121.5323589 });
    expect(findAddressCoordinates).not.toHaveBeenCalled();
  });

  it("matches the address from phone links against AddressPoint through Prisma", async () => {
    resolveMapsLink.mockResolvedValueOnce({ status: "manual", reason: "no_coordinates", address: "臺北市大安區羅斯福路三段249號", finalUrl: "x" });
    findAddressCoordinates.mockImplementationOnce(async (_address: string, runQuery: (sql: string, params: unknown[]) => Promise<unknown>) => {
      await runQuery("SELECT 1", ["a", "b"]);
      return { lat: 25.0192, lng: 121.53 };
    });
    const [result] = await fillMissingLocations([listing("1")]);
    expect(result.location).toEqual({ lat: 25.0192, lng: 121.53 });
    expect(findAddressCoordinates.mock.calls[0][0]).toBe("臺北市大安區羅斯福路三段249號");
    expect(queryRawUnsafe).toHaveBeenCalledWith("SELECT 1", "a", "b");
  });

  it("leaves the merchant pending when nothing is found or the lookup fails", async () => {
    resolveMapsLink
      .mockResolvedValueOnce({ status: "manual", reason: "request_failed", address: null, finalUrl: "x" })
      .mockRejectedValueOnce(new Error("db down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const results = await fillMissingLocations([listing("1"), listing("2")]);
      expect(results.map((item) => item.location)).toEqual([null, null]);
      expect(warn).toHaveBeenCalledOnce();
      expect(JSON.parse(String(warn.mock.calls[0][0]))).toMatchObject({ event: "merchants.location_lookup_failed", merchantId: "2" });
    } finally {
      warn.mockRestore();
    }
  });
});
