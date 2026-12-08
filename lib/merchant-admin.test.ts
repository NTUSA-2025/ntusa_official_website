import type { Session } from "next-auth";
import { describe, expect, it } from "vitest";
import {
  formatCoordinates,
  formatDateOnly,
  isMerchantManager,
  isMerchantTableMissing,
  MerchantFormError,
  parseMerchantForm,
  parseOfferForm,
  parseOptionForm,
  toMerchantDraft,
  type MerchantRecord,
} from "./merchant-admin";

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

function session(department: string | null, email: string | null = "member@ntusa.ntu.edu.tw"): Session {
  return { user: { email, department, role: "admin" }, expires: "2099-01-01" } as Session;
}

function formError(run: () => unknown): MerchantFormError {
  try {
    run();
  } catch (error) {
    if (error instanceof MerchantFormError) return error;
    throw error;
  }
  throw new Error("expected a MerchantFormError");
}

describe("isMerchantManager", () => {
  it("allows the PR and IT departments", () => {
    expect(isMerchantManager(session("公關部"))).toBe(true);
    expect(isMerchantManager(session("資訊部"))).toBe(true);
  });

  it("rejects other departments, signed-out users, and sessions without an email", () => {
    expect(isMerchantManager(session("學權部"))).toBe(false);
    expect(isMerchantManager(session(null))).toBe(false);
    expect(isMerchantManager(session("公關部", null))).toBe(false);
    expect(isMerchantManager(null)).toBe(false);
  });
});

describe("parseMerchantForm", () => {
  it("trims values, turns blanks into null, and reads the publish checkbox", () => {
    expect(parseMerchantForm(form({ nameZh: "  公館牛肉麵 ", nameEn: " ", categoryId: "", mapsUrl: "", coordinates: "", isPublished: "on" }))).toEqual({
      nameZh: "公館牛肉麵",
      nameEn: null,
      categoryId: null,
      mapsUrl: null,
      latitude: null,
      longitude: null,
      isPublished: true,
    });
    expect(parseMerchantForm(form({ nameZh: "店" })).isPublished).toBe(false);
  });

  it("accepts Google Maps links and coordinates pasted from Google Maps, including full-width commas", () => {
    const input = parseMerchantForm(form({ nameZh: "店", mapsUrl: "https://maps.app.goo.gl/abc", coordinates: "25.0170553，121.5323589", categoryId: "cat1" }));
    expect(input).toMatchObject({ mapsUrl: "https://maps.app.goo.gl/abc", latitude: 25.0170553, longitude: 121.5323589, categoryId: "cat1" });
  });

  it("names the field that needs fixing", () => {
    expect(formError(() => parseMerchantForm(form({ nameZh: " " })))).toMatchObject({ field: "nameZh", code: "required" });
    expect(formError(() => parseMerchantForm(form({ nameZh: "店".repeat(121) })))).toMatchObject({ field: "nameZh", code: "tooLong" });
    expect(formError(() => parseMerchantForm(form({ nameZh: "店", mapsUrl: "https://evil.example/maps" })))).toMatchObject({ field: "mapsUrl", code: "invalid" });
    expect(formError(() => parseMerchantForm(form({ nameZh: "店", mapsUrl: "javascript:alert(1)" })))).toMatchObject({ field: "mapsUrl", code: "invalid" });
    expect(formError(() => parseMerchantForm(form({ nameZh: "店", coordinates: "0, 0" })))).toMatchObject({ field: "coordinates", code: "invalid" });
    expect(formError(() => parseMerchantForm(form({ nameZh: "店", coordinates: "台大" })))).toMatchObject({ field: "coordinates", code: "invalid" });
  });
});

