import type { Session } from "next-auth";
import { isValidIsoDate, parseCoordinatePair, safeMapsUrl, type LocalizedText, type MerchantDraft } from "./merchants";

/** The PR department runs the partner merchant programme; the IT department maintains the site. */
const MERCHANT_MANAGER_DEPARTMENTS = new Set(["公關部", "資訊部"]);

export function isMerchantManager(session: Session | null): boolean {
  const user = session?.user;
  return Boolean(user?.email && user.department && MERCHANT_MANAGER_DEPARTMENTS.has(user.department));
}

/** A form value the editor must fix; `field` names the input and `code` is a merchantAdmin.errors message key. */
export class MerchantFormError extends Error {
  constructor(readonly field: string, readonly code: "required" | "tooLong" | "invalid" | "duplicate") {
    super(`${field}:${code}`);
  }
}

function value(form: FormData, field: string): string {
  const raw = form.get(field);
  return typeof raw === "string" ? raw.normalize("NFC").trim() : "";
}

function requiredText(form: FormData, field: string, maxLength: number): string {
  const text = value(form, field);
  if (!text) throw new MerchantFormError(field, "required");
  if (text.length > maxLength) throw new MerchantFormError(field, "tooLong");
  return text;
}

function optionalText(form: FormData, field: string, maxLength: number): string | null {
  const text = value(form, field);
  if (text.length > maxLength) throw new MerchantFormError(field, "tooLong");
  return text || null;
}

function optionalId(form: FormData, field: string): string | null {
  const text = value(form, field);
  if (text.length > 64) throw new MerchantFormError(field, "invalid");
  return text || null;
}

function checkbox(form: FormData, field: string): boolean {
  return form.get(field) === "on";
}

function sortOrder(form: FormData): number {
  const text = value(form, "sortOrder");
  if (!text) return 0;
  if (!/^\d{1,4}$/.test(text)) throw new MerchantFormError("sortOrder", "invalid");
  return Number(text);
}

export const NAME_MAX = 120;
export const TEXT_MAX = 4000;
export const OPTION_MAX = 60;

export function parseMerchantForm(form: FormData) {
  const mapsText = value(form, "mapsUrl");
  const mapsUrl = mapsText ? safeMapsUrl(mapsText) : null;
  if (mapsText && !mapsUrl) throw new MerchantFormError("mapsUrl", "invalid");

  const coordinatesText = value(form, "coordinates");
  const location = coordinatesText ? parseCoordinatePair(coordinatesText) : null;
  if (coordinatesText && !location) throw new MerchantFormError("coordinates", "invalid");

  return {
    nameZh: requiredText(form, "nameZh", NAME_MAX),
    nameEn: optionalText(form, "nameEn", NAME_MAX),
    categoryId: optionalId(form, "categoryId"),
    mapsUrl,
    latitude: location?.lat ?? null,
    longitude: location?.lng ?? null,
    isPublished: checkbox(form, "isPublished"),
  };
}

export function parseOfferForm(form: FormData) {
  const dueText = value(form, "dueDate");
  if (dueText && !isValidIsoDate(dueText)) throw new MerchantFormError("dueDate", "invalid");

  return {
    titleZh: requiredText(form, "titleZh", NAME_MAX),
    titleEn: optionalText(form, "titleEn", NAME_MAX),
    descriptionZh: requiredText(form, "descriptionZh", TEXT_MAX),
    descriptionEn: optionalText(form, "descriptionEn", TEXT_MAX),
    eligibilityId: optionalId(form, "eligibilityId"),
    limitationsZh: optionalText(form, "limitationsZh", TEXT_MAX),
    limitationsEn: optionalText(form, "limitationsEn", TEXT_MAX),
    // Stored as a DATE column; midnight UTC keeps the calendar day intact.
    dueDate: dueText ? new Date(`${dueText}T00:00:00.000Z`) : null,
    isPublished: checkbox(form, "isPublished"),
    sortOrder: sortOrder(form),
  };
}

export function parseOptionForm(form: FormData) {
  return {
    nameZh: requiredText(form, "nameZh", OPTION_MAX),
    nameEn: optionalText(form, "nameEn", OPTION_MAX),
    sortOrder: sortOrder(form),
  };
}

/** "25.0170553, 121.5323589", the form the coordinates field accepts, or "" when unset. */
export function formatCoordinates(latitude: number | null, longitude: number | null): string {
  return latitude === null || longitude === null ? "" : `${latitude}, ${longitude}`;
}

/** YYYY-MM-DD for a DATE column value. */
export function formatDateOnly(date: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : "";
}

interface NamedRecord {
  nameZh: string;
  nameEn: string | null;
}

export interface MerchantRecord {
  number: number;
  nameZh: string;
  nameEn: string | null;
  mapsUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  isPublished: boolean;
  category: NamedRecord | null;
  offers: {
    id: string;
    titleZh: string;
    titleEn: string | null;
    descriptionZh: string;
    descriptionEn: string | null;
    limitationsZh: string | null;
    limitationsEn: string | null;
    dueDate: Date | null;
    isPublished: boolean;
    eligibility: NamedRecord | null;
  }[];
}

function named(record: NamedRecord | null): LocalizedText | null {
  return record ? { zh: record.nameZh, en: record.nameEn } : null;
}

/** Database rows → the shape the public rules (toPublishedListings) work on. Public ids stay the merchant number. */
export function toMerchantDraft(record: MerchantRecord): MerchantDraft {
  const location = record.latitude === null || record.longitude === null ? null : parseCoordinatePair(`${record.latitude},${record.longitude}`);
  return {
    id: String(record.number),
    name: { zh: record.nameZh, en: record.nameEn },
    category: named(record.category),
    mapsUrl: record.mapsUrl,
    location,
    isPublished: record.isPublished,
    offers: record.offers.map((offer) => ({
      id: offer.id,
      title: { zh: offer.titleZh, en: offer.titleEn },
      description: { zh: offer.descriptionZh, en: offer.descriptionEn },
      eligibility: named(offer.eligibility),
      limitations: offer.limitationsZh ? { zh: offer.limitationsZh, en: offer.limitationsEn } : null,
      dueDate: offer.dueDate ? formatDateOnly(offer.dueDate) : null,
      isPublished: offer.isPublished,
    })),
  };
}

/** JSON-safe snapshot for the audit log. */
export function auditSnapshot(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as object;
}

/** Prisma "table/column does not exist": the migration has not been applied in this environment yet. */
export function isMerchantTableMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error.code === "P2021" || error.code === "P2022");
}
