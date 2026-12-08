import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("./merchant-locations", () => ({
  fillMissingLocations: async (listings: unknown) => listings,
}));
vi.mock("./prisma", () => ({ default: { merchant: { findMany } } }));

function offer(overrides: Record<string, unknown> = {}) {
  return {
    id: "offer-1",
    titleZh: "9折優惠",
    titleEn: "10% off",
    descriptionZh: "出示學生證",
    descriptionEn: "Show ID",
    limitationsZh: null,
    limitationsEn: null,
    dueDate: null,
    isPublished: true,
    eligibility: { nameZh: "學生", nameEn: "Students" },
    ...overrides,
  };
}

function merchant(overrides: Record<string, unknown> = {}) {
  return {
    number: 12,
    nameZh: "測試餐廳",
    nameEn: "Test Bistro",
    mapsUrl: "https://maps.app.goo.gl/test",
    latitude: null,
    longitude: null,
    isPublished: true,
    category: { nameZh: "餐飲", nameEn: "Dining" },
    offers: [offer()],
    ...overrides,
  };
}

describe("getMerchantDirectory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("queries published merchants with their published offers in a stable order", async () => {
    findMany.mockResolvedValueOnce([]);
    const { getMerchantDirectory } = await import("./get-merchant-directory");
    await getMerchantDirectory();

    expect(findMany).toHaveBeenCalledWith({
      where: { isPublished: true },
      orderBy: [{ number: "asc" }],
      include: {
        category: true,
        offers: { where: { isPublished: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { eligibility: true } },
      },
    });
  });

  it("maps database rows to public listings keyed by merchant number", async () => {
    findMany.mockResolvedValueOnce([merchant({ latitude: 25.0170553, longitude: 121.5323589, offers: [offer({ limitationsZh: "平日", limitationsEn: "Weekdays" })] })]);
    const { getMerchantDirectory } = await import("./get-merchant-directory");

    expect(await getMerchantDirectory()).toEqual([
      {
        id: "12",
        name: { zh: "測試餐廳", en: "Test Bistro" },
        category: { zh: "餐飲", en: "Dining" },
        mapsUrl: "https://maps.app.goo.gl/test",
        location: { lat: 25.0170553, lng: 121.5323589 },
        offers: [
          {
            id: "offer-1",
            title: { zh: "9折優惠", en: "10% off" },
            description: { zh: "出示學生證", en: "Show ID" },
            eligibility: { zh: "學生", en: "Students" },
            limitations: { zh: "平日", en: "Weekdays" },
            dueDate: null,
          },
        ],
      },
    ]);
  });

  it("drops merchants whose offers have all expired", async () => {
    findMany.mockResolvedValueOnce([
      merchant({ number: 1, offers: [] }),
      merchant({ number: 2, offers: [offer({ dueDate: new Date("2026-01-01T00:00:00.000Z") })] }),
      merchant({ number: 3 }),
    ]);
    const { getMerchantDirectory } = await import("./get-merchant-directory");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-20T04:00:00Z"));

    expect((await getMerchantDirectory()).map((listing) => listing.id)).toEqual(["3"]);
  });

  it("evaluates offer expiry using the Taipei calendar day at request time", async () => {
    findMany.mockResolvedValue([merchant({ offers: [offer({ dueDate: new Date("2026-11-19T00:00:00.000Z") })] })]);
    const { getMerchantDirectory } = await import("./get-merchant-directory");
    vi.useFakeTimers();

    vi.setSystemTime(new Date("2026-11-19T15:59:59Z"));
    expect(await getMerchantDirectory()).toHaveLength(1);

    vi.setSystemTime(new Date("2026-11-19T16:00:00Z"));
    expect(await getMerchantDirectory()).toHaveLength(0);
  });

  it("leaves blank or invalid coordinates off the map", async () => {
    findMany.mockResolvedValueOnce([merchant({ latitude: 0, longitude: 0 })]);
    const { getMerchantDirectory } = await import("./get-merchant-directory");
    expect((await getMerchantDirectory())[0].location).toBeNull();
  });

  describe("local development fixture", () => {
    it("returns the fake merchants without touching the database in next dev with MERCHANTS_FIXTURE=1", async () => {
      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("MERCHANTS_FIXTURE", "1");

      const { getMerchantDirectory } = await import("./get-merchant-directory");
      const { DEV_MERCHANT_FIXTURE } = await import("./merchant-dev-fixture");

      expect(await getMerchantDirectory()).toBe(DEV_MERCHANT_FIXTURE);
      expect(findMany).not.toHaveBeenCalled();
    });

    it.each(["production", "test"])("ignores MERCHANTS_FIXTURE when NODE_ENV is %s", async (nodeEnv) => {
      vi.stubEnv("NODE_ENV", nodeEnv);
      vi.stubEnv("MERCHANTS_FIXTURE", "1");
      findMany.mockResolvedValueOnce([merchant()]);

      const { getMerchantDirectory } = await import("./get-merchant-directory");
      const listings = await getMerchantDirectory();

      expect(findMany).toHaveBeenCalledTimes(1);
      expect(listings.map((listing) => listing.name.zh)).toEqual(["測試餐廳"]);
    });

    it.each([undefined, "0", "true", ""])("reads the database in next dev when MERCHANTS_FIXTURE is %j", async (flag) => {
      vi.stubEnv("NODE_ENV", "development");
      if (flag === undefined) vi.stubEnv("MERCHANTS_FIXTURE", undefined as unknown as string);
      else vi.stubEnv("MERCHANTS_FIXTURE", flag);
      findMany.mockResolvedValueOnce([]);

      const { getMerchantDirectory } = await import("./get-merchant-directory");
      await getMerchantDirectory();

      expect(findMany).toHaveBeenCalledTimes(1);
    });
  });
});
