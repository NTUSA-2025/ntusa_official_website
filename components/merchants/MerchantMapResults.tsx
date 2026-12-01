"use client";

import { Component, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { displayText, type MerchantListing } from "@/lib/merchants";
import type { LocatedListing, MerchantMapHandle } from "./MerchantMap";
import styles from "./merchants.module.css";

function MapLoading() {
  const t = useTranslations("merchants");
  return <div className={styles.mapMessage}>{t("mapLoading")}</div>;
}

// Leaflet touches `window`, and only map viewers should download it.
const MerchantMap = dynamic(() => import("./MerchantMap"), { ssr: false, loading: () => <MapLoading /> });

class MapErrorBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function splitByLocation(listings: MerchantListing[]) {
  const located: LocatedListing[] = [];
  const unlocated: MerchantListing[] = [];
  for (const listing of listings) {
    if (listing.location) located.push({ listing, position: listing.location });
    else unlocated.push(listing);
  }
  return { located, unlocated };
}

/**
 * Map view: pins for the current results, with the card list below limited to merchants inside the
 * visible map area. Merchants without coordinates are called out instead of silently disappearing.
 */
export default function MerchantMapResults({
  results,
  locale,
  fallbackCount,
  renderHeader,
  renderList,
}: {
  results: MerchantListing[];
  locale: string;
  /** Count text used when no merchant has coordinates yet. */
  fallbackCount: string;
  renderHeader: (countText: string) => ReactNode;
  renderList: (items: MerchantListing[]) => ReactNode;
}) {
  const t = useTranslations("merchants");
  const { located, unlocated } = useMemo(() => splitByLocation(results), [results]);
  const [visibleIds, setVisibleIds] = useState<ReadonlySet<string> | null>(null);
  const mapRef = useRef<MerchantMapHandle>(null);

  const inView = visibleIds ? located.filter((item) => visibleIds.has(item.listing.id)) : located;
  const unlocatedNames = unlocated.slice(0, 3).map((listing) => displayText(listing.name, locale)).join(t("listSeparator"));

  return (
    <>
      {renderHeader(located.length > 0 ? t("mapInView", { count: inView.length }) : fallbackCount)}
      <div className={styles.mapLayout}>
        <div className={styles.mapColumn}>
          <MapErrorBoundary
            fallback={(
              <div className={styles.mapMessage} role="alert">
                <p>{t("mapFailed")}</p>
                <button type="button" className={styles.outlineButton} onClick={() => window.location.reload()}>{t("retry")}</button>
              </div>
            )}
          >
            <MerchantMap ref={mapRef} located={located} locale={locale} onVisibleChange={setVisibleIds} />
          </MapErrorBoundary>

          {inView.length < located.length && (
            <button type="button" className={`${styles.outlineButton} ${styles.showAll}`} onClick={() => mapRef.current?.showAll()}>
              {t("mapShowAll", { count: located.length })}
            </button>
          )}

          {unlocated.length > 0 && (
            <p className={styles.mapNotice}>
              {t("mapUnlocated", { count: unlocated.length, names: `${unlocatedNames}${unlocated.length > 3 ? t("listMore") : ""}` })}
              {" "}
              <Link href="/merchants" scroll={false}>{t("mapUnlocatedLink")}</Link>
            </p>
          )}
        </div>

        <div className={styles.mapListColumn}>
          {inView.length > 0
            ? renderList(inView.map((item) => item.listing))
            : located.length > 0 && <p className={styles.mapNotice}>{t("mapNoneInView")}</p>}
        </div>
      </div>
    </>
  );
}
