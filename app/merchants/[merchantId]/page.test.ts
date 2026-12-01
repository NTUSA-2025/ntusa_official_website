import { createElement, type ComponentProps, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getLocale, getTranslations } from "next-intl/server";
import { getMerchantDirectory } from "@/lib/get-merchant-directory";
import type { MerchantListing } from "@/lib/merchants";
import en from "@/messages/en.json";
import zh from "@/messages/zh-TW.json";
import MerchantPage, { generateMetadata } from "./page";

const { connectionMock } = vi.hoisted(() => ({ connectionMock: vi.fn() }));

vi.mock("next/server", () => ({ connection: connectionMock }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(), getTranslations: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/get-merchant-directory", () => ({ getMerchantDirectory: vi.fn() }));

type ProviderProps = Omit<ComponentProps<typeof NextIntlClientProvider>, "children"> & { children?: ReactNode };
const Provider = NextIntlClientProvider as ComponentType<ProviderProps>;

const sampleListings: MerchantListing[] = [
  {
    id: "1",
    name: { zh: "花甲書店", en: "Flower Armor Books" },
    category: { zh: "書店", en: "Books" },
    mapsUrl: "https://maps.app.goo.gl/example",
    location: null,
    offers: [
      {
        id: "1:3",
        title: { zh: "購書9折", en: "10% off books" },
        description: { zh: "出示學生證", en: "Show student ID" },
        eligibility: { zh: "學生", en: "Students" },
        limitations: { zh: "特價品除外", en: "Excludes sale items" },
        dueDate: "2026-12-31",
      },
      {
        id: "1:4",
        title: { zh: "文具優惠", en: null },
        description: { zh: "指定文具95折", en: null },
        eligibility: null,
        limitations: null,
        dueDate: null,
      },
    ],
  },
  {
    id: "2",
    name: { zh: "無地圖店家", en: null },
    category: null,
    mapsUrl: null,
    location: null,
    offers: [
      {
        id: "2:3",
        title: { zh: "咖啡折5元", en: null },
        description: { zh: "自備環保杯", en: null },
        eligibility: null,
        limitations: null,
        dueDate: null,
      },
    ],
  },
];

describe("MerchantPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectionMock.mockResolvedValue(undefined);
    vi.mocked(getLocale).mockResolvedValue("zh-TW");
    const t = createTranslator({ locale: "zh-TW", messages: zh, namespace: "merchants" });
    vi.mocked(getTranslations).mockResolvedValue(t as Awaited<ReturnType<typeof getTranslations>>);
  });

  it("builds localized metadata", async () => {
    await expect(generateMetadata()).resolves.toEqual({ title: zh.merchants.metaTitle });
  });

  it("logs load_failed and renders MerchantDataError when fetching fails", async () => {
    vi.mocked(getMerchantDirectory).mockRejectedValueOnce(new Error("api error"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const element = await MerchantPage({ params: Promise.resolve({ merchantId: "1" }) });
      const markup = renderToStaticMarkup(
        createElement(Provider, { locale: "zh-TW", messages: zh, timeZone: "Asia/Taipei" }, element),
      );

      expect(markup).toContain(zh.merchants.unavailableTitle);
      expect(errorSpy).toHaveBeenCalledOnce();
      expect(JSON.parse(String(errorSpy.mock.calls[0][0]))).toMatchObject({
        level: "error",
        event: "merchants.load_failed",
        routePath: "/merchants/[merchantId]",
        error: { message: "api error" },
      });
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("renders a not-found state when merchantId does not exist", async () => {
    vi.mocked(getMerchantDirectory).mockResolvedValueOnce(sampleListings);

    const markup = renderToStaticMarkup(await MerchantPage({ params: Promise.resolve({ merchantId: "999" }) }));

    expect(markup).toContain(zh.merchants.notFoundTitle);
    expect(markup).toContain(zh.merchants.notFoundDescription);
    expect(markup).toContain('href="/merchants"');
  });

  it("renders merchant offers, safe external maps link, and localized dates in zh-TW and en", async () => {
    vi.mocked(getMerchantDirectory).mockResolvedValueOnce(sampleListings);
    const zhMarkup = renderToStaticMarkup(await MerchantPage({ params: Promise.resolve({ merchantId: "1" }) }));

    expect(zhMarkup).toContain("花甲書店");
    expect(zhMarkup).toContain("購書9折");
    expect(zhMarkup).toContain("2026年12月31日");
    expect(zhMarkup).toContain(zh.merchants.pending);
    expect(zhMarkup).toContain(zh.merchants.datePending);
    expect(zhMarkup).toContain('href="https://maps.app.goo.gl/example"');
    expect(zhMarkup).toContain('target="_blank"');
    expect(zhMarkup).toContain('rel="noopener noreferrer"');

    vi.mocked(getLocale).mockResolvedValueOnce("en");
    const enTranslator = createTranslator({ locale: "en", messages: en, namespace: "merchants" });
    vi.mocked(getTranslations).mockResolvedValueOnce(enTranslator as Awaited<ReturnType<typeof getTranslations>>);
    vi.mocked(getMerchantDirectory).mockResolvedValueOnce(sampleListings);

    const enMarkup = renderToStaticMarkup(await MerchantPage({ params: Promise.resolve({ merchantId: "1" }) }));

    expect(enMarkup).toContain("Flower Armor Books");
    expect(enMarkup).toContain("10% off books");
    expect(enMarkup).toContain("December 31, 2026");
    expect(enMarkup).toContain("文具優惠");
    expect(enMarkup).toContain(en.merchants.pending);
  });

  it("links back to the map when opened from the map view", async () => {
    vi.mocked(getMerchantDirectory).mockResolvedValue(sampleListings);

    const fromMap = renderToStaticMarkup(await MerchantPage({
      params: Promise.resolve({ merchantId: "1" }),
      searchParams: Promise.resolve({ from: "map" }),
    }));
    expect(fromMap).toContain('href="/merchants?view=map"');
    expect(fromMap).toContain(zh.merchants.backToMap);

    const fromList = renderToStaticMarkup(await MerchantPage({ params: Promise.resolve({ merchantId: "1" }) }));
    expect(fromList).not.toContain(zh.merchants.backToMap);
    expect(fromList).toContain(zh.merchants.backToList);
  });

  it("renders locationPending when mapsUrl is null", async () => {
    vi.mocked(getMerchantDirectory).mockResolvedValueOnce(sampleListings);

    const markup = renderToStaticMarkup(await MerchantPage({ params: Promise.resolve({ merchantId: "2" }) }));

    expect(markup).toContain("無地圖店家");
    expect(markup).toContain(zh.merchants.locationPending);
    expect(markup).not.toContain('target="_blank"');
  });
});
