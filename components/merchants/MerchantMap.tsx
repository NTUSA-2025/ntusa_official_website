"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import Link from "next/link";
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { useTranslations } from "next-intl";
import { displayText, type LatLng, type MerchantListing } from "@/lib/merchants";
import MerchantIcon from "./MerchantIcon";
import styles from "./merchants.module.css";

/**
 * Base map: National Land Surveying and Mapping Center "Taiwan e-Map".
 * Free, no API key, Open Government Data License — the attribution must stay visible.
 */
const MAP_TILE_URL = "https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}";
const MAP_ATTRIBUTION = '<a href="https://maps.nlsc.gov.tw/" target="_blank" rel="noopener noreferrer">內政部國土測繪中心</a>';
const MAP_MAX_ZOOM = 19;
/** Starting view when no merchant has coordinates: NTU main campus. */
const MAP_DEFAULT_CENTER: LatLng = { lat: 25.0173, lng: 121.5398 };
const MAP_DEFAULT_ZOOM = 15;
/** Store name labels only appear when zoomed in enough to avoid overlapping text. */
const LABEL_MIN_ZOOM = 16;
const FIT_MAX_ZOOM = 17;

export interface LocatedListing {
  listing: MerchantListing;
  position: LatLng;
}

export interface MerchantMapHandle {
  showAll: () => void;
}

/** Restores the last map view when returning from a detail page (cleared on full reload). */
let savedView: { center: L.LatLngTuple; zoom: number; key: string } | null = null;

const PIN_SVG =
  '<svg viewBox="0 0 32 42" aria-hidden="true" focusable="false">' +
  '<path d="M16 1C7.7 1 1 7.6 1 15.8 1 27 16 41 16 41s15-14 15-25.2C31 7.6 24.3 1 16 1Z"/>' +
  '<circle cx="16" cy="15.5" r="5.5"/></svg>';

function createPinIcon(): L.DivIcon {
  return L.divIcon({ className: styles.pin, html: PIN_SVG, iconSize: [32, 42], iconAnchor: [16, 41], tooltipAnchor: [0, -40] });
}

function fitToResults(map: L.Map, located: LocatedListing[], animate: boolean) {
  const points = located.map((item) => L.latLng(item.position.lat, item.position.lng));
  const [first] = points;
  if (!first) map.setView([MAP_DEFAULT_CENTER.lat, MAP_DEFAULT_CENTER.lng], MAP_DEFAULT_ZOOM, { animate });
  else if (points.length === 1) map.setView(first, FIT_MAX_ZOOM, { animate });
  else map.fitBounds(L.latLngBounds(points), { padding: [48, 48], maxZoom: FIT_MAX_ZOOM, animate });
}

function visibleIds(map: L.Map, located: LocatedListing[]): Set<string> {
  const bounds = map.getBounds();
  return new Set(located.filter((item) => bounds.contains([item.position.lat, item.position.lng])).map((item) => item.listing.id));
}

/**
 * Partner merchant map (Leaflet). Pins work with mouse, touch, and keyboard (Tab to a pin, Enter to select);
 * the selected merchant appears as a small card at the bottom of the map. Scroll-wheel zoom is enabled only
 * after the map is focused, so scrolling the page never zooms by accident.
 */
