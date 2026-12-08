import { describe, expect, it, vi } from "vitest";
import { displayText, parseCoordinatePair, parseLocation, parseMerchantDirectory, parseSheetDate, pickRandomMerchant, readMerchantSheet, searchMerchants, todayInTaipei, toPublishedListings, type MerchantDraft, type MerchantSheetRows } from "./merchants";

function sampleRows(): MerchantSheetRows {
  return {
    categories: [
      ["category_zh", "category_en"], ["分類", "分類英文名稱"], ["餐飲", "Dining"],
    ],
    eligibilities: [
      ["eligibility_zh", "eligibility_en"], ["適用對象", "適用對象_英文"], ["學生", "Students"],
    ],
    merchants: [
      ["mer_id", "gmaps_link", "name", "name_en", "category", "publish_status"],
      ["店家流水號", "地圖連結", "店家名稱_中文", "店家名稱_英文", "分類", "上架狀態"],
      [1, "https://maps.app.goo.gl/example", "花甲書店", "Flower Armor Books", "餐飲", true],
      [2, "javascript:alert(1)", "未上架商家", "", "餐飲", false],
    ],
    offers: [
      ["mer_id", "title", "title_en", "desc", "desc_en", "eligibility", "limitations", "limitations_en", "due_date", "publish_status"],
      ["店家流水號", "優惠標題_中文", "優惠標題_英文", "完整優惠內容_中文", "完整優惠內容_英文", "適用對象", "使用限制_中文", "使用限制_英文", "優惠到期日", "上架狀態"],
      [1, "學生定食85折", "15% off meals", "出示學生證", "Show student ID", "學生", "平日", "Weekdays", 46387, true],
      [1, "書籍9折", "", "購書優惠", "", "學生", "", "", null, true],
      [1, "過期優惠", "Expired", "不可用", "", "學生", "", "", "2026-01-01", true],
      [2, "未上架店家優惠", "", "不可用", "", "學生", "", "", null, true],
      [1, "未上架優惠", "", "不可用", "", "學生", "", "", null, false],
    ],
  };
}

