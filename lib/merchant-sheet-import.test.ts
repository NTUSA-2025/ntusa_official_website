import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MerchantSheetContents } from "./merchants";

const { batchGet, jwtOptions, tx, transaction } = vi.hoisted(() => {
  const tx = {
    $executeRawUnsafe: vi.fn(),
    merchant: { count: vi.fn(), create: vi.fn() },
    merchantCategory: { upsert: vi.fn() },
    merchantEligibility: { upsert: vi.fn() },
    merchantAuditLog: { create: vi.fn() },
  };
  return {
    batchGet: vi.fn(),
    jwtOptions: vi.fn(),
    tx,
    transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("./prisma", () => ({ default: { $transaction: transaction } }));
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

const { fetchMerchantSheetRows, importMerchantSheet, importMerchantSheetFromGoogle, isMerchantSheetConfigured, MerchantImportError } = await import("./merchant-sheet-import");

function sheetValueRanges() {
  return [
    { values: [["category_zh", "category_en"], ["分類", "英文"], ["餐飲", "Dining"], ["書店", "Books"]] },
    { values: [["eligibility_zh", "eligibility_en"], ["對象", "英文"], ["學生", "Students"]] },
    {
      values: [
        ["mer_id", "gmaps_link", "name", "name_en", "category", "publish_status", "coordinates"],
        ["編號", "地圖", "店名", "英文", "分類", "狀態", "座標"],
        [7, "https://maps.app.goo.gl/test", "測試餐廳", "Test Bistro", "餐飲", true, "25.0170553, 121.5323589"],
        [3, "", "下架書店", "", "書店", false, ""],
      ],
    },
    {
      values: [
        ["mer_id", "title", "title_en", "desc", "desc_en", "eligibility", "limitations", "limitations_en", "due_date", "publish_status"],
        ["編號", "標題", "英文", "內容", "英文", "對象", "限制", "英文", "到期", "狀態"],
        [7, "9折優惠", "10% off", "出示學生證", "Show ID", "學生", "平日", "Weekdays", "2026-01-01", true],
        [3, "購書85折", "", "限中文書", "", "研究生", "", "", null, false],
      ],
    },
  ];
}

const contents: MerchantSheetContents = {
  categories: [{ zh: "餐飲", en: "Dining" }],
  eligibilities: [{ zh: "學生", en: "Students" }],
  merchants: [
    {
      id: "7",
      name: { zh: "測試餐廳", en: "Test Bistro" },
      category: { zh: "餐飲", en: "Dining" },
      mapsUrl: "https://maps.app.goo.gl/test",
      location: { lat: 25.0170553, lng: 121.5323589 },
      isPublished: true,
      offers: [
        {
          id: "7:3",
          title: { zh: "9折優惠", en: "10% off" },
          description: { zh: "出示學生證", en: "Show ID" },
          eligibility: { zh: "學生", en: "Students" },
          limitations: { zh: "平日", en: "Weekdays" },
          dueDate: "2026-01-01",
          isPublished: true,
        },
      ],
    },
  ],
};

describe("merchant sheet import", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.MERCHANTS_SHEET_ID = "sheet-123";
    process.env.MERCHANTS_SERVICE_ACCOUNT_EMAIL = "sheets@example.iam.gserviceaccount.com";
    process.env.MERCHANTS_PRIVATE_KEY = '"-----BEGIN PRIVATE KEY-----\\nKEY\\n-----END PRIVATE KEY-----"';
    tx.merchant.count.mockResolvedValue(0);
    tx.merchantCategory.upsert.mockImplementation(async ({ create }: { create: { nameZh: string } }) => ({ id: `cat-${create.nameZh}` }));
    tx.merchantEligibility.upsert.mockImplementation(async ({ create }: { create: { nameZh: string } }) => ({ id: `elig-${create.nameZh}` }));
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe("fetchMerchantSheetRows", () => {
    it("reports whether the sheet credentials are configured", () => {
      expect(isMerchantSheetConfigured()).toBe(true);
      delete process.env.MERCHANTS_PRIVATE_KEY;
      expect(isMerchantSheetConfigured()).toBe(false);
    });

    it("refuses to run without credentials", async () => {
      delete process.env.MERCHANTS_SHEET_ID;
      await expect(fetchMerchantSheetRows()).rejects.toMatchObject({ code: "notConfigured" });
      expect(batchGet).not.toHaveBeenCalled();
    });

    it("normalizes quoted private keys and requests unformatted values with read-only scope", async () => {
      batchGet.mockResolvedValueOnce({ data: { valueRanges: sheetValueRanges() } });
      const rows = await fetchMerchantSheetRows();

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
      expect(rows.merchants).toHaveLength(4);
    });

    it("rejects a workbook missing tabs", async () => {
      batchGet.mockResolvedValueOnce({ data: { valueRanges: [{ values: [] }] } });
      await expect(fetchMerchantSheetRows()).rejects.toMatchObject({ code: "missingTabs" });
    });
  });

  describe("importMerchantSheet", () => {
    it("refuses to import once any merchant exists, without writing anything", async () => {
      tx.merchant.count.mockResolvedValueOnce(1);
      const error = await importMerchantSheet(contents, "pr@example.com").catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(MerchantImportError);
      expect(error).toMatchObject({ code: "notEmpty" });
      expect(tx.merchantCategory.upsert).not.toHaveBeenCalled();
      expect(tx.merchant.create).not.toHaveBeenCalled();
      expect(tx.merchantAuditLog.create).not.toHaveBeenCalled();
    });

    it("takes a lock before checking that the database is empty", async () => {
      await importMerchantSheet(contents, "pr@example.com");
      const lockCall = tx.$executeRawUnsafe.mock.invocationCallOrder[0];
      expect(tx.$executeRawUnsafe.mock.calls[0][0]).toContain("pg_advisory_xact_lock");
      expect(lockCall).toBeLessThan(tx.merchant.count.mock.invocationCallOrder[0]);
    });

    it("keeps the sheet's merchant number, links options, and stores dates as calendar days", async () => {
      const summary = await importMerchantSheet(contents, "pr@example.com");

      expect(tx.merchantCategory.upsert).toHaveBeenCalledWith({
        where: { nameZh: "餐飲" },
        create: { nameZh: "餐飲", nameEn: "Dining", sortOrder: 0 },
        update: {},
      });
      expect(tx.merchant.create).toHaveBeenCalledWith({
        data: {
          number: 7,
          nameZh: "測試餐廳",
          nameEn: "Test Bistro",
          categoryId: "cat-餐飲",
          mapsUrl: "https://maps.app.goo.gl/test",
          latitude: 25.0170553,
          longitude: 121.5323589,
          isPublished: true,
          createdBy: "pr@example.com",
          updatedBy: "pr@example.com",
          offers: {
            create: [
              {
                titleZh: "9折優惠",
                titleEn: "10% off",
                descriptionZh: "出示學生證",
                descriptionEn: "Show ID",
                eligibilityId: "elig-學生",
                limitationsZh: "平日",
                limitationsEn: "Weekdays",
                dueDate: new Date("2026-01-01T00:00:00.000Z"),
                isPublished: true,
                sortOrder: 0,
                createdBy: "pr@example.com",
                updatedBy: "pr@example.com",
              },
            ],
          },
        },
      });
      expect(summary).toEqual({ categories: 1, eligibilities: 1, merchants: 1, offers: 1 });
    });

    it("moves the merchant number sequence past imported numbers and records an audit entry", async () => {
      await importMerchantSheet(contents, "pr@example.com");

      expect(tx.$executeRawUnsafe.mock.calls.some(([sql]) => String(sql).includes("setval(pg_get_serial_sequence('\"Merchant\"', 'number')"))).toBe(true);
      expect(tx.merchantAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ actor: "pr@example.com", action: "IMPORT_SHEET", targetType: "MERCHANT_DIRECTORY" }),
      });
    });

    it("imports unpublished merchants, unpublished and expired offers, and options only used by rows", async () => {
      batchGet.mockResolvedValueOnce({ data: { valueRanges: sheetValueRanges() } });
      const summary = await importMerchantSheetFromGoogle("pr@example.com");

      expect(summary).toEqual({ categories: 2, eligibilities: 2, merchants: 2, offers: 2 });
      const created = tx.merchant.create.mock.calls.map(([args]) => args.data);
      expect(created.map((data) => [data.number, data.isPublished])).toEqual([[7, true], [3, false]]);
      expect(created[0].offers.create[0].dueDate).toEqual(new Date("2026-01-01T00:00:00.000Z"));
      expect(created[1].offers.create[0]).toMatchObject({ isPublished: false, eligibilityId: "elig-研究生" });
    });
  });
});
