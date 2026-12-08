import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { batchGet, jwtOptions } = vi.hoisted(() => ({
  batchGet: vi.fn(),
  jwtOptions: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("./merchant-locations", () => ({
  fillMissingLocations: async (listings: unknown) => listings,
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}));
vi.mock("googleapis", () => ({
  google: {
    auth: {
      JWT: class {
        constructor(options: unknown) {
          jwtOptions(options);
        }
      },
    },
    sheets: () => ({ spreadsheets: { values: { batchGet } } }),
  },
}));

function validValueRanges(dueDate: string | null = null) {
  return [
    { values: [["category_zh", "category_en"], ["分類", "英文"], ["餐飲", "Dining"]] },
    { values: [["eligibility_zh", "eligibility_en"], ["對象", "英文"], ["學生", "Students"]] },
    {
      values: [
        ["mer_id", "gmaps_link", "name", "name_en", "category", "publish_status"],
        ["編號", "地圖", "店名", "英文", "分類", "狀態"],
        [1, "https://maps.app.goo.gl/test", "測試餐廳", "Test Bistro", "餐飲", true],
      ],
    },
    {
      values: [
        ["mer_id", "title", "title_en", "desc", "desc_en", "eligibility", "limitations", "limitations_en", "due_date", "publish_status"],
        ["編號", "標題", "英文", "內容", "英文", "對象", "限制", "英文", "到期", "狀態"],
        [1, "9折優惠", "10% off", "出示學生證", "Show ID", "學生", "", "", dueDate, true],
      ],
    },
  ];
}

describe("getMerchantDirectory", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.MERCHANTS_SHEET_ID = "sheet-123";
    process.env.MERCHANTS_SERVICE_ACCOUNT_EMAIL = "sheets@example.iam.gserviceaccount.com";
    process.env.MERCHANTS_PRIVATE_KEY = '"-----BEGIN PRIVATE KEY-----\\nKEY\\n-----END PRIVATE KEY-----"';
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    process.env = { ...originalEnv };
  });

  it("throws when merchant sheet environment variables are missing", async () => {
    const { getMerchantDirectory } = await import("./get-merchant-directory");

    delete process.env.MERCHANTS_SHEET_ID;
    await expect(getMerchantDirectory()).rejects.toThrow("特約商家資料來源尚未設定");

    process.env.MERCHANTS_SHEET_ID = "sheet-123";
    delete process.env.MERCHANTS_SERVICE_ACCOUNT_EMAIL;
    await expect(getMerchantDirectory()).rejects.toThrow("特約商家資料來源尚未設定");

    process.env.MERCHANTS_SERVICE_ACCOUNT_EMAIL = "sheets@example.iam.gserviceaccount.com";
    delete process.env.MERCHANTS_PRIVATE_KEY;
    await expect(getMerchantDirectory()).rejects.toThrow("特約商家資料來源尚未設定");
  });

  it("throws when Google Sheets response is missing required tabs", async () => {
    batchGet.mockResolvedValueOnce({ data: { valueRanges: [{ values: [] }] } });
    const { getMerchantDirectory } = await import("./get-merchant-directory");
    await expect(getMerchantDirectory()).rejects.toThrow("特約商家資料表缺少必要分頁");
  });

  it("normalizes quoted private keys, requests unformatted serial dates, and parses valid rows", async () => {
    batchGet.mockResolvedValueOnce({ data: { valueRanges: validValueRanges() } });

    const { getMerchantDirectory } = await import("./get-merchant-directory");
    const listings = await getMerchantDirectory();

    expect(jwtOptions).toHaveBeenCalledWith({
      email: "sheets@example.iam.gserviceaccount.com",
      key: "-----BEGIN PRIVATE KEY-----\nKEY\n-----END PRIVATE KEY-----",
      scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
    });
    expect(batchGet).toHaveBeenCalledWith({
      spreadsheetId: "sheet-123",
      ranges: ["'分類'!A:B", "'適用對象'!A:B", "'優惠店家'!A:Z", "'優惠內容'!A:J"],
      valueRenderOption: "UNFORMATTED_VALUE",
      dateTimeRenderOption: "SERIAL_NUMBER",
    });
    expect(listings).toHaveLength(1);
    expect(listings[0].name).toEqual({ zh: "測試餐廳", en: "Test Bistro" });
    expect(listings[0].offers).toHaveLength(1);
  });

  it("evaluates offer expiry using the Taipei calendar day at request time", async () => {
    vi.useFakeTimers();
    batchGet.mockResolvedValue({ data: { valueRanges: validValueRanges("2026-11-19") } });
    const { getMerchantDirectory } = await import("./get-merchant-directory");

    vi.setSystemTime(new Date("2026-11-19T15:59:59Z"));
    expect(await getMerchantDirectory()).toHaveLength(1);

    vi.setSystemTime(new Date("2026-11-19T16:00:00Z"));
    expect(await getMerchantDirectory()).toHaveLength(0);
  });

  describe("local development fixture", () => {
    it("returns the fake merchants without touching Google Sheets in next dev with MERCHANTS_FIXTURE=1", async () => {
      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("MERCHANTS_FIXTURE", "1");
      delete process.env.MERCHANTS_SHEET_ID;
      delete process.env.MERCHANTS_SERVICE_ACCOUNT_EMAIL;
      delete process.env.MERCHANTS_PRIVATE_KEY;

      const { getMerchantDirectory } = await import("./get-merchant-directory");
      const { DEV_MERCHANT_FIXTURE } = await import("./merchant-dev-fixture");

      expect(await getMerchantDirectory()).toBe(DEV_MERCHANT_FIXTURE);
      expect(batchGet).not.toHaveBeenCalled();
      expect(jwtOptions).not.toHaveBeenCalled();
    });

    it.each(["production", "test"])("ignores MERCHANTS_FIXTURE when NODE_ENV is %s", async (nodeEnv) => {
      vi.stubEnv("NODE_ENV", nodeEnv);
      vi.stubEnv("MERCHANTS_FIXTURE", "1");
      batchGet.mockResolvedValueOnce({ data: { valueRanges: validValueRanges() } });

      const { getMerchantDirectory } = await import("./get-merchant-directory");
      const listings = await getMerchantDirectory();

      expect(batchGet).toHaveBeenCalledTimes(1);
      expect(listings.map((listing) => listing.name.zh)).toEqual(["測試餐廳"]);
    });

    it.each([undefined, "0", "true", ""])("reads the sheet in next dev when MERCHANTS_FIXTURE is %j", async (flag) => {
      vi.stubEnv("NODE_ENV", "development");
      if (flag === undefined) delete process.env.MERCHANTS_FIXTURE;
      else vi.stubEnv("MERCHANTS_FIXTURE", flag);
      batchGet.mockResolvedValueOnce({ data: { valueRanges: validValueRanges() } });

      const { getMerchantDirectory } = await import("./get-merchant-directory");
      await getMerchantDirectory();

      expect(batchGet).toHaveBeenCalledTimes(1);
    });
  });
});
