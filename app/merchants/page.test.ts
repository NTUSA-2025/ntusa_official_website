import { createElement, type ComponentProps, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getLocale, getTranslations } from "next-intl/server";
import { getMerchantDirectory } from "@/lib/get-merchant-directory";
import type { MerchantListing } from "@/lib/merchants";
import zh from "@/messages/zh-TW.json";
import MerchantsPage, { generateMetadata } from "./page";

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
        limitations: null,
        dueDate: null,
      },
    ],
  },
];

describe("MerchantsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connectionMock.mockResolvedValue(undefined);
    vi.mocked(getLocale).mockResolvedValue("zh-TW");
    const t = createTranslator({ locale: "zh-TW", messages: zh, namespace: "merchants" });
    vi.mocked(getTranslations).mockResolvedValue(t as Awaited<ReturnType<typeof getTranslations>>);
  });

  it("builds localized metadata", async () => {
    await expect(generateMetadata()).resolves.toEqual({
      title: zh.merchants.metaTitle,
      description: zh.merchants.intro,
    });
  });

  it("renders the directory client with fetched merchant listings", async () => {
    vi.mocked(getMerchantDirectory).mockResolvedValueOnce(sampleListings);

    const element = await MerchantsPage({});
    const markup = renderToStaticMarkup(
      createElement(Provider, { locale: "zh-TW", messages: zh, timeZone: "Asia/Taipei" }, element),
    );

    expect(connectionMock).toHaveBeenCalledOnce();
    expect(markup).toContain("花甲書店");
    expect(markup).toContain("購書9折");
    expect(markup).toContain('href="/merchants/1"');
  });

  it("passes the map view from the URL and keeps the list as the default", async () => {
    vi.mocked(getMerchantDirectory).mockResolvedValue(sampleListings);
    const render = async (view?: string) => renderToStaticMarkup(
      createElement(Provider, { locale: "zh-TW", messages: zh, timeZone: "Asia/Taipei" },
        await MerchantsPage({ searchParams: Promise.resolve(view ? { view } : {}) })),
    );

    const mapMarkup = await render("map");
    expect(mapMarkup).toMatch(/aria-current="page" href="\/merchants\?view=map"/);
    expect(mapMarkup).toContain(zh.merchants.mapUnlocatedLink);

    const listMarkup = await render("unknown");
    expect(listMarkup).toMatch(/aria-current="page" href="\/merchants"/);
    expect(listMarkup).not.toContain(zh.merchants.mapUnlocatedLink);
  });

  it("logs load_failed and renders MerchantDataError when fetching fails", async () => {
    vi.mocked(getMerchantDirectory).mockRejectedValueOnce(new Error("sheets timeout"));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const element = await MerchantsPage({});
      const markup = renderToStaticMarkup(
        createElement(Provider, { locale: "zh-TW", messages: zh, timeZone: "Asia/Taipei" }, element),
      );

      expect(markup).toContain(zh.merchants.unavailableTitle);
      expect(markup).toContain(zh.merchants.retry);
      expect(errorSpy).toHaveBeenCalledOnce();
      expect(JSON.parse(String(errorSpy.mock.calls[0][0]))).toMatchObject({
        level: "error",
        event: "merchants.load_failed",
        routePath: "/merchants",
        error: { message: "sheets timeout" },
      });
    } finally {
      errorSpy.mockRestore();
    }
  });
});
