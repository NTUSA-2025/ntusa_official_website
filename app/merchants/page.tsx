import type { Metadata } from "next";
import { connection } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import MerchantDirectoryPageClient from "@/components/merchants/MerchantDirectoryPageClient";
import MerchantDataError from "@/components/merchants/MerchantDataError";
import { getMerchantDirectory } from "@/lib/get-merchant-directory";
import type { MerchantListing } from "@/lib/merchants";
import { logger } from "@/lib/logger";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("merchants");
  return { title: t("metaTitle"), description: t("intro") };
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function MerchantsPage({ searchParams }: { searchParams?: SearchParams } = {}) {
  await connection();
  const view = (await searchParams)?.view === "map" ? "map" : "list";
  let listings: MerchantListing[];
  let locale: string;
  try {
    [listings, locale] = await Promise.all([getMerchantDirectory(), getLocale()]);
  } catch (error) {
    logger.error("merchants.load_failed", { routePath: "/merchants", error });
    return <MerchantDataError />;
  }
  return <MerchantDirectoryPageClient listings={listings} locale={locale} view={view} />;
}
