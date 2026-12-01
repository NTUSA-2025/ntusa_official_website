"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { displayText, searchMerchants, type MerchantListing } from "@/lib/merchants";
import MerchantIcon from "./MerchantIcon";
import styles from "./merchants.module.css";

export default function MerchantDirectoryPageClient({
  listings,
  locale,
}: {
  listings: MerchantListing[];
  locale: string;
}) {
  const t = useTranslations("merchants");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const categories = useMemo(() => [...new Map(listings.flatMap((listing) => listing.category ? [[listing.category.zh, listing.category] as const] : [])).values()], [listings]);
  const results = useMemo(() => searchMerchants(listings, query, category), [listings, query, category]);
  const hasConditions = query.trim() !== "" || category !== null;

  const resetAll = () => {
    setQuery("");
    setCategory(null);
    searchRef.current?.focus();
  };

  return (
    <section className={styles.page}>
      <div className={styles.band}>
        <div className={styles.bandDecor} aria-hidden="true" />
        <div className={styles.bandContent}>
          <h1 className={styles.title}>{t("title")}</h1>
          <p className={styles.intro}>{t("intro")}</p>
          <search className={styles.search}>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                // Dismiss the on-screen keyboard on touch devices so results are visible.
                if (window.matchMedia("(pointer: coarse)").matches) searchRef.current?.blur();
              }}
            >
              <label className={styles.visuallyHidden} htmlFor="merchant-search">{t("searchLabel")}</label>
              <MerchantIcon name="search" className={styles.searchIcon} />
              <input
                ref={searchRef}
                id="merchant-search"
                className={styles.searchInput}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("searchPlaceholder")}
                autoComplete="off"
                enterKeyHint="search"
              />
              {query !== "" && (
                <button
                  type="button"
                  className={styles.searchClear}
                  aria-label={t("clearSearch")}
                  onClick={() => {
                    setQuery("");
                    searchRef.current?.focus();
                  }}
                >
                  <MerchantIcon name="close" size={18} />
                </button>
              )}
            </form>
          </search>
        </div>
      </div>

      <div className={styles.body}>
        {listings.length > 0 && categories.length > 0 && (
          <div className={styles.chips} role="group" aria-label={t("categoryLabel")}>
            <button type="button" className={styles.chip} onClick={() => setCategory(null)} aria-pressed={category === null}>{t("allCategories")}</button>
            {categories.map((item) => (
              <button
                key={item.zh}
                type="button"
                className={styles.chip}
                onClick={() => setCategory(category === item.zh ? null : item.zh)}
                aria-pressed={category === item.zh}
              >
                {displayText(item, locale)}
              </button>
            ))}
          </div>
        )}

        <div className={styles.resultsHeader}>
          <h2 className={styles.visuallyHidden}>{t("resultsTitle")}</h2>
          <p className={styles.count} aria-live="polite">
            {t(hasConditions ? "resultCountFound" : "resultCountAll", { count: results.length })}
          </p>
        </div>

        {results.length === 0 ? (
          <div className={styles.empty}>
            <p>{listings.length === 0 ? t("noPublished") : t("noResults")}</p>
            {listings.length > 0 && (
              <button type="button" className={styles.outlineButton} onClick={resetAll}>{t("clearFilters")}</button>
            )}
          </div>
        ) : (
          <ul className={styles.list}>
            {results.map((listing) => {
              const mainOffer = listing.offers[0];
              return (
                <li key={listing.id}>
                  <Link className={styles.card} href={`/merchants/${encodeURIComponent(listing.id)}`}>
                    <div className={styles.cardTop}>
                      <div className={styles.thumb} aria-hidden="true">
                        <MerchantIcon name="store" size={26} />
                      </div>
                      <div className={styles.identity}>
                        <h3 className={styles.cardName}>{displayText(listing.name, locale)}</h3>
                        <ul className={styles.tags}>
                          {listing.category ? (
                            <li className={styles.tag}>{displayText(listing.category, locale)}</li>
                          ) : (
                            <li className={`${styles.tag} ${styles.tagPending}`}>{t("categoryPending")}</li>
                          )}
                        </ul>
                      </div>
                    </div>

                    <div className={styles.offer}>
                      <span className={styles.offerLabel}>{t("primaryOffer")}</span>
                      <p className={styles.offerTitle}>{displayText(mainOffer.title, locale)}</p>
                      <p className={styles.offerMeta}>
                        <MerchantIcon name="idCard" size={18} className={styles.offerMetaIcon} />
                        <span>
                          {t("eligibility")}：
                          <span className={mainOffer.eligibility ? undefined : styles.pending}>
                            {mainOffer.eligibility ? displayText(mainOffer.eligibility, locale) : t("pending")}
                          </span>
                        </span>
                      </p>
                    </div>

                    <div className={styles.cardFooter}>
                      <span>{listing.offers.length > 1 ? t("moreOffers", { count: listing.offers.length - 1 }) : ""}</span>
                      <span className={styles.cta}>
                        {t("viewDetails")}
                        <MerchantIcon name="arrowRight" size={18} />
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
