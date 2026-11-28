import { cn } from "cn";
import { useId } from "react";
import type * as React from "react";
import {
  type Gradient,
  iconPaint,
  iconTile,
  logoColors,
  type MarkPaint,
  mark,
  markPaint,
  tile,
  wordmark,
} from "@/lib/brand/logo-art";

function GradientDef({ id, paint }: { id: string; paint: Gradient }) {
  return (
    <linearGradient
      id={id}
      gradientUnits="userSpaceOnUse"
      x1={paint.x1}
      y1={paint.y1}
      x2={paint.x2}
      y2={paint.y2}
    >
      <stop offset="0" stopColor={paint.from} />
      <stop offset="1" stopColor={paint.to} />
    </linearGradient>
  );
}

/**
 * The mark's paths. Gradient ids are per instance: a page can hold several marks, and a
 * reference to a gradient inside a hidden one (the desktop sidebar on a phone) paints nothing.
 * `data-part` names the pieces the logo reveal animates (see `[data-logo-reveal]` in
 * globals.css); outside a reveal they are plain groups.
 */
function MarkArt({ paint = markPaint }: { paint?: MarkPaint }) {
  const uid = useId().replace(/[^\w-]/g, "");
  const fold = `${uid}-fold`;
  const awning = `${uid}-awning`;
  const stripes = `${uid}-stripes`;
  return (
    <>
      <defs>
        <GradientDef id={fold} paint={paint.fold} />
        <GradientDef id={awning} paint={paint.awning} />
        <GradientDef id={stripes} paint={paint.stripes} />
      </defs>
      {mark.speedLines.map((d, index) => (
        <path
          key={d}
          data-part="speed"
          style={{ "--i": index } as React.CSSProperties}
          fill={paint.body}
          d={d}
        />
      ))}
      <g data-part="cart">
        <path fill={paint.body} d={mark.frame} />
        {mark.wheels.map((d) => (
          <path key={d} fill={paint.body} d={d} />
        ))}
        <path data-part="fold" fill={`url(#${fold})`} d={mark.fold} />
      </g>
      <g data-part="awning">
        <path fill={`url(#${awning})`} d={mark.awning} />
        <path fill={`url(#${stripes})`} d={mark.stripes} />
      </g>
    </>
  );
}

/** The app icon: brand-green tile, a soft top-left light and the white mark. */
function IconTile() {
  const uid = useId().replace(/[^\w-]/g, "");
  const { color, cx, cy, r, opacity } = iconTile.light;
  return (
    <>
      <defs>
        <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="1" y2="1">
          {iconTile.background.map((stop) => (
            <stop key={stop.offset} offset={stop.offset} stopColor={stop.color} />
          ))}
        </linearGradient>
        <radialGradient id={`${uid}-light`} cx={cx} cy={cy} r={r}>
          <stop offset="0" stopColor={color} stopOpacity={opacity} />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width={tile.size} height={tile.size} rx={tile.radius} fill={`url(#${uid}-bg)`} />
      <rect width={tile.size} height={tile.size} rx={tile.radius} fill={`url(#${uid}-light)`} />
      <g transform={`translate(${tile.x} ${tile.y})`}>
        <MarkArt paint={iconPaint} />
      </g>
    </>
  );
}

type LogoMarkProps = Omit<React.ComponentProps<"svg">, "children"> & {
  /** Accessible name. Leave it out when the wordmark or a labelled link already names it. */
  title?: string;
  /**
   * `tile`: the white mark on its green rounded tile, the app icon itself (any surface).
   * `bare`: the mark alone in its own colours, for black surfaces such as the brand panel.
   */
  variant?: "tile" | "bare";
};

/** The official TezDukan mark. Its colours are the logo's own and never themed. */
function LogoMark({ className, title, variant = "tile", ...props }: LogoMarkProps) {
  const onTile = variant === "tile";
  return (
    <svg
      viewBox={onTile ? `0 0 ${tile.size} ${tile.size}` : `0 0 ${mark.width} ${mark.height}`}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      className={cn("shrink-0", onTile ? "size-10" : "h-10 w-auto", className)}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      {onTile ? <IconTile /> : <MarkArt />}
    </svg>
  );
}

/**
 * "TezDukan" in the logo's lettering. On light surfaces "Dukan" takes a deeper shade of the
 * logo's mint so it stays readable on white; on dark surfaces it is the logo's own mint.
 */
function Wordmark({
  className,
  tone = "auto",
  ...props
}: Omit<React.ComponentProps<"svg">, "children"> & { tone?: "auto" | "onDark" }) {
  const onDark = tone === "onDark";
  return (
    <svg
      viewBox={`0 0 ${wordmark.width} ${wordmark.height}`}
      role="img"
      aria-label="TezDukan"
      className={cn("h-5 w-auto shrink-0", className)}
      {...props}
    >
      <path d={wordmark.tez} className={onDark ? "fill-on-brand-panel" : "fill-(--wordmark-tez)"} />
      <path
        d={wordmark.dukan}
        fill={onDark ? logoColors.mint : undefined}
        className={onDark ? undefined : "fill-(--wordmark-dukan)"}
      />
    </svg>
  );
}

/** Mark and wordmark side by side. Brand artwork is not mirrored in right-to-left layouts. */
function Logo({
  className,
  markClassName,
  wordmarkClassName,
}: {
  className?: string;
  markClassName?: string;
  wordmarkClassName?: string;
}) {
  return (
    <span dir="ltr" className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark className={markClassName} />
      <Wordmark className={wordmarkClassName} />
    </span>
  );
}

export { Logo, LogoMark, Wordmark };
