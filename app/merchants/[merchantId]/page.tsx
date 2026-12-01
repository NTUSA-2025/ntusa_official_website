import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import MerchantDataError from "@/components/merchants/MerchantDataError";
import MerchantIcon from "@/components/merchants/MerchantIcon";
import { getMerchantDirectory } from "@/lib/get-merchant-directory";
import { displayText, type LocalizedText, type MerchantOffer } from "@/lib/merchants";
import styles from "@/components/merchants/merchants.module.css";
import { logger } from "@/lib/logger";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("merchants");
  return { title: t("metaTitle") };
}

type Translator = Awaited<ReturnType<typeof getTranslations<"merchants">>>;

function Fact({ label, value, fallback }: { label: string; value: string | null; fallback: string }) {
  return (
    <div className={styles.fact}>
      <dt>{label}</dt>
      <dd className={value ? undefined : styles.pending}>{value ?? fallback}</dd>
    </div>
  );
}

function OfferDetails({ offer, emphasis = false, locale, t }: { offer: MerchantOffer; emphasis?: boolean; locale: string; t: Translator }) {
  const text = (value: LocalizedText | null) => (value ? displayText(value, locale) : null);
  const dueDate = offer.dueDate
    ? new Intl.DateTimeFormat(locale === "en" ? "en-US" : "zh-TW", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${offer.dueDate}T00:00:00Z`))
    : null;
  return (
    <article className={emphasis ? `${styles.offerCard} ${styles.offerCardPrimary}` : styles.offerCard}>
      <div className={styles.offerHead}>
        <h3 className={styles.offerCardTitle}>{displayText(offer.title, locale)}</h3>
        <p className={styles.offerDescription}>{displayText(offer.description, locale)}</p>
      </div>
      <dl className={styles.facts}>
        <Fact label={t("eligibility")} value={text(offer.eligibility)} fallback={t("pending")} />
        <Fact label={t("limitations")} value={text(offer.limitations)} fallback={t("pending")} />
        <Fact label={t("dueDate")} value={dueDate} fallback={t("datePending")} />
      </dl>
    </article>
  );
}

export default async function MerchantPage({
  params,
  searchParams,
}: {
  params: Promise<{ merchantId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { merchantId } = await params;
  // Cards opened from the map view link back to the map instead of the list.
  const fromMap = (await searchParams)?.from === "map";
  const [t, locale] = await Promise.all([getTranslations("merchants"), getLocale()]);
  let listings;
  try {
    listings = await getMerchantDirectory();
  } catch (error) {
    logger.error("merchants.load_failed", { routePath: "/merchants/[merchantId]", error });
    return <MerchantDataError />;
  }
  const listing = listings.find((item) => item.id === merchantId);
  if (!listing) {
    return (
      <section className={`${styles.page} ${styles.statusPage}`}>
        <div className={styles.container}>
          <h1>{t("notFoundTitle")}</h1>
          <p>{t("notFoundDescription")}</p>
          <Link className={styles.backLink} href="/merchants">{t("backToList")}</Link>
        </div>
      </section>
    );
  }

  const [primaryOffer, ...otherOffers] = listing.offers;

  return (
    <section className={styles.page}>
      <div className={styles.band}>
        <div className={styles.bandDecor} aria-hidden="true" />
        <div className={styles.bandContent}>
          <Link className={styles.back} href={fromMap ? "/merchants?view=map" : "/merchants"}>
            <MerchantIcon name="arrowLeft" size={18} />
            {fromMap ? t("backToMap") : t("backToList")}
          </Link>
          <header className={styles.detailHeader}>
            <div className={`${styles.thumb} ${styles.heroThumb}`} aria-hidden="true">
              <MerchantIcon name="store" size={36} />
            </div>
            <div className={styles.identity}>
              <h1 className={styles.detailName}>{displayText(listing.name, locale)}</h1>
              <p className={styles.detailSubtitle}>{t("detailIntro")}</p>
              <ul className={styles.tags}>
                {listing.category ? (
                  <li className={styles.tag}>{displayText(listing.category, locale)}</li>
                ) : (
                  <li className={`${styles.tag} ${styles.tagPending}`}>{t("categoryPending")}</li>
                )}
              </ul>
            </div>
          </header>
        </div>
      </div>

      {/* Mobile order: primary offer → store info (navigation) → other offers. */}
      <div className={styles.layout}>
        <section className={styles.primarySection} aria-labelledby="primary-offer-heading">
          <h2 id="primary-offer-heading" className={styles.sectionTitle}>{t("primaryOffer")}</h2>
          <OfferDetails offer={primaryOffer} emphasis locale={locale} t={t} />
        </section>

        <aside className={styles.infoSection} aria-labelledby="store-info-heading">
          <h2 id="store-info-heading" className={styles.sectionTitle}>{t("storeInfo")}</h2>
          <div className={styles.infoCard}>
            {listing.mapsUrl ? (
              <a className={styles.primaryButton} href={listing.mapsUrl} target="_blank" rel="noopener noreferrer">
                <MerchantIcon name="mapPin" />
                {t("openMaps")}
                <span className={styles.visuallyHidden}>{t("opensNewTab")}</span>
              </a>
            ) : (
              <dl className={styles.facts}>
                <Fact label={t("location")} value={null} fallback={t("locationPending")} />
              </dl>
            )}
            <p className={styles.note}>{t("disclaimer")}</p>
          </div>
        </aside>

        {otherOffers.length > 0 && (
          <section className={styles.othersSection} aria-labelledby="other-offers-heading">
            <h2 id="other-offers-heading" className={styles.sectionTitle}>{t("otherOffers", { count: otherOffers.length })}</h2>
            <div className={styles.offerList}>
              {otherOffers.map((offer) => (
                <OfferDetails key={offer.id} offer={offer} locale={locale} t={t} />
              ))}
            </div>
          </section>
        )}
      </div>
    </section>
  );
}
