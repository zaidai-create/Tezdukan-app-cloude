"use client";

import { MapPin } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { PinMap, type PinMapHandle } from "@/components/maps/pin-map";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseSpot } from "../core/fields";
import { ClearButton, type FieldProps } from "./fields";

// Where the map opens before there is a pin: the middle of Hyderabad.
const START = { lat: 25.396, lng: 68.3578 };

/** The zoom at which a circle this wide fills about two thirds of the box. */
const zoomFor = (radiusM: number, lat: number) =>
  Math.min(
    17,
    Math.max(
      6,
      Math.floor(
        Math.log2((156_543 * Math.cos((lat * Math.PI) / 180) * 80) / Math.max(radiusM, 1)),
      ),
    ),
  );

/**
 * A place on the map: slide the map under the pin, or paste the numbers (or the link) from
 * Google Maps. The map stays still until someone says they want to move the pin, so scrolling
 * the form never moves a dukan.
 */
export function SpotBox({
  spec,
  id,
  value,
  onChange,
  invalid,
  disabled,
  others,
}: FieldProps<"spot">) {
  const t = useTranslations("admin.form");
  const map = useRef<PinMapHandle>(null);
  const [moving, setMoving] = useState(false);
  const text = typeof value === "string" ? value : "";
  const spot = parseSpot(text);
  const far = spec.radius ? Number(others?.[spec.radius]) * 1000 : 0;
  const radiusM = Number.isFinite(far) && far > 0 ? far : null;
  const [start] = useState(() => spot ?? START);
  const [zoom] = useState(() => (radiusM ? zoomFor(radiusM, start.lat) : spot ? 16 : 12));

  const write = (point: { lat: number; lng: number }) =>
    onChange(`${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}`);

  return (
    <div className="grid grid-cols-1 gap-2">
      <div className="flex gap-2">
        <Input
          id={id}
          dir="ltr"
          value={text}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          placeholder={t("spotPlaceholder")}
          className="num"
          onChange={(event) => {
            const typed = event.target.value;
            const point = parseSpot(typed);
            // A pasted link becomes the two numbers, so everyone sees what will be saved.
            onChange(point && /[^\d\s.,-]/.test(typed) ? `${point.lat}, ${point.lng}` : typed);
            if (point) map.current?.moveTo(point, radiusM ? 0 : 16);
          }}
        />
        {text ? <ClearButton onClear={() => onChange("")} /> : null}
      </div>
      <PinMap
        ref={map}
        initial={start}
        initialZoom={zoom}
        radiusM={radiusM}
        label={spec.label}
        className="h-60"
        onSettle={(point) => {
          if (moving) write(point);
        }}
      >
        {moving ? (
          <p className="w-fit max-w-full rounded-full bg-surface/95 px-3 py-1.5 text-sm font-semibold text-ink shadow-raised">
            {t("spotSlide")}
          </p>
        ) : null}
      </PinMap>
      {moving ? null : (
        <div className="relative z-10 -mt-[248px] flex h-60 items-end justify-center rounded-xl p-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled}
            className="shadow-raised"
            onClick={() => {
              setMoving(true);
              if (!spot) write(start);
            }}
          >
            <MapPin aria-hidden strokeWidth={1.75} />
            {spot ? t("spotMove") : t("spotPut")}
          </Button>
        </div>
      )}
    </div>
  );
}
