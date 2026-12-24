"use client";

import "leaflet/dist/leaflet.css";
import { cn } from "cn";
import type { Circle, Map as LeafletMap } from "leaflet";
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { mapCanvas, type MapPoint, openMap, STREET_ZOOM } from "./base";
import { ZoomButtons } from "./zoom-buttons";

export type { MapPoint };
export type PinMapHandle = {
  /**
   * Centres the map (and so the pin) on a point, zooming in to street level if needed.
   * False when the map has not loaded yet, so the caller can carry on without it.
   */
  moveTo: (point: MapPoint, closest?: number) => boolean;
};

/**
 * A map with the pin fixed in the middle: the person slides the map under it until the pin
 * sits on their door, the way delivery apps do it. That is more exact than tapping, and the
 * pin is never under a thumb. Leaflet loads only when a screen with a map opens.
 */
export function PinMap({
  ref,
  initial,
  initialZoom = STREET_ZOOM,
  onSettle,
  onMoveStart,
  radiusM = null,
  label,
  className,
  children,
}: {
  ref?: Ref<PinMapHandle>;
  initial: MapPoint;
  initialZoom?: number;
  /** Where the pin is once the map stops moving. */
  onSettle: (point: MapPoint) => void;
  onMoveStart?: () => void;
  /** Draws how far around the pin something reaches, in metres. */
  radiusM?: number | null;
  /** What the map is for, read to screen-reader users. */
  label: string;
  className?: string;
  /** Extra controls drawn over the map. */
  children?: ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const circle = useRef<Circle | null>(null);
  const [ready, setReady] = useState(false);
  const [moving, setMoving] = useState(false);
  // The map is created once; later renders must not rebuild it, so these live in refs.
  const start = useRef({ initial, initialZoom });
  const handlers = useRef({ onSettle, onMoveStart });
  useEffect(() => {
    handlers.current = { onSettle, onMoveStart };
  }, [onSettle, onMoveStart]);

  useEffect(() => {
    let cancelled = false;
    let created: LeafletMap | null = null;
    let observer: ResizeObserver | null = null;
    void (async () => {
      const leaflet = await import("leaflet");
      const element = container.current;
      if (cancelled || !element) return;
      const { initial, initialZoom } = start.current;
      created = openMap(leaflet, element, { centre: initial, zoom: initialZoom });
      created.on("movestart", () => {
        setMoving(true);
        handlers.current.onMoveStart?.();
      });
      created.on("move", () => {
        const centre = created?.getCenter();
        if (centre) circle.current?.setLatLng(centre);
      });
      created.on("moveend", () => {
        setMoving(false);
        const centre = created?.getCenter();
        if (centre) handlers.current.onSettle({ lat: centre.lat, lng: centre.lng });
      });
      // The keyboard opening or the screen turning changes the map's box.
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
      circle.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let stale = false;
    void import("leaflet").then((leaflet) => {
      const current = map.current;
      if (stale || !current) return;
      if (!radiusM || radiusM <= 0) {
        circle.current?.remove();
        circle.current = null;
      } else if (circle.current) {
        circle.current.setRadius(radiusM);
      } else {
        circle.current = leaflet
          .circle(current.getCenter(), {
            radius: radiusM,
            weight: 2,
            interactive: false,
            className: "fill-primary stroke-primary",
          })
          .addTo(current);
      }
    });
    return () => {
      stale = true;
    };
  }, [ready, radiusM]);

  useImperativeHandle(
    ref,
    () => ({
      moveTo: (point, closest = STREET_ZOOM) => {
        const current = map.current;
        if (!current) return false;
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        current.setView([point.lat, point.lng], Math.max(current.getZoom(), closest), {
          animate: !calm,
        });
        return true;
      },
    }),
    [],
  );

  return (
    // isolate: Leaflet's own layers use large z-indexes, which must stay inside the map.
    <div
      dir="ltr"
      data-ready={ready}
      className={cn(
        "group relative isolate overflow-hidden rounded-xl border border-border/70 bg-subtle",
        className,
      )}
    >
      <div ref={container} role="application" aria-label={label} className={mapCanvas} />

      {/* The pin: its tip marks the exact spot. It lifts while the map moves. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-[450] flex items-center justify-center"
      >
        <div className="relative -translate-y-1/2">
          <svg
            viewBox="0 0 40 52"
            className={cn(
              "h-13 w-10 drop-shadow-md transition-transform duration-150 ease-out motion-reduce:transition-none",
              moving ? "-translate-y-2" : "translate-y-0",
            )}
          >
            <path
              d="M20 1.5C9.8 1.5 1.5 9.7 1.5 19.8c0 13.4 16 28.6 17.4 30 .6.6 1.6.6 2.2 0 1.4-1.4 17.4-16.6 17.4-30C38.5 9.7 30.2 1.5 20 1.5Z"
              fill="var(--awning)"
              stroke="var(--surface)"
              strokeWidth="2"
            />
            <circle cx="20" cy="19.5" r="6.5" fill="var(--surface)" />
          </svg>
          <span
            className={cn(
              "absolute start-1/2 -bottom-1 h-1.5 w-4 -translate-x-1/2 rounded-full bg-ink/30 transition-transform duration-150 ease-out motion-reduce:transition-none",
              moving ? "scale-75" : "scale-100",
            )}
          />
        </div>
      </div>

      <ZoomButtons onIn={() => map.current?.zoomIn()} onOut={() => map.current?.zoomOut()} />

      {children ? <div className="absolute inset-x-3 top-3 z-[1000] me-16">{children}</div> : null}
    </div>
  );
}
