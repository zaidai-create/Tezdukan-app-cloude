"use client";

import "leaflet/dist/leaflet.css";
import { cn } from "cn";
import type { Map as LeafletMap, Marker, Polyline } from "leaflet";
import { Expand } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { mapCanvas, type MapPoint, openMap } from "./base";
import { mapButton, ZoomButtons } from "./zoom-buttons";

export type MapMarker = MapPoint & {
  id: string;
  /** Read aloud, and shown when the mouse rests on it. */
  label: string;
  face: ReactNode;
  /** Higher ones lie on top. */
  rank?: number;
};
export type MapLine = { id: string; from: MapPoint; to: MapPoint; className: string };

type Drawn = { marker: Marker; element: HTMLElement };

/**
 * A map with many places on it. The faces are ordinary React elements, drawn into the elements
 * Leaflet moves around, so they follow the app's colours and change without a new marker.
 */
export function PointsMap({
  markers,
  lines = [],
  centre,
  chosen,
  onChoose,
  label,
  className,
}: {
  markers: MapMarker[];
  lines?: MapLine[];
  /** Where to look when there is nothing on the map yet. */
  centre: MapPoint;
  chosen?: string | null;
  onChoose?: (id: string) => void;
  /** What the map is for, read to screen-reader users. */
  label: string;
  className?: string;
}) {
  const t = useTranslations("map");
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const drawn = useRef(new Map<string, Drawn>());
  const strokes = useRef(new Map<string, Polyline>());
  const [ready, setReady] = useState(false);
  const [faces, setFaces] = useState<Record<string, HTMLElement>>({});
  const start = useRef(centre);
  const choose = useRef(onChoose);
  useEffect(() => {
    choose.current = onChoose;
  }, [onChoose]);

  useEffect(() => {
    let cancelled = false;
    let created: LeafletMap | null = null;
    let observer: ResizeObserver | null = null;
    const [points, paths] = [drawn.current, strokes.current];
    void (async () => {
      const leaflet = await import("leaflet");
      const element = container.current;
      if (cancelled || !element) return;
      created = openMap(leaflet, element, { centre: start.current, zoom: 12 });
      observer = new ResizeObserver(() => created?.invalidateSize());
      observer.observe(element);
      map.current = created;
      setReady(true);
    })();
    return () => {
      cancelled = true;
      observer?.disconnect();
      created?.remove();
      map.current = null;
      points.clear();
      paths.clear();
    };
  }, []);

  const showAll = useCallback(async (places: MapPoint[]) => {
    const leaflet = await import("leaflet");
    if (!map.current || places.length === 0) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    map.current.fitBounds(
      leaflet.latLngBounds(places.map((place) => [place.lat, place.lng] as [number, number])),
      { padding: [44, 44], maxZoom: 16, animate: !calm },
    );
  }, []);

  useEffect(() => {
    if (!ready) return;
    let stale = false;
    void import("leaflet").then((leaflet) => {
      const current = map.current;
      if (stale || !current) return;
      const first = drawn.current.size === 0;
      const wanted = new Set(markers.map((item) => item.id));
      for (const [id, item] of drawn.current) {
        if (wanted.has(id)) continue;
        item.marker.remove();
        drawn.current.delete(id);
      }
      for (const item of markers) {
        const known = drawn.current.get(item.id);
        if (known) {
          known.marker.setLatLng([item.lat, item.lng]).setZIndexOffset((item.rank ?? 0) * 1000);
          known.element.setAttribute("aria-label", item.label);
          known.element.title = item.label;
          continue;
        }
        const element = document.createElement("div");
        element.setAttribute("aria-label", item.label);
        element.title = item.label;
        element.className = "size-11 flex items-center justify-center";
        const marker = leaflet
          .marker([item.lat, item.lng], {
            icon: leaflet.divIcon({ html: element, className: "", iconSize: [44, 44] }),
            zIndexOffset: (item.rank ?? 0) * 1000,
            keyboard: true,
          })
          .on("click", () => choose.current?.(item.id))
          .addTo(current);
        drawn.current.set(item.id, { marker, element });
      }
      const paths = new Set(lines.map((item) => item.id));
      for (const [id, line] of strokes.current) {
        if (paths.has(id)) continue;
        line.remove();
        strokes.current.delete(id);
      }
      for (const item of lines) {
        const ends: [number, number][] = [
          [item.from.lat, item.from.lng],
          [item.to.lat, item.to.lng],
        ];
        strokes.current.get(item.id)?.remove();
        strokes.current.set(
          item.id,
          leaflet
            .polyline(ends, {
              weight: 3,
              dashArray: "2 8",
              lineCap: "round",
              interactive: false,
              className: item.className,
            })
            .addTo(current),
        );
      }
      setFaces(
        Object.fromEntries([...drawn.current].map(([id, item]) => [id, item.element] as const)),
      );
      // Only once: after that the map stays where the person left it.
      if (first) void showAll(markers);
    });
    return () => {
      stale = true;
    };
  }, [ready, markers, lines, showAll]);

  useEffect(() => {
    const place = chosen ? drawn.current.get(chosen)?.marker.getLatLng() : null;
    const current = map.current;
    if (!place || !current || current.getBounds().pad(-0.1).contains(place)) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    current.panTo(place, { animate: !calm });
  }, [chosen, faces]);

  return (
    // isolate: Leaflet's own layers use large z-indexes, which must stay inside the map.
    <div
      dir="ltr"
      data-ready={ready}
      className={cn("group relative isolate overflow-hidden bg-subtle", className)}
    >
      <div ref={container} role="application" aria-label={label} className={mapCanvas} />
      {markers.map((item) => {
        const element = faces[item.id];
        return element ? createPortal(item.face, element, item.id) : null;
      })}
      <ZoomButtons onIn={() => map.current?.zoomIn()} onOut={() => map.current?.zoomOut()}>
        <span aria-hidden className="mx-2 h-px bg-border" />
        <button
          type="button"
          aria-label={t("showAll")}
          onClick={() => void showAll(markers)}
          className={mapButton}
        >
          <Expand aria-hidden className="size-5" strokeWidth={1.75} />
        </button>
      </ZoomButtons>
    </div>
  );
}