export default function MerchantMap({
  located,
  locale,
  onVisibleChange,
  ref,
}: {
  located: LocatedListing[];
  locale: string;
  onVisibleChange: (ids: ReadonlySet<string>) => void;
  ref?: Ref<MerchantMapHandle>;
}) {
  const t = useTranslations("merchants");
  const containerRef = useRef<HTMLElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const markersRef = useRef(new Map<string, L.Marker>());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);

  const key = located.map((item) => item.listing.id).join(",");
  const latest = useRef({ located, onVisibleChange, key, locale });
  useLayoutEffect(() => {
    latest.current = { located, onVisibleChange, key, locale };
  });
  const zoomTitles = useRef({ zoomIn: t("mapZoomIn"), zoomOut: t("mapZoomOut") });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const map = L.map(container, {
      center: [MAP_DEFAULT_CENTER.lat, MAP_DEFAULT_CENTER.lng],
      zoom: MAP_DEFAULT_ZOOM,
      maxZoom: MAP_MAX_ZOOM,
      zoomControl: false,
      scrollWheelZoom: false,
      zoomAnimation: !reduceMotion,
      fadeAnimation: !reduceMotion,
      markerZoomAnimation: !reduceMotion,
    });
    L.control.zoom({ zoomInTitle: zoomTitles.current.zoomIn, zoomOutTitle: zoomTitles.current.zoomOut }).addTo(map);
    map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>');
    // The site sends COEP: require-corp. NLSC tiles have no CORP header but do allow CORS (`*`),
    // so they must be requested in CORS mode or the browser blocks every tile.
    L.tileLayer(MAP_TILE_URL, { attribution: MAP_ATTRIBUTION, maxZoom: MAP_MAX_ZOOM, crossOrigin: true })
      .on("tileerror", () => setTilesFailed(true))
      .addTo(map);

    map.on("focus", () => map.scrollWheelZoom.enable());
    map.on("blur", () => map.scrollWheelZoom.disable());
    map.on("click", () => setSelectedId(null));
    map.on("moveend", () => {
      const { located: current, onVisibleChange: report, key: currentKey } = latest.current;
      report(visibleIds(map, current));
      const center = map.getCenter();
      savedView = { center: [center.lat, center.lng], zoom: map.getZoom(), key: currentKey };
      container.classList.toggle(styles.hideLabels, map.getZoom() < LABEL_MIN_ZOOM);
    });

    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    const markers = markersRef.current;
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      markers.clear();
    };
  }, []);

  // Redraw pins when the search or category changes, then fit the map to the results.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    const { located: current, onVisibleChange: report, locale: currentLocale } = latest.current;

    layer.clearLayers();
    markersRef.current.clear();
    for (const item of current) {
      const name = displayText(item.listing.name, currentLocale);
      const select = () => setSelectedId(item.listing.id);
      const marker = L.marker([item.position.lat, item.position.lng], { icon: createPinIcon(), title: name, keyboard: true, riseOnHover: true })
        .bindTooltip(name, { permanent: true, direction: "top", className: styles.mapLabel })
        .on("click", select)
        .on("keydown", (event) => {
          const original = (event as L.LeafletKeyboardEvent).originalEvent;
          if (original.key === "Enter" || original.key === " ") {
            original.preventDefault();
            select();
          }
        })
        .addTo(layer);
      markersRef.current.set(item.listing.id, marker);
    }

    if (savedView && savedView.key === key) map.setView(savedView.center, savedView.zoom, { animate: false });
    else fitToResults(map, current, false);
    report(visibleIds(map, current));
  }, [key]);

  // Restyle the selected pin without rebuilding markers, so keyboard focus is kept.
  useEffect(() => {
    for (const [id, marker] of markersRef.current) {
      const isSelected = id === selectedId;
      marker.getElement()?.classList.toggle(styles.pinSelected, isSelected);
      marker.setZIndexOffset(isSelected ? 1000 : 0);
    }
  }, [selectedId, key]);

  useImperativeHandle(ref, () => ({
    showAll: () => {
      const map = mapRef.current;
      if (map) fitToResults(map, latest.current.located, true);
    },
  }), []);

  const selected = located.find((item) => item.listing.id === selectedId) ?? null;

  return (
    // Escape is a shortcut only; the preview card has its own close button.
    <div
      className={styles.mapWrap}
      onKeyDown={(event) => {
        if (event.key === "Escape" && selected) setSelectedId(null);
      }}
    >
      <section ref={containerRef} className={styles.map} aria-label={t("mapAriaLabel")} />
      {tilesFailed && <output className={styles.tileError}>{t("mapTilesFailed")}</output>}
      <div className={styles.previewSlot} aria-live="polite">
        {selected && (
          <div className={styles.preview}>
            <div className={styles.previewBody}>
              <p className={styles.previewName}>{displayText(selected.listing.name, locale)}</p>
              <p className={styles.previewOffer}>{displayText(selected.listing.offers[0].title, locale)}</p>
              <Link className={styles.previewLink} href={`/merchants/${encodeURIComponent(selected.listing.id)}?from=map`}>
                {t("viewDetails")}
                <MerchantIcon name="arrowRight" size={18} />
              </Link>
            </div>
            <button type="button" className={styles.previewClose} aria-label={t("mapClosePreview")} onClick={() => setSelectedId(null)}>
              <MerchantIcon name="close" size={20} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
