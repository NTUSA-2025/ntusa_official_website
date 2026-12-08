import { logger } from "./logger";

export interface LocalizedText {
  zh: string;
  en: string | null;
}

export interface MerchantOffer {
  id: string;
  title: LocalizedText;
  description: LocalizedText;
  eligibility: LocalizedText | null;
  limitations: LocalizedText | null;
  dueDate: string | null;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export interface MerchantListing {
  id: string;
  name: LocalizedText;
  category: LocalizedText | null;
  mapsUrl: string | null;
  /** From the sheet (coordinates, or latitude/longitude) or the maps link; null keeps the merchant off the map. */
  location: LatLng | null;
  offers: MerchantOffer[];
}

export interface MerchantSheetRows {
  categories: unknown[][];
  eligibilities: unknown[][];
  merchants: unknown[][];
  offers: unknown[][];
}

function cellText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function rowId(value: unknown): string | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const number = Number(value.trim());
    return Number.isSafeInteger(number) && number > 0 ? String(number) : null;
  }
  return null;
}

function isPublished(value: unknown): boolean {
  return value === true || value === "TRUE" || value === "已上架";
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseSheetDate(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    const date = new Date(Date.UTC(1899, 11, 30) + value * 86_400_000);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10);
  }
  const text = cellText(value);
  return isValidIsoDate(text) ? text : undefined;
}

