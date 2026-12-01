// Shows where each merchant will appear on the website map, and why.
//
//   npm run merchants:coords
//
// Same order as the website (lib/merchants.ts + lib/merchant-locations.ts):
//   1. the sheet's `coordinates` (or latitude/longitude) columns — use these to correct a wrong pin
//   2. the place pin inside a desktop-shared Google Maps link
//   3. the address in a phone-shared link, matched against the imported address points (npm run geo:import)
// Read-only: it never writes to the spreadsheet or the database.
import { google } from "googleapis";
import pg from "pg";
import { findAddressCoordinates } from "../lib/address-lookup.mjs";
import { existingCoordinates, resolveMapsLink } from "../lib/maps-link.mjs";

const SHEET = "優惠店家";
const DATA_START_ROW = 3; // Row 1: field names, row 2: Chinese guidance.

const email = process.env.MERCHANTS_SERVICE_ACCOUNT_EMAIL;
const key = process.env.MERCHANTS_PRIVATE_KEY?.replace(/^["']|["']$/g, "").replace(/\\n/g, "\n");
const spreadsheetId = process.env.MERCHANTS_SHEET_ID;
if (!email || !key || !spreadsheetId) {
  console.error("缺少 MERCHANTS_SERVICE_ACCOUNT_EMAIL、MERCHANTS_PRIVATE_KEY 或 MERCHANTS_SHEET_ID（請確認 .env）。");
  process.exit(1);
}

const auth = new google.auth.JWT({ email, key, scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"] });
const response = await google.sheets({ version: "v4", auth }).spreadsheets.values.get({
  spreadsheetId,
  range: `'${SHEET}'!A:Z`,
  valueRenderOption: "UNFORMATTED_VALUE",
});
const [header = [], , ...rows] = response.data.values ?? [];
const col = (name) => header.indexOf(name);
const [nameCol, linkCol, pairCol, latCol, lngCol] = ["name", "gmaps_link", "coordinates", "latitude", "longitude"].map(col);
if (nameCol < 0 || linkCol < 0) {
  console.error(`「${SHEET}」缺少 name 或 gmaps_link 欄位。`);
  process.exit(1);
}

function sheetCoordinates(row) {
  if (pairCol >= 0) {
    const parts = String(row[pairCol] ?? "").normalize("NFKC").split(",");
    const pair = parts.length === 2 ? existingCoordinates(parts[0].trim(), parts[1].trim()) : null;
    if (pair) return pair;
  }
  return latCol >= 0 && lngCol >= 0 ? existingCoordinates(row[latCol], row[lngCol]) : null;
}

// Address matching needs the imported address points; without a database the tool still reports the rest.
const pool = process.env.DATABASE_URL ? new pg.Pool({ connectionString: process.env.DATABASE_URL }) : null;
let databaseNote = pool ? null : "未設定 DATABASE_URL，無法比對門牌";
async function matchAddress(address) {
  if (!pool || databaseNote) return null;
  try {
    return await findAddressCoordinates(address, (sql, params) => pool.query(sql, params).then((result) => result.rows));
  } catch {
    databaseNote = "資料庫尚未匯入門牌資料（請執行 npm run geo:import）";
    return null;
  }
}

const results = [];
for (const [index, row] of rows.entries()) {
  const name = String(row[nameCol] ?? "").trim();
  if (!name) continue;
  const base = { sheetRow: DATA_START_ROW + index, name };

  const fromSheet = sheetCoordinates(row);
  if (fromSheet) {
    results.push({ ...base, source: "sheet", ...fromSheet });
    continue;
  }
  const link = String(row[linkCol] ?? "").trim();
  if (!link) {
    results.push({ ...base, source: "pending", note: "沒有地圖連結" });
    continue;
  }
  process.stderr.write(`查詢 ${name}…\n`);
  const resolved = await resolveMapsLink(link);
  if (resolved.status === "found") {
    results.push({ ...base, source: "pin", lat: resolved.lat, lng: resolved.lng });
    continue;
  }
  const matched = resolved.address ? await matchAddress(resolved.address) : null;
  if (matched) {
    results.push({ ...base, source: "address", address: resolved.address, ...matched });
    continue;
  }
  const note = {
    invalid_link: "連結格式不是 Google Maps",
    request_failed: "連線失敗，請稍後再試",
    no_coordinates: resolved.address ? "地址比對不到（可能不在臺北市／新北市，或地址寫法特殊）" : "連結沒有座標也沒有地址",
  }[resolved.reason];
  results.push({ ...base, source: "pending", note, address: resolved.address });
}
await pool?.end();

const label = { sheet: "試算表座標", pin: "連結圖釘", address: "門牌比對", pending: "位置待確認" };
console.log("\n=== 網站地圖會使用的位置 ===\n");
for (const item of results) {
  const coords = item.lat !== undefined ? `${item.lat}, ${item.lng}` : "—";
  console.log(`第 ${item.sheetRow} 列  ${item.name}`);
  console.log(`  ${label[item.source]}  ${coords}${item.note ? `（${item.note}）` : ""}`);
  if (item.address) console.log(`  地址：${item.address}`);
}

const count = (source) => results.filter((item) => item.source === source).length;
console.log(`\n共 ${results.length} 家：試算表 ${count("sheet")}、連結圖釘 ${count("pin")}、門牌比對 ${count("address")}、待確認 ${count("pending")}`);
if (databaseNote) console.log(`\n注意：${databaseNote}。`);
if (count("pending") > 0 || count("address") > 0) {
  console.log(
    "\n位置不對或待確認的店家：用電腦開 Google Maps，在店家圖釘上按右鍵，點第一行數字複製座標，" +
    `貼到「${SHEET}」的 coordinates 欄（例如 25.0170553, 121.5323589），網站會以試算表為準。`,
  );
}
