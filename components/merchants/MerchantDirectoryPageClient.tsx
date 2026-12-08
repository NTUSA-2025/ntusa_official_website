"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { displayText, pickRandomMerchant, searchMerchants, type MerchantListing } from "@/lib/merchants";
import MerchantIcon from "./MerchantIcon";
import MerchantMapResults from "./MerchantMapResults";
import styles from "./merchants.module.css";

export type MerchantView = "list" | "map";

/** List / map switch. The view lives in the URL so Back and reload keep the same view. */
function ViewToggle({ view }: { view: MerchantView }) {
  const t = useTranslations("merchants");
  return (
    <nav className={styles.viewToggle} aria-label={t("viewLabel")}>
      <Link href="/merchants" scroll={false} className={styles.viewOption} aria-current={view === "list" ? "page" : undefined}>
        <MerchantIcon name="list" size={18} />
        {t("viewList")}
      </Link>
      <Link href="/merchants?view=map" scroll={false} className={styles.viewOption} aria-current={view === "map" ? "page" : undefined}>
        <MerchantIcon name="map" size={18} />
        {t("viewMap")}
      </Link>
    </nav>
  );
}

function MerchantCard({ listing, locale, fromMap }: { listing: MerchantListing; locale: string; fromMap: boolean }) {
  const t = useTranslations("merchants");
  const mainOffer = listing.offers[0];
  return (
    <Link className={styles.card} href={`/merchants/${encodeURIComponent(listing.id)}${fromMap ? "?from=map" : ""}`}>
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
  );
}

export default function MerchantDirectoryPageClient({
  listings,
  locale,
  view = "list",
}: {
  listings: MerchantListing[];
  locale: string;
  view?: MerchantView;
}) {
  const t = useTranslations("merchants");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [randomPickId, setRandomPickId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const randomPickButtonRef = useRef<HTMLButtonElement>(null);
  const randomPickTitleRef = useRef<HTMLHeadingElement>(null);
  const categories = useMemo(() => [...new Map(listings.flatMap((listing) => listing.category ? [[listing.category.zh, listing.category] as const] : [])).values()], [listings]);
  const results = useMemo(() => searchMerchants(listings, query, category), [listings, query, category]);
  const hasConditions = query.trim() !== "" || category !== null;
  // The draw follows the current search and category, so a pick that no longer matches disappears.
  const randomPickListing = randomPickId ? results.find((listing) => listing.id === randomPickId) ?? null : null;

  const drawRandomPick = () => {
    const pick = pickRandomMerchant(results, randomPickListing?.id ?? null);
    if (!pick) return;
    setRandomPickId(pick.id);
    // Move focus to the result so keyboard and screen-reader users land on the new pick.
    requestAnimationFrame(() => randomPickTitleRef.current?.focus());
  };

  const closeRandomPick = () => {
    setRandomPickId(null);
    randomPickButtonRef.current?.focus();
  };

  const resetAll = () => {
    setQuery("");
    setCategory(null);
    searchRef.current?.focus();
  };

  const countText = t(hasConditions ? "resultCountFound" : "resultCountAll", { count: results.length });
  const header = (text: string) => (
    <>
      <div className={styles.resultsHeader}>
        <h2 className={styles.visuallyHidden}>{t("resultsTitle")}</h2>
        <p className={styles.count} aria-live="polite">{text}</p>
        <div className={styles.headerActions}>
          {results.length > 0 && (
            <button
              ref={randomPickButtonRef}
              type="button"
              className={styles.randomPickButton}
              onClick={drawRandomPick}
              aria-describedby="merchant-random-pick-hint"
            >
              <MerchantIcon name="dice" size={18} />
              {t("randomPick")}
              <span id="merchant-random-pick-hint" className={styles.visuallyHidden}>{t("randomPickHint", { count: results.length })}</span>
            </button>
          )}
          {listings.length > 0 && <ViewToggle view={view} />}
        </div>
      </div>
      {randomPickListing && (
        <section className={styles.randomPickPanel} aria-labelledby="merchant-random-pick-title">
          <div className={styles.randomPickHead}>
            <h2 id="merchant-random-pick-title" ref={randomPickTitleRef} tabIndex={-1} className={styles.randomPickTitle}>
              <MerchantIcon name="dice" size={20} />
              {t("randomPickResultTitle")}
            </h2>
            <button type="button" className={styles.randomPickClose} aria-label={t("randomPickClose")} onClick={closeRandomPick}>
              <MerchantIcon name="close" size={18} />
            </button>
          </div>
          <div key={randomPickListing.id} className={styles.randomPickCard}>
            <MerchantCard listing={randomPickListing} locale={locale} fromMap={view === "map"} />
          </div>
          {results.length > 1 && (
            <button type="button" className={styles.outlineButton} onClick={drawRandomPick}>
              <MerchantIcon name="dice" size={18} />
              {t("randomPickAgain")}
            </button>
          )}
        </section>
      )}
    </>
  );
  const list = (items: MerchantListing[], compact = false) => (
    <ul className={compact ? `${styles.list} ${styles.listCompact}` : styles.list}>
      {items.map((listing) => (
        <li key={listing.id}>
          <MerchantCard listing={listing} locale={locale} fromMap={view === "map"} />
        </li>
      ))}
    </ul>
  );

  let content: ReactNode;
  if (results.length === 0) {
    content = (
      <>
        {header(countText)}
        <div className={styles.empty}>
          <p>{listings.length === 0 ? t("noPublished") : t("noResults")}</p>
          {listings.length > 0 && (
            <button type="button" className={styles.outlineButton} onClick={resetAll}>{t("clearFilters")}</button>
          )}
        </div>
      </>
    );
  } else if (view === "map") {
    content = (
      <MerchantMapResults
        results={results}
        locale={locale}
        fallbackCount={countText}
        renderHeader={header}
        renderList={(items) => list(items, true)}
      />
    );
  } else {
    content = (
      <>
        {header(countText)}
        {list(results)}
      </>
    );
  }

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

        {content}
      </div>
    </section>
  );
}
