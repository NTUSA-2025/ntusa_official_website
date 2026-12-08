import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, count, fetchMerchantSheetRows, isMerchantSheetConfigured } = vi.hoisted(() => ({
  findMany: vi.fn(),
  count: vi.fn(),
  fetchMerchantSheetRows: vi.fn(),
  isMerchantSheetConfigured: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: (...args: unknown[]) => unknown) => fn }));
vi.mock("./merchant-locations", () => ({
  fillMissingLocations: async (listings: unknown) => listings,
}));
vi.mock("./prisma", () => ({ default: { merchant: { findMany, count } } }));
vi.mock("./merchant-sheet-import", () => ({ fetchMerchantSheetRows, isMerchantSheetConfigured }));

function sheetRows() {
  return {
    categories: [["category_zh", "category_en"], ["分類", "英文"], ["餐飲", "Dining"]],
    eligibilities: [["eligibility_zh", "eligibility_en"], ["對象", "英文"], ["學生", "Students"]],
    merchants: [
      ["mer_id", "gmaps_link", "name", "name_en", "category", "publish_status"],
      ["編號", "地圖", "店名", "英文", "分類", "狀態"],
      [5, "", "試算表餐廳", "Sheet Bistro", "餐飲", true],
    ],
    offers: [
      ["mer_id", "title", "title_en", "desc", "desc_en", "eligibility", "limitations", "limitations_en", "due_date", "publish_status"],
      ["編號", "標題", "英文", "內容", "英文", "對象", "限制", "英文", "到期", "狀態"],
      [5, "9折", "", "出示學生證", "", "學生", "", "", null, true],
    ],
  };
}

const tableMissing = () => Object.assign(new Error("missing"), { code: "P2021" });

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
    vi.resetAllMocks();
    // Default: the database already holds merchants, so it is the source.
    count.mockResolvedValue(1);
    isMerchantSheetConfigured.mockReturnValue(true);
    fetchMerchantSheetRows.mockResolvedValue(sheetRows());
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

  describe("source selection during the move from the sheet", () => {
    it("reads the sheet while the database has no merchants", async () => {
      count.mockResolvedValue(0);
      const { getMerchantDirectory } = await import("./get-merchant-directory");
      const listings = await getMerchantDirectory();

      expect(listings.map((listing) => [listing.id, listing.name.zh])).toEqual([["5", "試算表餐廳"]]);
      expect(findMany).not.toHaveBeenCalled();
    });

    it("reads the sheet before the merchant tables exist", async () => {
      count.mockRejectedValue(tableMissing());
      const { getMerchantDirectory } = await import("./get-merchant-directory");
      expect((await getMerchantDirectory()).map((listing) => listing.id)).toEqual(["5"]);
    });

    it("switches to the database as soon as it holds a merchant, even an unpublished one", async () => {
      count.mockResolvedValue(3);
      findMany.mockResolvedValue([]);
      const { getMerchantDirectory } = await import("./get-merchant-directory");

      expect(await getMerchantDirectory()).toEqual([]);
      expect(fetchMerchantSheetRows).not.toHaveBeenCalled();
    });

    it("uses the database when the sheet is not configured", async () => {
      count.mockResolvedValue(0);
      isMerchantSheetConfigured.mockReturnValue(false);
      findMany.mockResolvedValue([]);
      const { getMerchantSource } = await import("./get-merchant-directory");
      expect(await getMerchantSource()).toBe("database");
    });

    it("rethrows database errors other than missing tables instead of silently showing the sheet", async () => {
      count.mockRejectedValue(new Error("connection refused"));
      const { getMerchantDirectory } = await import("./get-merchant-directory");
      await expect(getMerchantDirectory()).rejects.toThrow("connection refused");
      expect(fetchMerchantSheetRows).not.toHaveBeenCalled();
    });

    it.each([
      ["sheet", 4, "sheet"],
      ["database", 0, "database"],
      [" SHEET ", 4, "sheet"],
    ])("honours MERCHANTS_SOURCE=%j without counting merchants", async (setting, merchants, expected) => {
      vi.stubEnv("MERCHANTS_SOURCE", setting);
      count.mockResolvedValue(merchants);
      const { getMerchantSource } = await import("./get-merchant-directory");
      expect(await getMerchantSource()).toBe(expected);
      expect(count).not.toHaveBeenCalled();
    });
  });
});
