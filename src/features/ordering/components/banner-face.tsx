import { ArrowRight } from "lucide-react";
import Image from "next/image";

/** The card itself; its width is up to the place it sits in. */
export const bannerCard =
  "sheen relative flex min-h-40 overflow-hidden rounded-xl bg-forest text-on-forest shadow-raised inset-shadow-edge";

/**
 * What is on an offer banner: words on the start side, a product on the end side. The app and
 * the control panel's preview draw the same thing.
 */
export function BannerFace({
  title,
  subtitle,
  image,
  action,
  priority = false,
}: {
  title: string;
  subtitle: string | null;
  /** Address of the picture. */
  image: string | null;
  /** The words on the button. */
  action: string;
  priority?: boolean;
}) {
  return (
    <>
      <div className="relative z-10 flex w-[58%] flex-col justify-between gap-3 p-4">
        <div>
          <p className="font-heading text-xl leading-tight font-bold">{title}</p>
          {subtitle ? (
            <p className="mt-1 line-clamp-2 text-sm text-on-forest/80">{subtitle}</p>
          ) : null}
        </div>
        <span className="inline-flex h-9 w-fit items-center gap-1.5 rounded-full bg-awning px-3.5 text-sm font-bold text-on-awning">
          {action}
          <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
        </span>
      </div>
      {/* A real product photo, whole and on white, as on a shelf: never cropped. */}
      <span className="absolute end-3 top-1/2 size-32 -translate-y-1/2 overflow-hidden rounded-2xl bg-surface shadow-raised ring-2 ring-surface/40">
        {image ? (
          <Image
            src={image}
            alt=""
            fill
            sizes="128px"
            priority={priority}
            className="object-contain p-1.5"
          />
        ) : null}
      </span>
    </>
  );
}