describe("merchant sheet conversion", () => {
  it("reads optional latitude/longitude columns and leaves merchants without them off the map", () => {
    const rows = sampleRows();
    expect(parseMerchantDirectory(rows, "2026-11-20")[0].location).toBeNull();

    rows.merchants[0].push("latitude", "longitude");
    rows.merchants[1].push("緯度", "經度");
    rows.merchants[2].push(25.0170553, "121.5323589");
    expect(parseMerchantDirectory(rows, "2026-11-20")[0].location).toEqual({ lat: 25.0170553, lng: 121.5323589 });
  });

  it("prefers the one-cell coordinates column copied from Google Maps", () => {
    const rows = sampleRows();
    rows.merchants[0].push("coordinates", "latitude", "longitude");
    rows.merchants[1].push("座標", "緯度", "經度");
    rows.merchants[2].push("25.0170553, 121.5323589", 1, 1);
    expect(parseMerchantDirectory(rows, "2026-11-20")[0].location).toEqual({ lat: 25.0170553, lng: 121.5323589 });

    rows.merchants[2][6] = "";
    expect(parseMerchantDirectory(rows, "2026-11-20")[0].location).toEqual({ lat: 1, lng: 1 });
  });

  it("parses one-cell coordinate pairs, including full-width commas", () => {
    expect(parseCoordinatePair("25.0170553, 121.5323589")).toEqual({ lat: 25.0170553, lng: 121.5323589 });
    expect(parseCoordinatePair("25.0170553，121.5323589")).toEqual({ lat: 25.0170553, lng: 121.5323589 });
    expect(parseCoordinatePair("25.0170553")).toBeNull();
    expect(parseCoordinatePair("北緯25度, 東經121度")).toBeNull();
    expect(parseCoordinatePair(null)).toBeNull();
  });

  it("rejects blank, non-numeric, out-of-range, and 0,0 coordinates", () => {
    expect(parseLocation(25.01, 121.53)).toEqual({ lat: 25.01, lng: 121.53 });
    expect(parseLocation(" 25.01 ", "-121.5")).toEqual({ lat: 25.01, lng: -121.5 });
    expect(parseLocation("", 121.53)).toBeNull();
    expect(parseLocation(undefined, undefined)).toBeNull();
    expect(parseLocation("25.01, 121.53", 121.53)).toBeNull();
    expect(parseLocation(91, 121.53)).toBeNull();
    expect(parseLocation(25.01, 181)).toBeNull();
    expect(parseLocation(0, 0)).toBeNull();
    expect(parseLocation(Number.NaN, 121.53)).toBeNull();
  });

  it("joins by merchant ID, excludes unpublished and expired rows, and maps English values", () => {
    const listings = parseMerchantDirectory(sampleRows(), "2026-11-20");
    expect(listings).toHaveLength(1);
    expect(listings[0].offers).toHaveLength(2);
    expect(listings[0].category).toEqual({ zh: "餐飲", en: "Dining" });
    expect(listings[0].offers[0].eligibility).toEqual({ zh: "學生", en: "Students" });
    expect(listings[0].offers[0].dueDate).toBe("2026-12-31");
    expect(displayText(listings[0].offers[1].title, "en")).toBe("書籍9折");
  });

  it("rejects missing headers, duplicate IDs, orphaned offers, and invalid dates", () => {
    const rows = sampleRows();
    rows.merchants.push([1, "", "重複商家", "", "餐飲", true]);
    rows.offers.push([1, "錯誤日期", "", "無效", "", "學生", "", "", "2026-02-30", true]);
    rows.offers.push([999, "孤立優惠", "", "無效", "", "學生", "", "", null, true]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(parseMerchantDirectory(rows, "2026-11-20")).toHaveLength(1);
      expect(warn).toHaveBeenCalledTimes(3);
    } finally {
      warn.mockRestore();
    }
    rows.categories[0] = ["wrong", "category_en"];
    expect(() => parseMerchantDirectory(rows)).toThrow("category_zh");
  });

  it("keeps blank expiry as pending and accepts only safe Google Maps URLs", () => {
    const rows = sampleRows();
    rows.merchants[2][1] = "https://example.com/phishing";
    const [listing] = parseMerchantDirectory(rows, "2026-11-20");
    expect(listing.mapsUrl).toBeNull();
    expect(listing.offers[1].dueDate).toBeNull();
    expect(parseSheetDate("2026-02-30")).toBeUndefined();
    expect(parseSheetDate("not-a-date")).toBeUndefined();
    expect(parseSheetDate(0)).toBeUndefined();
    expect(parseSheetDate(46387.5)).toBeUndefined();
    expect(parseSheetDate("")).toBeNull();

    for (const validUrl of [
      "https://maps.google.com/?q=NTU",
      "https://www.google.com/maps/place/NTU",
    ]) {
      const validRows = sampleRows();
      validRows.merchants[2][1] = validUrl;
      expect(parseMerchantDirectory(validRows, "2026-11-20")[0].mapsUrl).toBe(validUrl);
    }

    for (const invalidUrl of [
      "http://maps.app.goo.gl/example",
      "https://www.google.com/search?q=NTU",
    ]) {
      const invalidRows = sampleRows();
      invalidRows.merchants[2][1] = invalidUrl;
      expect(parseMerchantDirectory(invalidRows, "2026-11-20")[0].mapsUrl).toBeNull();
    }
  });

  it("supports string publish statuses, dueDate equal to today, fallback labels, and excludes merchants with no active offers", () => {
    const rows = sampleRows();
    rows.merchants.push(
      [3, "", "臺大咖啡", "NTU Cafe", "自訂分類", "TRUE"],
      [4, "", "全部過期店家", "", "餐飲", "已上架"],
    );
    rows.offers.push(
      [3, "當日到期優惠", "", "今日仍可用", "", "教職員", "", "", "2026-11-20", "已上架"],
      [4, "昨日已過期", "", "不可用", "", "學生", "", "", "2026-11-19", "TRUE"],
    );

    const listings = parseMerchantDirectory(rows, "2026-11-20");
    expect(listings.map((item) => item.id)).toEqual(["1", "3"]);
    expect(listings[1].category).toEqual({ zh: "自訂分類", en: null });
    expect(listings[1].offers[0].eligibility).toEqual({ zh: "教職員", en: null });
    expect(listings[1].offers[0].dueDate).toBe("2026-11-20");
  });

  it("validates required headers across all sheets", () => {
    const missingEligibility = sampleRows();
    missingEligibility.eligibilities[0] = ["wrong", "eligibility_en"];
    expect(() => parseMerchantDirectory(missingEligibility)).toThrow("適用對象");

    const missingMerchant = sampleRows();
    missingMerchant.merchants[0] = ["mer_id", "gmaps_link", "name"];
    expect(() => parseMerchantDirectory(missingMerchant)).toThrow("優惠店家");

    const missingOffer = sampleRows();
    missingOffer.offers[0] = ["mer_id", "title"];
    expect(() => parseMerchantDirectory(missingOffer)).toThrow("優惠內容");
  });

  it("searches Chinese and English content with 台/臺, NFKC, multi-term, and category filtering", () => {
    const rows = sampleRows();
    rows.merchants.push([3, "", "臺大咖啡", "NTU Cafe", "飲品", "已上架"]);
    rows.offers.push([3, "台大限定買一送一", "BOGO", "憑證享優惠", "", "學生", "", "", null, true]);
    const listings = parseMerchantDirectory(rows, "2026-11-20");

    expect(searchMerchants(listings, "15% MEALS", "餐飲")).toHaveLength(1);
    expect(searchMerchants(listings, "１５％　ｍｅａｌｓ", "餐飲")).toHaveLength(1);
    expect(searchMerchants(listings, "台大 買一送一", null).map((item) => item.id)).toEqual(["3"]);
    expect(searchMerchants(listings, "臺大", "飲品").map((item) => item.id)).toEqual(["3"]);
    expect(searchMerchants(listings, "花甲 學生證", "餐飲").map((item) => item.id)).toEqual(["1"]);
    expect(searchMerchants(listings, "books", "書店")).toHaveLength(0);
  });

  it("uses the Taipei calendar day", () => {
    expect(todayInTaipei(new Date("2026-11-19T16:30:00Z"))).toBe("2026-11-20");
  });
});