describe("parseOfferForm", () => {
  const valid = { titleZh: "9折", descriptionZh: "出示學生證" };

  it("stores due dates as UTC midnight so the calendar day is kept", () => {
    const input = parseOfferForm(form({ ...valid, dueDate: "2026-12-31", isPublished: "on", sortOrder: "3", eligibilityId: "e1" }));
    expect(input).toMatchObject({ titleZh: "9折", descriptionZh: "出示學生證", isPublished: true, sortOrder: 3, eligibilityId: "e1" });
    expect(input.dueDate?.toISOString()).toBe("2026-12-31T00:00:00.000Z");
  });

  it("defaults optional fields", () => {
    expect(parseOfferForm(form(valid))).toMatchObject({
      titleEn: null, descriptionEn: null, eligibilityId: null, limitationsZh: null, limitationsEn: null, dueDate: null, isPublished: false, sortOrder: 0,
    });
  });

  it("rejects missing text, impossible dates, and bad sort orders", () => {
    expect(formError(() => parseOfferForm(form({ titleZh: "9折" })))).toMatchObject({ field: "descriptionZh", code: "required" });
    expect(formError(() => parseOfferForm(form({ ...valid, dueDate: "2026-02-30" })))).toMatchObject({ field: "dueDate", code: "invalid" });
    expect(formError(() => parseOfferForm(form({ ...valid, sortOrder: "-1" })))).toMatchObject({ field: "sortOrder", code: "invalid" });
    expect(formError(() => parseOfferForm(form({ ...valid, sortOrder: "1.5" })))).toMatchObject({ field: "sortOrder", code: "invalid" });
    expect(formError(() => parseOfferForm(form({ ...valid, descriptionZh: "字".repeat(4001) })))).toMatchObject({ field: "descriptionZh", code: "tooLong" });
  });
});

describe("parseOptionForm", () => {
  it("reads a category or eligibility name", () => {
    expect(parseOptionForm(form({ nameZh: " 餐飲 ", nameEn: "Food", sortOrder: "2" }))).toEqual({ nameZh: "餐飲", nameEn: "Food", sortOrder: 2 });
    expect(formError(() => parseOptionForm(form({ nameZh: "" })))).toMatchObject({ field: "nameZh", code: "required" });
  });
});

describe("formatting helpers", () => {
  it("formats coordinates and date-only values for form inputs", () => {
    expect(formatCoordinates(25.01, 121.53)).toBe("25.01, 121.53");
    expect(formatCoordinates(null, 121.53)).toBe("");
    expect(formatDateOnly(new Date("2026-12-31T00:00:00.000Z"))).toBe("2026-12-31");
    expect(formatDateOnly(null)).toBe("");
  });

  it("round-trips formatted coordinates through the merchant form", () => {
    const text = formatCoordinates(25.0170553, 121.5323589);
    expect(parseMerchantForm(form({ nameZh: "店", coordinates: text }))).toMatchObject({ latitude: 25.0170553, longitude: 121.5323589 });
  });
});

describe("toMerchantDraft", () => {
  const record: MerchantRecord = {
    number: 42,
    nameZh: "測試店",
    nameEn: null,
    mapsUrl: null,
    latitude: 25.01,
    longitude: 121.53,
    isPublished: false,
    category: null,
    offers: [
      {
        id: "o1",
        titleZh: "優惠",
        titleEn: null,
        descriptionZh: "內容",
        descriptionEn: null,
        limitationsZh: null,
        limitationsEn: "English only",
        dueDate: new Date("2026-12-31T00:00:00.000Z"),
        isPublished: true,
        eligibility: null,
      },
    ],
  };

  it("keeps the merchant number as the public id and converts dates to Taipei calendar strings", () => {
    const draft = toMerchantDraft(record);
    expect(draft).toMatchObject({ id: "42", name: { zh: "測試店", en: null }, category: null, location: { lat: 25.01, lng: 121.53 }, isPublished: false });
    expect(draft.offers[0]).toMatchObject({ id: "o1", dueDate: "2026-12-31", eligibility: null, isPublished: true });
  });

  it("drops English-only restrictions, since the Chinese text is the primary value", () => {
    expect(toMerchantDraft(record).offers[0].limitations).toBeNull();
  });
});

describe("isMerchantTableMissing", () => {
  it("recognizes Prisma's missing table and column errors", () => {
    expect(isMerchantTableMissing({ code: "P2021" })).toBe(true);
    expect(isMerchantTableMissing({ code: "P2022" })).toBe(true);
    expect(isMerchantTableMissing({ code: "P2002" })).toBe(false);
    expect(isMerchantTableMissing(new Error("boom"))).toBe(false);
  });
});
