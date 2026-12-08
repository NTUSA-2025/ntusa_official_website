import type { LocalizedText, MerchantListing, MerchantOffer } from "./merchants";

/**
 * Fake merchants for local development only (MERCHANTS_FIXTURE=1 with `next dev`).
 * Never used in production builds; see getMerchantDirectory.
 */
const text = (zh: string, en: string | null = null): LocalizedText => ({ zh, en });

const FOOD = text("餐飲", "Food");
const DRINKS = text("飲品", "Drinks");
const BOOKS = text("書店", "Books");
const LIFE = text("生活", "Lifestyle");
const STUDENTS = text("臺大學生", "NTU students");

function offer(merchantId: string, index: number, title: LocalizedText, description: LocalizedText, extra: Partial<MerchantOffer> = {}): MerchantOffer {
  return {
    id: `${merchantId}:${index}`,
    title,
    description,
    eligibility: STUDENTS,
    limitations: null,
    dueDate: null,
    ...extra,
  };
}

export const DEV_MERCHANT_FIXTURE: MerchantListing[] = [
  {
    id: "9001",
    name: text("【測試】公館牛肉麵", "[Test] Gongguan Beef Noodles"),
    category: FOOD,
    mapsUrl: null,
    location: { lat: 25.0147, lng: 121.5339 },
    offers: [
      offer("9001", 1, text("出示學生證麵加大免費", "Free large bowl"), text("內用、外帶皆可", "Dine-in or takeaway")),
      offer("9001", 2, text("小菜買二送一", "Buy two sides, get one free"), text("限平日", "Weekdays only")),
    ],
  },
  {
    id: "9002",
    name: text("【測試】溫州街咖哩屋", "[Test] Wenzhou Street Curry"),
    category: FOOD,
    mapsUrl: null,
    location: { lat: 25.0198, lng: 121.5312 },
    offers: [offer("9002", 1, text("全品項9折", "10% off everything"), text("結帳時出示學生證", "Show student ID at checkout"))],
  },
  {
    id: "9003",
    name: text("【測試】118巷便當", "[Test] Lane 118 Bento"),
    category: FOOD,
    mapsUrl: null,
    location: { lat: 25.0161, lng: 121.5355 },
    offers: [offer("9003", 1, text("便當加購湯品5元", "Add soup for NT$5"), text("每人每次限一份", "One per person per visit"), { limitations: text("不得與其他優惠併用") })],
  },
  {
    id: "9004",
    name: text("【測試】水源早午餐", "[Test] Shuiyuan Brunch"),
    category: FOOD,
    mapsUrl: null,
    location: null,
    offers: [offer("9004", 1, text("套餐折20元", "NT$20 off set meals"), text("早上11點前", "Before 11 a.m."))],
  },
  {
    id: "9005",
    name: text("【測試】小福手搖飲", "[Test] Campus Bubble Tea"),
    category: DRINKS,
    mapsUrl: null,
    location: { lat: 25.0172, lng: 121.5395 },
    offers: [offer("9005", 1, text("大杯升級免費", "Free size upgrade"), text("不含季節限定", "Excludes seasonal drinks"))],
  },
  {
    id: "9006",
    name: text("【測試】新生南路咖啡", "[Test] Xinsheng Coffee"),
    category: DRINKS,
    mapsUrl: null,
    location: { lat: 25.0208, lng: 121.5336 },
    offers: [offer("9006", 1, text("美式咖啡買一送一", "Buy one americano, get one free"), text("每週三", "Wednesdays"))],
  },
  {
    id: "9007",
    name: text("【測試】羅斯福書店", "[Test] Roosevelt Books"),
    category: BOOKS,
    mapsUrl: null,
    location: { lat: 25.0153, lng: 121.5322 },
    offers: [offer("9007", 1, text("購書85折", "15% off books"), text("限中文書", "Chinese titles only"))],
  },
  {
    id: "9008",
    name: text("【測試】校門口影印行", "[Test] Campus Gate Print Shop"),
    category: LIFE,
    mapsUrl: null,
    location: { lat: 25.0167, lng: 121.5341 },
    offers: [offer("9008", 1, text("黑白影印每張0.8元", "B&W copies NT$0.8 per page"), text("單次滿50張", "Minimum 50 pages"))],
  },
];