export function todayInTaipei(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function safeMapsUrl(value: unknown): string | null {
  const text = cellText(value);
  if (!text) return null;
  try {
    const url = new URL(text);
    const hostname = url.hostname.toLowerCase();
    if (url.protocol !== "https:") return null;
    if (hostname !== "maps.app.goo.gl" && hostname !== "maps.google.com" && !(hostname === "www.google.com" && url.pathname.startsWith("/maps"))) return null;
    return url.href;
  } catch {
    return null;
  }
}

function coordinate(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = cellText(value);
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

/** Coordinates are supplied by the PR department; invalid or missing values are never guessed. */
export function parseLocation(latitude: unknown, longitude: unknown): LatLng | null {
  const lat = coordinate(latitude);
  const lng = coordinate(longitude);
  if (lat === null || lng === null) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  // 0,0 is almost always a blank cell coerced to a number, not a real place.
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

/** One-cell form copied from Google Maps (right-click a pin): 「25.0170553, 121.5323589」. */
export function parseCoordinatePair(value: unknown): LatLng | null {
  const parts = cellText(value).normalize("NFKC").split(",").map((part) => part.trim());
  return parts.length === 2 ? parseLocation(parts[0], parts[1]) : null;
}

function records(rows: unknown[][], required: string[], sheetName: string): Record<string, unknown>[] {
  const header = rows[0]?.map(cellText) ?? [];
  for (const name of required) {
    if (!header.includes(name)) throw new Error(`特約商家資料表「${sheetName}」缺少 ${name} 欄位`);
  }
  // The exported template uses row 1 for machine names and row 2 for Chinese guidance.
  return rows.slice(2).map((row) => Object.fromEntries(header.map((name, index) => [name, row[index]])));
}

function localized(zh: unknown, en: unknown): LocalizedText | null {
  const primary = cellText(zh);
  return primary ? { zh: primary, en: cellText(en) || null } : null;
}

export function displayText(value: LocalizedText, locale: string): string {
  return locale === "en" ? value.en || value.zh : value.zh;
}

/** A merchant as stored, before the public rules (published, not expired, has an offer) are applied. */
export interface MerchantDraft extends Omit<MerchantListing, "offers"> {
  isPublished: boolean;
  offers: (MerchantOffer & { isPublished: boolean })[];
}

export interface MerchantSheetContents {
  categories: LocalizedText[];
  eligibilities: LocalizedText[];
  merchants: MerchantDraft[];
}

/**
 * Reads every valid row of the workbook, published or not, including expired offers.
 * Used to import the sheet into the database; parseMerchantDirectory adds the public rules.
 */
export function readMerchantSheet(rows: MerchantSheetRows): MerchantSheetContents {
  const categoryNames = new Map<string, LocalizedText>();
  for (const row of records(rows.categories, ["category_zh", "category_en"], "分類")) {
    const value = localized(row.category_zh, row.category_en);
    if (value) categoryNames.set(value.zh, value);
  }

  const eligibilityNames = new Map<string, LocalizedText>();
  for (const row of records(rows.eligibilities, ["eligibility_zh", "eligibility_en"], "適用對象")) {
    const value = localized(row.eligibility_zh, row.eligibility_en);
    if (value) eligibilityNames.set(value.zh, value);
  }

  const merchants = new Map<string, MerchantDraft>();
  const merchantRows = records(rows.merchants, ["mer_id", "gmaps_link", "name", "name_en", "category", "publish_status"], "優惠店家")
    .map((row, index) => ({ row, sheetRow: index + 3, published: isPublished(row.publish_status) }));
  const knownMerchantIds = new Set(merchantRows.filter(({ row }) => cellText(row.name)).map(({ row }) => rowId(row.mer_id)).filter((id): id is string => Boolean(id)));
  // Published rows first, so an unpublished duplicate never hides the published merchant.
  const ordered = [...merchantRows.filter((item) => item.published), ...merchantRows.filter((item) => !item.published)];
  for (const { row, sheetRow, published } of ordered) {
    const id = rowId(row.mer_id);
    const name = localized(row.name, row.name_en);
    if (!id || !name || merchants.has(id)) {
      if (published) logger.warn("merchants.row_skipped", { sheet: "優惠店家", row: sheetRow, reason: "invalid_or_duplicate_merchant", merchantId: id });
      continue;
    }
    const category = cellText(row.category);
    merchants.set(id, {
      id,
      name,
      category: category ? categoryNames.get(category) ?? { zh: category, en: null } : null,
      mapsUrl: safeMapsUrl(row.gmaps_link),
      // Sheet coordinates win; a blank cell falls back to the Google Maps link (lib/merchant-locations.ts).
      location: parseCoordinatePair(row.coordinates) ?? parseLocation(row.latitude, row.longitude),
      isPublished: published,
      offers: [],
    });
  }
  // Keep the sheet's row order for the merchant list.
  const merchantOrder = new Map<string, number>();
  merchantRows.forEach(({ row }, index) => {
    const id = rowId(row.mer_id);
    if (id && !merchantOrder.has(id)) merchantOrder.set(id, index);
  });

  const offerRows = records(rows.offers, ["mer_id", "title", "title_en", "desc", "desc_en", "eligibility", "limitations", "limitations_en", "due_date", "publish_status"], "優惠內容");
  offerRows.forEach((row, index) => {
    const published = isPublished(row.publish_status);
    const id = rowId(row.mer_id);
    const merchant = id ? merchants.get(id) : undefined;
    const title = localized(row.title, row.title_en);
    const description = localized(row.desc, row.desc_en);
    const dueDate = parseSheetDate(row.due_date);
    if (id && knownMerchantIds.has(id) && !merchant) return;
    if (!merchant || !title || !description || dueDate === undefined) {
      if (published && (!merchant || merchant.isPublished)) {
        logger.warn("merchants.row_skipped", { sheet: "優惠內容", row: index + 3, reason: "invalid_or_orphaned_offer", merchantId: id });
      }
      return;
    }
    const eligibility = cellText(row.eligibility);
    merchant.offers.push({
      id: `${id}:${index + 3}`,
      title,
      description,
      eligibility: eligibility ? eligibilityNames.get(eligibility) ?? { zh: eligibility, en: null } : null,
      limitations: localized(row.limitations, row.limitations_en),
      dueDate,
      isPublished: published,
    });
  });

  const drafts = [...merchants.values()].sort((a, b) => (merchantOrder.get(a.id) ?? 0) - (merchantOrder.get(b.id) ?? 0));
  const unique = (values: LocalizedText[]) => [...new Map(values.map((value) => [value.zh, value])).values()];
  return {
    categories: unique([...categoryNames.values(), ...drafts.flatMap((merchant) => merchant.category ? [merchant.category] : [])]),
    eligibilities: unique([...eligibilityNames.values(), ...drafts.flatMap((merchant) => merchant.offers.flatMap((offer) => offer.eligibility ? [offer.eligibility] : []))]),
    merchants: drafts,
  };
}

/** The public rules: published merchants with at least one published offer that has not expired (Taipei date). */
export function toPublishedListings(drafts: MerchantDraft[], today = todayInTaipei()): MerchantListing[] {
  return drafts.flatMap(({ isPublished: merchantPublished, offers, ...merchant }) => {
    if (!merchantPublished) return [];
    const active = offers
      .filter((offer) => offer.isPublished && (!offer.dueDate || offer.dueDate >= today))
      .map(({ id, title, description, eligibility, limitations, dueDate }) => ({ id, title, description, eligibility, limitations, dueDate }));
    return active.length > 0 ? [{ ...merchant, offers: active }] : [];
  });
}

export function parseMerchantDirectory(rows: MerchantSheetRows, today = todayInTaipei()): MerchantListing[] {
  return toPublishedListings(readMerchantSheet(rows).merchants, today);
}

function normalizeSearch(value: string): string {
  return value.normalize("NFKC").toLowerCase().replaceAll("台", "臺");
}

export function searchMerchants(listings: MerchantListing[], query: string, category: string | null): MerchantListing[] {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  return listings.filter((listing) => {
    if (category && listing.category?.zh !== category) return false;
    const text = normalizeSearch([
      listing.name.zh, listing.name.en, listing.category?.zh, listing.category?.en,
      ...listing.offers.flatMap((offer) => [
        offer.title.zh, offer.title.en, offer.description.zh, offer.description.en,
        offer.eligibility?.zh, offer.eligibility?.en,
      ]),
    ].filter(Boolean).join("\n"));
    return terms.every((term) => text.includes(term));
  });
}

/**
 * Picks one merchant at random for the random pick button. When more than one candidate exists,
 * the previously drawn merchant is skipped so a redraw always shows something new.
 */
export function pickRandomMerchant(
  listings: MerchantListing[],
  previousId: string | null = null,
  random: () => number = Math.random,
): MerchantListing | null {
  const pool = listings.length > 1 ? listings.filter((listing) => listing.id !== previousId) : listings;
  if (pool.length === 0) return null;
  return pool[Math.min(Math.floor(random() * pool.length), pool.length - 1)];
}
