// Suggests latitude/longitude for the 優惠店家 sheet from each merchant's Google Maps link.
//
//   npm run merchants:coords
//
// Read-only: it never writes to the spreadsheet. A person checks the output and pastes it in,
// so the website never shows a location nobody confirmed.
import { google } from "googleapis";
import { columnLetter, existingCoordinates, resolveMapsLink } from "./merchant-coords-core.mjs";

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
const [idCol, nameCol, linkCol, latCol, lngCol] = ["mer_id", "name", "gmaps_link", "latitude", "longitude"].map(col);
if (nameCol < 0 || linkCol < 0) {
  console.error(`「${SHEET}」缺少 name 或 gmaps_link 欄位。`);
  process.exit(1);
}

const results = [];
for (const [index, row] of rows.entries()) {
  const name = String(row[nameCol] ?? "").trim();
  if (!name) continue;
  const sheetRow = DATA_START_ROW + index;
  const id = row[idCol] ?? "";
  const existing = latCol >= 0 && lngCol >= 0 ? existingCoordinates(row[latCol], row[lngCol]) : null;
  if (existing) {
    results.push({ sheetRow, id, name, status: "filled", ...existing });
    continue;
  }
  const link = String(row[linkCol] ?? "").trim();
  if (!link) {
    results.push({ sheetRow, id, name, status: "manual", note: "沒有地圖連結" });
    continue;
  }
  process.stderr.write(`查詢 ${name}…\n`);
  const resolved = await resolveMapsLink(link);
  if (resolved.status === "found") {
    results.push({ sheetRow, id, name, status: "found", lat: resolved.lat, lng: resolved.lng });
  } else {
    const note = {
      invalid_link: "連結格式不是 Google Maps",
      request_failed: "連線失敗，請稍後再試",
      no_coordinates: "手機分享的連結沒有座標",
    }[resolved.reason];
    results.push({ sheetRow, id, name, status: "manual", note, address: resolved.address });
  }
}

const label = { filled: "已填寫", found: "已找到 ✓", manual: "需手動" };
console.log("\n=== 結果 ===\n");
for (const item of results) {
  const coords = item.lat !== undefined ? `${item.lat}, ${item.lng}` : "—";
  console.log(`第 ${item.sheetRow} 列  ${item.name}`);
  console.log(`  ${label[item.status]}  ${coords}${item.note ? `（${item.note}）` : ""}`);
  if (item.address) console.log(`  地址：${item.address}`);
}

const found = results.filter((item) => item.status === "found");
const manual = results.filter((item) => item.status === "manual");
console.log(`\n共 ${results.length} 家：已填寫 ${results.filter((item) => item.status === "filled").length}、新找到 ${found.length}、需手動 ${manual.length}`);

if (found.length > 0) {
  console.log("\n=== 貼回試算表 ===");
  if (latCol < 0 || lngCol < 0) {
    console.log(`請先在「${SHEET}」最右邊新增兩欄：第 1 列填 latitude、longitude，第 2 列填 緯度、經度。`);
  }
  const latName = latCol >= 0 ? `latitude（${columnLetter(latCol)} 欄）` : "latitude";
  const lngName = lngCol >= 0 ? `longitude（${columnLetter(lngCol)} 欄）` : "longitude";
  for (const item of found) {
    console.log(`\n第 ${item.sheetRow} 列  ${item.name}`);
    console.log(`  ${latName}：${item.lat}`);
    console.log(`  ${lngName}：${item.lng}`);
  }
  console.log("\n貼上前請在 Google Maps 確認位置正確。");
}

if (manual.length > 0) {
  console.log("\n需手動的店家：用電腦開 Google Maps 找到店家，在紅色圖釘上按右鍵，點第一行數字即可複製座標（逗號前是緯度、後是經度）。");
}
