// Pure helpers for `npm run merchants:coords`. Kept separate from the CLI so they can be unit tested.

const ALLOWED_HOSTS = new Set(["maps.app.goo.gl", "goo.gl", "maps.google.com", "www.google.com", "google.com"]);
const MAX_REDIRECTS = 5;

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** @returns {URL | null} */
function allowedMapsUrl(value) {
  try {
    const url = new URL(String(value).trim());
    if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname.toLowerCase())) return null;
    return url;
  } catch {
    return null;
  }
}

/**
 * Reads the place pin from a full Google Maps place URL (`…!3d<lat>!4d<lng>…`).
 * The `@lat,lng,zoom` part is deliberately ignored: it is the map viewport, not the store.
 * @param {string} url
 * @returns {{ lat: number, lng: number } | null}
 */
export function extractPinCoordinates(url) {
  const match = safeDecode(url).match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

/**
 * Phone-shared links resolve to `maps.google.com/?q=<address>`; the address helps a person find the store.
 * @param {string} url
 * @returns {string | null}
 */
export function extractAddress(url) {
  const parsed = allowedMapsUrl(url);
  const query = parsed?.searchParams.get("q")?.trim();
  return query || null;
}

/**
 * Follows a Google Maps share link's redirects (without downloading pages) until coordinates appear.
 * @param {string} link
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ status: "found", lat: number, lng: number, finalUrl: string }
 *   | { status: "manual", reason: "no_coordinates", address: string | null, finalUrl: string }
 *   | { status: "manual", reason: "invalid_link" | "request_failed", address: null, finalUrl: string | null }>}
 */
export async function resolveMapsLink(link, fetchImpl = fetch) {
  let url = allowedMapsUrl(link);
  if (!url) return { status: "manual", reason: "invalid_link", address: null, finalUrl: null };

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const found = extractPinCoordinates(url.href);
    if (found) return { status: "found", ...found, finalUrl: url.href };

    let response;
    try {
      response = await fetchImpl(url.href, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(15_000) });
    } catch {
      return { status: "manual", reason: "request_failed", address: null, finalUrl: url.href };
    }
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (response.status < 300 || response.status >= 400 || !location) break;
    const next = allowedMapsUrl(new URL(location, url).href);
    if (!next) break;
    url = next;
  }

  return { status: "manual", reason: "no_coordinates", address: extractAddress(url.href), finalUrl: url.href };
}

/**
 * Same validation as the website (lib/merchants.ts parseLocation), so "already filled" means the map will use it.
 * @returns {{ lat: number, lng: number } | null}
 */
export function existingCoordinates(latitude, longitude) {
  const toNumber = (value) => {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    const text = typeof value === "string" ? value.trim() : "";
    return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
  };
  const lat = toNumber(latitude);
  const lng = toNumber(longitude);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}

/** Spreadsheet column letter for a zero-based index (0 → A, 26 → AA). */
export function columnLetter(index) {
  let n = index + 1;
  let letters = "";
  while (n > 0) {
    const remainder = (n - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}
