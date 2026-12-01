// Looks up a parsed address in AddressPoint. Shared by the website (via Prisma) and scripts (via pg),
// so both get exactly the same answer.
import { parseTaiwanAddress } from "./taiwan-address.mjs";

/**
 * @param {string} addressText free-form address, e.g. the `q=` text of a phone-shared Google Maps link
 * @param {(sql: string, params: unknown[]) => Promise<Array<{ latitude: number, longitude: number, districtCode: string }>>} runQuery
 * @returns {Promise<{ lat: number, lng: number } | null>} null when not found or ambiguous (same address in several districts)
 */
export async function findAddressCoordinates(addressText, runQuery) {
  const parsed = parseTaiwanAddress(addressText);
  if (!parsed) return null;

  const params = [parsed.road, parsed.number, parsed.lane, parsed.alley];
  let sql = 'SELECT "latitude", "longitude", "districtCode" FROM "AddressPoint" WHERE "road" = $1 AND "number" = $2 AND "lane" = $3 AND "alley" = $4';
  if (parsed.districtCode) {
    params.push(parsed.districtCode);
    sql += ' AND "districtCode" = $5';
  } else if (parsed.countyCode) {
    params.push(`${parsed.countyCode}%`);
    sql += ' AND "districtCode" LIKE $5';
  }
  sql += " LIMIT 2";

  const rows = await runQuery(sql, params);
  if (rows.length !== 1) return null;
  return { lat: Number(rows[0].latitude), lng: Number(rows[0].longitude) };
}
