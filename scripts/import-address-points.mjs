// Imports Taipei and New Taipei ground-floor address points (government open data) into AddressPoint.
//
//   npm run geo:import                 # import both cities now
//   npm run geo:import -- --if-stale   # only cities last imported more than 30 days ago (used by deploys)
//
// Each city is replaced inside one transaction, so the website never sees a half-imported city.
import pg from "pg";
import { addressKeyFromRow, twd97ToWgs84 } from "../lib/taiwan-address.mjs";

const SOURCES = [
  {
    countyCode: "63000",
    name: "臺北市",
    datasetId: "155472",
    fallbackUrl: "https://data.taipei/api/dataset/b7c8e724-1e98-45ee-a0bd-f3840623ed97/resource/ce76ca0c-7f94-4935-ab47-1d2a41ca2abb/download",
    columns: { districtCode: "鄉鎮市區代碼", road: "街路段", lane: "巷", alley: "弄", number: "號", x: "橫座標", y: "縱座標" },
  },
  {
    countyCode: "65000",
    name: "新北市",
    datasetId: "168887",
    fallbackUrl: "https://data.ntpc.gov.tw/api/datasets/d7b568ab-3819-40c8-a6e7-a6b199443101/csv/file",
    columns: { districtCode: "areacode", road: "street、road、section", lane: "lane", alley: "alley", number: "number", x: "x_3826", y: "y_3826" },
  },
];

const STALE_DAYS = 30;
const BATCH_SIZE = 5000;
/** Refuse to replace a city with far fewer rows than last time (e.g. a truncated download). */
const MIN_ROWS = 50_000;
const MIN_RATIO_OF_PREVIOUS = 0.8;

const ifStale = process.argv.includes("--if-stale");
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("缺少 DATABASE_URL。");
  process.exit(1);
}

/** Uses the dataset's current CSV link from data.gov.tw, falling back to the known link. */
async function csvUrl(source) {
  try {
    const response = await fetch(`https://data.gov.tw/api/v2/rest/dataset/${source.datasetId}`, { signal: AbortSignal.timeout(30_000) });
    const meta = await response.json();
    const csv = meta?.result?.distribution?.find((item) => String(item.resourceFormat).toUpperCase() === "CSV");
    if (csv?.resourceDownloadUrl) return String(csv.resourceDownloadUrl).trim();
  } catch {
    // Fall through to the known URL.
  }
  return source.fallbackUrl;
}

/** Splits one CSV line; handles quoted fields although the current files have none. */
function splitCsvLine(line) {
  if (!line.includes('"')) return line.split(",");
  const fields = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { fields.push(field); field = ""; }
    else field += char;
  }
  fields.push(field);
  return fields;
}

async function* csvLines(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15 * 60_000) });
  if (!response.ok || !response.body) throw new Error(`下載失敗：HTTP ${response.status}`);
  let buffer = "";
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream("utf-8"))) {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      yield buffer.slice(0, newline).replace(/\r$/, "");
      buffer = buffer.slice(newline + 1);
    }
  }
  if (buffer) yield buffer;
}

async function readSource(source, url) {
  const points = new Map();
  let header = null;
  let index = null;
  let lines = 0;
  for await (const line of csvLines(url)) {
    if (!header) {
      header = splitCsvLine(line.replace(/^﻿/, ""));
      index = Object.fromEntries(Object.entries(source.columns).map(([key, name]) => [key, header.indexOf(name)]));
      const missing = Object.entries(index).filter(([, at]) => at < 0).map(([key]) => source.columns[key]);
      if (missing.length) throw new Error(`${source.name}資料缺少欄位：${missing.join("、")}`);
      continue;
    }
    lines += 1;
    const cells = splitCsvLine(line);
    const key = addressKeyFromRow({
      districtCode: cells[index.districtCode]?.trim(),
      road: cells[index.road],
      lane: cells[index.lane],
      alley: cells[index.alley],
      number: cells[index.number],
    });
    if (!key || !key.districtCode.startsWith(source.countyCode)) continue;
    const id = `${key.districtCode}|${key.road}|${key.lane}|${key.alley}|${key.number}`;
    if (points.has(id)) continue;
    const x = Number(cells[index.x]);
    const y = Number(cells[index.y]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x <= 0 || y <= 0) continue;
    const { lat, lng } = twd97ToWgs84(x, y);
    points.set(id, { ...key, lat, lng });
  }
  return { points: [...points.values()], lines };
}

async function importSource(pool, source) {
  const previous = (await pool.query('SELECT "importedAt", "rowCount" FROM "AddressPointImport" WHERE "countyCode" = $1', [source.countyCode])).rows[0];
  if (ifStale && previous && Date.now() - new Date(previous.importedAt).getTime() < STALE_DAYS * 86_400_000) {
    console.log(`${source.name}：${STALE_DAYS} 天內已匯入（${previous.rowCount.toLocaleString()} 筆），略過。`);
    return;
  }

  const url = await csvUrl(source);
  console.log(`${source.name}：下載並解析 ${url}`);
  const { points, lines } = await readSource(source, url);
  console.log(`${source.name}：${lines.toLocaleString()} 列 → ${points.length.toLocaleString()} 個一樓門牌`);
  if (points.length < MIN_ROWS || (previous && points.length < previous.rowCount * MIN_RATIO_OF_PREVIOUS)) {
    throw new Error(`${source.name}資料筆數異常（${points.length} 筆，上次 ${previous?.rowCount ?? "無"} 筆），未更新。`);
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query('DELETE FROM "AddressPoint" WHERE "districtCode" LIKE $1', [`${source.countyCode}%`]);
    for (let start = 0; start < points.length; start += BATCH_SIZE) {
      const batch = points.slice(start, start + BATCH_SIZE);
      await client.query(
        `INSERT INTO "AddressPoint" ("districtCode", "road", "lane", "alley", "number", "latitude", "longitude")
         SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::float8[], $7::float8[])`,
        [
          batch.map((p) => p.districtCode), batch.map((p) => p.road), batch.map((p) => p.lane),
          batch.map((p) => p.alley), batch.map((p) => p.number), batch.map((p) => p.lat), batch.map((p) => p.lng),
        ],
      );
    }
    await client.query(
      `INSERT INTO "AddressPointImport" ("countyCode", "importedAt", "rowCount", "sourceUrl") VALUES ($1, now(), $2, $3)
       ON CONFLICT ("countyCode") DO UPDATE SET "importedAt" = EXCLUDED."importedAt", "rowCount" = EXCLUDED."rowCount", "sourceUrl" = EXCLUDED."sourceUrl"`,
      [source.countyCode, points.length, url],
    );
    await client.query("COMMIT");
    console.log(`${source.name}：已匯入 ${points.length.toLocaleString()} 筆。`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

const pool = new pg.Pool({ connectionString });
let failed = false;
try {
  for (const source of SOURCES) {
    try {
      await importSource(pool, source);
    } catch (error) {
      failed = true;
      console.error(`${source.name}匯入失敗：${error instanceof Error ? error.message : error}`);
    }
  }
} finally {
  await pool.end();
}
process.exit(failed ? 1 : 0);
