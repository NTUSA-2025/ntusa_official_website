import { createElement, type ComponentProps, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import type { MerchantListing } from "@/lib/merchants";
import en from "@/messages/en.json";
import zh from "@/messages/zh-TW.json";
import MerchantDataError from "./MerchantDataError";
import MerchantDirectoryPageClient from "./MerchantDirectoryPageClient";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

type ProviderProps = Omit<ComponentProps<typeof NextIntlClientProvider>, "children"> & { children?: ReactNode };
const Provider = NextIntlClientProvider as ComponentType<ProviderProps>;

function renderWithLocale(locale: "zh-TW" | "en", element: ReactNode) {
  const messages = locale === "en" ? en : zh;
  return renderToStaticMarkup(
    createElement(
      Provider,
      {
        locale,
        messages,
        timeZone: "Asia/Taipei",
        onError: (error) => {
          throw error;
        },
      },
      element,
    ),
  );
}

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
      {
        id: "1:4",
        title: { zh: "文具95折", en: null },
        description: { zh: "限正價品", en: null },
        eligibility: null,
        limitations: null,
        dueDate: null,
      },
    ],
  },
  {
    id: "2",
    name: { zh: "臺大咖啡", en: null },
    category: { zh: "書店", en: "Books" },
    mapsUrl: null,
    location: null,
    offers: [
      {
        id: "2:3",
        title: { zh: "飲品折5元", en: null },
        description: { zh: "內用適用", en: null },
        eligibility: null,
        limitations: null,
        dueDate: null,
      },
    ],
  },
];

describe("MerchantDirectoryPageClient", () => {
  for (const [locale, messages] of [["zh-TW", zh], ["en", en]] as const) {
    const t = createTranslator({ locale, messages, namespace: "merchants" });

    it(`renders published listings, deduplicated categories, and offer summary counts in ${locale}`, () => {
      const markup = renderWithLocale(
        locale,
        createElement(MerchantDirectoryPageClient, { listings: sampleListings, locale }),
      );

      expect(markup).toContain(t("title"));
      expect(markup).toContain(t("resultCount", { count: 2 }));
      expect(markup).toContain(`aria-pressed="true">${t("allCategories")}</button>`);
      expect(markup.match(/aria-pressed="false"/g)).toHaveLength(1);
      expect(markup).toContain('href="/merchants/1"');
      expect(markup).toContain('href="/merchants/2"');
      expect(markup).toContain(t("moreOffers", { count: 1 }));
      expect(markup).toContain(locale === "en" ? "Flower Armor Books" : "花甲書店");
      expect(markup).toContain(locale === "en" ? "10% off books" : "購書9折");
      expect(markup).toContain("臺大咖啡");
    });

    it(`renders the empty published state without filter controls in ${locale}`, () => {
      const markup = renderWithLocale(
        locale,
        createElement(MerchantDirectoryPageClient, { listings: [], locale }),
      );

      expect(markup).toContain(t("noPublished"));
      expect(markup).toContain(t("resultCount", { count: 0 }));
      expect(markup).not.toContain(t("clearFilters"));
      expect(markup).not.toContain(`role="group"`);
    });

    it(`offers the random pick only when there are merchants to draw in ${locale}`, () => {
      const withListings = renderWithLocale(
        locale,
        createElement(MerchantDirectoryPageClient, { listings: sampleListings, locale }),
      );
      expect(withListings).toContain(t("randomPick"));
      expect(withListings).toContain(t("randomPickHint", { count: 2 }));
      expect(withListings).not.toContain(t("randomPickResultTitle"));

      const empty = renderWithLocale(
        locale,
        createElement(MerchantDirectoryPageClient, { listings: [], locale }),
      );
      expect(empty).not.toContain(t("randomPick"));
    });

    it(`labels the random pick with a neutral name in ${locale}`, () => {
      const markup = renderWithLocale(
        locale,
        createElement(MerchantDirectoryPageClient, { listings: sampleListings, locale }),
      );
      expect(markup).toContain(locale === "en" ? "Random pick" : "隨機選一家");
      expect(markup).not.toMatch(/好手氣|feeling lucky/i);
    });
  }
});

describe("MerchantDataError", () => {
  it("renders an alert region with retry action", () => {
    const markup = renderWithLocale("zh-TW", createElement(MerchantDataError));

    expect(markup).toContain('role="alert"');
    expect(markup).toContain(zh.merchants.unavailableTitle);
    expect(markup).toContain(zh.merchants.unavailableDescription);
    expect(markup).toContain(zh.merchants.retry);
  });
});