describe("pickRandomMerchant", () => {
  const listing = (id: string) => ({ id, name: { zh: id, en: null }, category: null, mapsUrl: null, location: null, offers: [] });
  const listings = ["a", "b", "c"].map(listing);

  it("returns null when there is nothing to draw", () => {
    expect(pickRandomMerchant([])).toBeNull();
  });

  it("uses the random source to choose from the candidates", () => {
    expect(pickRandomMerchant(listings, null, () => 0)?.id).toBe("a");
    expect(pickRandomMerchant(listings, null, () => 0.5)?.id).toBe("b");
    expect(pickRandomMerchant(listings, null, () => 0.999999)?.id).toBe("c");
  });

  it("never repeats the previous merchant when another one is available", () => {
    for (const value of [0, 0.4, 0.8, 0.999999]) {
      expect(pickRandomMerchant(listings, "b", () => value)?.id).not.toBe("b");
    }
  });

  it("still returns the only merchant when it was also the previous draw", () => {
    expect(pickRandomMerchant([listing("a")], "a", () => 0.7)?.id).toBe("a");
  });
});

describe("readMerchantSheet", () => {
  it("keeps unpublished merchants, unpublished offers, and expired offers for the import", () => {
    const { merchants } = readMerchantSheet(sampleRows());
    expect(merchants.map((merchant) => [merchant.id, merchant.isPublished])).toEqual([["1", true], ["2", false]]);
    expect(merchants[0].offers.map((offer) => [offer.title.zh, offer.isPublished, offer.dueDate])).toEqual([
      ["學生定食85折", true, "2026-12-31"],
      ["書籍9折", true, null],
      ["過期優惠", true, "2026-01-01"],
      ["未上架優惠", false, null],
    ]);
    expect(merchants[1].offers.map((offer) => offer.title.zh)).toEqual(["未上架店家優惠"]);
    // Unsafe links are dropped even on unpublished rows.
    expect(merchants[1].mapsUrl).toBeNull();
  });

  it("lists every category and eligibility, including names used only by rows", () => {
    const rows = sampleRows();
    rows.merchants[3][4] = "飲品";
    rows.offers[5][5] = "研究生";
    const { categories, eligibilities } = readMerchantSheet(rows);
    expect(categories).toEqual([{ zh: "餐飲", en: "Dining" }, { zh: "飲品", en: null }]);
    expect(eligibilities).toEqual([{ zh: "學生", en: "Students" }, { zh: "研究生", en: null }]);
  });

  it("prefers the published row when an ID is duplicated by an unpublished row above it", () => {
    const rows = sampleRows();
    rows.merchants.splice(2, 0, [1, "", "舊的下架列", "", "餐飲", false]);
    const { merchants } = readMerchantSheet(rows);
    expect(merchants.find((merchant) => merchant.id === "1")).toMatchObject({ name: { zh: "花甲書店" }, isPublished: true });
  });
});

describe("toPublishedListings", () => {
  const offer = (id: string, overrides: Partial<MerchantDraft["offers"][number]> = {}): MerchantDraft["offers"][number] => ({
    id,
    title: { zh: id, en: null },
    description: { zh: "內容", en: null },
    eligibility: null,
    limitations: null,
    dueDate: null,
    isPublished: true,
    ...overrides,
  });
  const draft = (id: string, overrides: Partial<MerchantDraft> = {}): MerchantDraft => ({
    id,
    name: { zh: id, en: null },
    category: null,
    mapsUrl: null,
    location: null,
    isPublished: true,
    offers: [offer(`${id}-a`)],
    ...overrides,
  });

  it("keeps published merchants with an active offer and strips the publish flags", () => {
    const [listing] = toPublishedListings([draft("m1")], "2026-11-20");
    expect(listing).not.toHaveProperty("isPublished");
    expect(listing.offers[0]).not.toHaveProperty("isPublished");
  });

  it("applies publish status and the Taipei expiry date, showing offers through their due date", () => {
    const listings = toPublishedListings([
      draft("hidden", { isPublished: false }),
      draft("no-offers", { offers: [] }),
      draft("all-hidden", { offers: [offer("x", { isPublished: false })] }),
      draft("expired", { offers: [offer("y", { dueDate: "2026-11-19" })] }),
      draft("mixed", { offers: [offer("today", { dueDate: "2026-11-20" }), offer("old", { dueDate: "2026-11-01" }), offer("off", { isPublished: false })] }),
    ], "2026-11-20");
    expect(listings.map((listing) => [listing.id, listing.offers.map((item) => item.id)])).toEqual([["mixed", ["today"]]]);
  });
});
