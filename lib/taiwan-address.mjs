// Address helpers shared by the website (server) and `npm run geo:import`.
// Plain JS so the Node import script can use them without a build step.

/** County codes used by the government address-point datasets. */
export const COUNTIES = {
  "63000": "臺北市",
  "65000": "新北市",
};

/** District (鄉鎮市區) codes from the datasets → names, verified against each district's 里 names. */
export const DISTRICTS = {
  "63000010": "松山區", "63000020": "信義區", "63000030": "大安區", "63000040": "中山區",
  "63000050": "中正區", "63000060": "大同區", "63000070": "萬華區", "63000080": "文山區",
  "63000090": "南港區", "63000100": "內湖區", "63000110": "士林區", "63000120": "北投區",
  "65000010": "板橋區", "65000020": "三重區", "65000030": "中和區", "65000040": "永和區",
  "65000050": "新莊區", "65000060": "新店區", "65000070": "樹林區", "65000080": "鶯歌區",
  "65000090": "三峽區", "65000100": "淡水區", "65000110": "汐止區", "65000120": "瑞芳區",
  "65000130": "土城區", "65000140": "蘆洲區", "65000150": "五股區", "65000160": "泰山區",
  "65000170": "林口區", "65000180": "深坑區", "65000190": "石碇區", "65000200": "坪林區",
  "65000210": "三芝區", "65000220": "石門區", "65000230": "八里區", "65000240": "平溪區",
  "65000250": "雙溪區", "65000260": "貢寮區", "65000270": "金山區", "65000280": "萬里區",
  "65000290": "烏來區",
};

const DISTRICT_CODES_BY_COUNTY_AND_NAME = new Map(
  Object.entries(DISTRICTS).map(([code, name]) => [`${code.slice(0, 5)}:${name}`, code]),
);

/** Full-width → half-width, 台 → 臺, hyphen-style 之 numbers, and no spaces. */
export function normalizeAddressText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .replaceAll("台", "臺")
    .replace(/(\d+)\s*[-‐－—]\s*(\d+)(?=號)/g, "$1之$2")
    .replace(/\s+/g, "");
}

const GROUND_FLOOR_NUMBER = /^\d+(?:之\d+)?號$/;

/**
 * Converts one dataset row into a lookup key; returns null for upper floors and odd numbers
 * (e.g. 「91號二樓」, 「附1號」) so each building is stored once.
 */
export function addressKeyFromRow({ districtCode, road, lane, alley, number }) {
  const normalizedNumber = normalizeAddressText(number);
  if (!GROUND_FLOOR_NUMBER.test(normalizedNumber)) return null;
  const normalizedRoad = normalizeAddressText(road);
  if (!normalizedRoad || !DISTRICTS[districtCode]) return null;
  return {
    districtCode,
    road: normalizedRoad,
    lane: normalizeAddressText(lane),
    alley: normalizeAddressText(alley),
    number: normalizedNumber,
  };
}

/**
 * Parses a free-form Taipei / New Taipei address, such as the `q=` text in phone-shared Google Maps links:
 * 「106臺北市大安區大學里新生南路三段韓國時間96之1號」→ { countyCode, districtCode, road, lane, alley, number }.
 * Store names inserted between the road and the number are skipped. Returns null when no road + number is found.
 */
export function parseTaiwanAddress(text) {
  let rest = normalizeAddressText(text).replace(/^\d{3,6}/, "");

  let countyCode = null;
  for (const [code, name] of Object.entries(COUNTIES)) {
    if (rest.startsWith(name)) {
      countyCode = code;
      rest = rest.slice(name.length);
      break;
    }
  }

  let districtCode = null;
  const district = rest.match(/^(.{1,3}?區)/);
  if (district) {
    const candidates = Object.keys(COUNTIES)
      .filter((code) => !countyCode || code === countyCode)
      .map((code) => DISTRICT_CODES_BY_COUNTY_AND_NAME.get(`${code}:${district[1]}`))
      .filter(Boolean);
    if (candidates.length === 1) {
      districtCode = candidates[0];
      countyCode = districtCode.slice(0, 5);
      rest = rest.slice(district[1].length);
    }
  }

  // Village (里) names sit before the road, e.g. 「大學里羅斯福路三段」.
  rest = rest.replace(/^[^\d路街道巷弄號]{1,4}?里(?=[^\d]+?(?:路|街|大道))/, "");

  const road = rest.match(/^(.+?(?:大道|路|街)(?:[一二三四五六七八九十]+段)?)/);
  if (!road) return null;
  const tail = rest.slice(road[1].length);
  const house = tail.match(/(?:(\d+巷))?(?:(\d+弄))?(\d+(?:之\d+)?號)/);
  if (!house) return null;

  return {
    countyCode,
    districtCode,
    road: road[1],
    lane: house[1] ?? "",
    alley: house[2] ?? "",
    number: house[3],
  };
}

/**
 * TWD97 / TM2 zone 121 (EPSG:3826) → WGS84 latitude/longitude, using the GRS80 ellipsoid.
 * Accurate to well under a metre across Taiwan, which is far finer than a map pin.
 */
export function twd97ToWgs84(x, y) {
  const a = 6378137.0;
  const f = 1 / 298.257222101;
  const b = a * (1 - f);
  const e2 = 1 - (b / a) ** 2;
  const ep2 = e2 / (1 - e2);
  const k0 = 0.9999;
  const lon0 = (121 * Math.PI) / 180;
  const x0 = 250000.0;

  const m = y / k0;
  const mu = m / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const fp = mu
    + ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu)
    + ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu)
    + ((151 * e1 ** 3) / 96) * Math.sin(6 * mu)
    + ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const c1 = ep2 * Math.cos(fp) ** 2;
  const t1 = Math.tan(fp) ** 2;
  const n1 = a / Math.sqrt(1 - e2 * Math.sin(fp) ** 2);
  const r1 = (a * (1 - e2)) / (1 - e2 * Math.sin(fp) ** 2) ** 1.5;
  const d = (x - x0) / (n1 * k0);

  const lat = fp - ((n1 * Math.tan(fp)) / r1) * (
    d ** 2 / 2
    - ((5 + 3 * t1 + 10 * c1 - 4 * c1 ** 2 - 9 * ep2) * d ** 4) / 24
    + ((61 + 90 * t1 + 298 * c1 + 45 * t1 ** 2 - 252 * ep2 - 3 * c1 ** 2) * d ** 6) / 720
  );
  const lon = lon0 + (
    d
    - ((1 + 2 * t1 + c1) * d ** 3) / 6
    + ((5 - 2 * c1 + 28 * t1 - 3 * c1 ** 2 + 8 * ep2 + 24 * t1 ** 2) * d ** 5) / 120
  ) / Math.cos(fp);

  return { lat: (lat * 180) / Math.PI, lng: (lon * 180) / Math.PI };
}
