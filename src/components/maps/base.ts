import type * as Leaflet from "leaflet";
import { publicEnv } from "@/lib/env";

export type MapPoint = { lat: number; lng: number };

/** Close enough to tell one house from the next. */
export const STREET_ZOOM = 17;

// OpenStreetMap asks for a link to its copyright page wherever its tiles are shown.
const attribution = publicEnv.NEXT_PUBLIC_MAP_TILE_URL.includes("openstreetmap.org")
  ? `<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">${publicEnv.NEXT_PUBLIC_MAP_ATTRIBUTION}</a>`
  : publicEnv.NEXT_PUBLIC_MAP_ATTRIBUTION;

/** A map in this element, with the streets on it; the same for every map in the app. */
export function openMap(
  leaflet: typeof Leaflet,
  element: HTMLElement,
  { centre, zoom }: { centre: MapPoint; zoom: number },
): Leaflet.Map {
  const map = leaflet.map(element, {
    center: [centre.lat, centre.lng],
    zoom,
    minZoom: 6,
    maxZoom: 19,
    zoomControl: false,
  });
  // Leaflet's default credit carries a flag emoji; the map data's credit is what matters.
  map.attributionControl.setPrefix(false);
  leaflet
    .tileLayer(publicEnv.NEXT_PUBLIC_MAP_TILE_URL, {
      attribution,
      maxZoom: 19,
      // Sharper streets on phone screens.
      detectRetina: true,
      // Tiles fetched with CORS can be cached by the service worker.
      crossOrigin: true,
    })
    .addTo(map);
  return map;
}

/**
 * The look of the element Leaflet draws in. Leaflet adds its own classes to it. React rewrites the
 * whole class attribute whenever its own list changes, which would wipe them, so this list never
 * changes: the fade-in hangs off the wrapper's data-ready instead (`group`).
 */
export const mapCanvas = [
  "size-full bg-subtle font-sans opacity-0 transition-opacity duration-200 ease-out outline-none group-data-[ready=true]:opacity-100 motion-reduce:transition-none",
  "focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset",
  "[&_.leaflet-control-attribution]:rounded-ss-md [&_.leaflet-control-attribution]:bg-surface/85 [&_.leaflet-control-attribution]:px-1.5 [&_.leaflet-control-attribution]:text-xs [&_.leaflet-control-attribution]:text-muted",
  "[&_.leaflet-control-attribution_a]:text-ink",
].join(" ");
