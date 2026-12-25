"use client";

import { cn } from "cn";
import { Check, ChevronsUpDown, ImagePlus, LoaderCircle, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { type ReactNode, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { CommandItem } from "@/components/ui/command";
import { fieldClass, Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { storageUrl } from "@/features/ordering/images";
import { uploadImage } from "@/lib/images/upload";
import { formatPkMobileInput } from "@/lib/phone";
import type { FieldInput, FieldSpec } from "../core/fields";
import { HoursBox } from "./hours-box";
import { OptionList } from "./option-list";
import { SectionsBox } from "./sections-box";
import { SpotBox } from "./spot-box";
import { SegmentChoice } from "./segments";
import { TagsBox } from "./tags-box";

const NONE = "__none";

export type FieldProps<K extends FieldSpec["kind"] = FieldSpec["kind"]> = {
  spec: Extract<FieldSpec, { kind: K }>;
  id: string;
  value: FieldInput;
  onChange: (value: FieldInput) => void;
  invalid: boolean;
  disabled?: boolean;
  /** The other boxes of the form, for one that depends on another (a pin and its distance). */
  others?: Record<string, FieldInput>;
};

/** Label above, box, then a hint or what is wrong. A switch keeps its label beside it. */
export function Field({
  spec,
  value,
  onChange,
  problem,
  disabled,
  others,
  corner,
}: {
  spec: FieldSpec;
  value: FieldInput;
  onChange: (value: FieldInput) => void;
  problem?: string | null;
  disabled?: boolean;
  others?: Record<string, FieldInput>;
  /** Drawn at the end of the label's line (the choice of a language). */
  corner?: ReactNode;
}) {
  const id = useId();
  const note = problem ?? spec.hint;
  const noteLine = note ? (
    <p
      id={`${id}-note`}
      className={cn("text-sm text-pretty", problem ? "text-danger-ink" : "text-muted")}
    >
      {note}
    </p>
  ) : null;

  if (spec.kind === "switch") {
    return (
      <div
        data-problem={problem ? "" : undefined}
        className={cn(
          "flex items-center justify-between gap-4 py-1",
          !spec.half && "sm:col-span-2",
        )}
      >
        <div className="min-w-0">
          <label htmlFor={id} className="text-base font-semibold text-ink">
            {spec.label}
          </label>
          {noteLine}
        </div>
        <Switch
          id={id}
          checked={value === true}
          onCheckedChange={onChange}
          disabled={disabled}
          aria-describedby={note ? `${id}-note` : undefined}
        />
      </div>
    );
  }

  return (
    <div
      data-problem={problem ? "" : undefined}
      className={cn(
        "grid min-w-0 grid-cols-1 content-start gap-1.5",
        !spec.half && "sm:col-span-2",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <label htmlFor={id} className="text-sm font-semibold text-ink">
          {spec.label}
        </label>
        {corner}
      </div>
      <Box
        spec={spec}
        id={id}
        value={value}
        onChange={onChange}
        invalid={Boolean(problem)}
        disabled={disabled}
        others={others}
      />
      {noteLine}
    </div>
  );
}

function Box({ spec, ...props }: FieldProps) {
  const text = typeof props.value === "string" ? props.value : "";
  const shared = {
    id: props.id,
    disabled: props.disabled,
    "aria-invalid": props.invalid || undefined,
    "aria-describedby": `${props.id}-note`,
  };
  switch (spec.kind) {
    case "text":
      return (
        <Input
          {...shared}
          value={text}
          dir={spec.dir ?? "auto"}
          maxLength={spec.max}
          placeholder={spec.placeholder}
          autoCapitalize={spec.code ? "characters" : undefined}
          className={spec.code ? "num uppercase" : undefined}
          onChange={(event) => props.onChange(event.target.value)}
        />
      );
    case "long":
      return (
        <Textarea
          {...shared}
          value={text}
          dir={spec.dir ?? "auto"}
          maxLength={spec.max}
          rows={spec.rows ?? 3}
          onChange={(event) => props.onChange(event.target.value)}
        />
      );
    case "rupees":
      return (
        <Affixed before>
          <Input
            {...shared}
            dir="ltr"
            inputMode="decimal"
            value={text}
            placeholder={spec.placeholder}
            className="num ps-11"
            onChange={(event) => props.onChange(event.target.value)}
          />
        </Affixed>
      );
    case "number":
      return (
        <Affixed after={spec.suffix}>
          <Input
            {...shared}
            dir="ltr"
            inputMode={spec.decimals ? "decimal" : "numeric"}
            value={text}
            placeholder={spec.placeholder}
            className={cn("num", spec.suffix && "pe-16")}
            onChange={(event) => props.onChange(event.target.value)}
          />
        </Affixed>
      );
    case "phone":
      return (
        <Input
          {...shared}
          dir="ltr"
          type="tel"
          inputMode="tel"
          value={text}
          className="num rtl:text-end"
          onChange={(event) => props.onChange(formatPkMobileInput(event.target.value).value)}
        />
      );
    case "moment":
      return (
        <div className="flex gap-2">
          <Input
            {...shared}
            type="datetime-local"
            value={text}
            className="num"
            onChange={(event) => props.onChange(event.target.value)}
          />
          {text ? <ClearButton onClear={() => props.onChange("")} /> : null}
        </div>
      );
    case "day":
      return (
        <Input
          {...shared}
          type="date"
          min={spec.min}
          max={spec.max}
          value={text}
          className="num"
          onChange={(event) => props.onChange(event.target.value)}
        />
      );
    case "time":
      return (
        <div className="flex gap-2">
          <Input
            {...shared}
            type="time"
            value={text}
            className="num"
            onChange={(event) => props.onChange(event.target.value)}
          />
          {text ? <ClearButton onClear={() => props.onChange("")} /> : null}
        </div>
      );
    case "chips":
      return <ChipsBox {...props} spec={spec} />;
    case "tags":
      return <TagsBox {...props} spec={spec} />;
    case "link":
      return <LinkBox {...props} spec={spec} />;
    case "sections":
      return <SectionsBox {...props} spec={spec} />;
    case "spot":
      return <SpotBox {...props} spec={spec} />;
    case "hours":
      return <HoursBox {...props} spec={spec} />;
    case "choice":
      return <ChoiceBox {...props} spec={spec} />;
    case "pick":
      return <PickBox {...props} spec={spec} />;
    case "many":
      return <ManyBox {...props} spec={spec} />;
    case "photo":
      return <PhotoBox {...props} spec={spec} />;
    default:
      return null;
  }
}

export function ClearButton({ onClear }: { onClear: () => void }) {
  const t = useTranslations("common");
  return (
    <Button variant="ghost" size="icon" aria-label={t("clear")} onClick={onClear}>
      <X aria-hidden strokeWidth={1.75} />
    </Button>
  );
}

function Affixed({
  before = false,
  after,
  children,
}: {
  before?: boolean;
  after?: string;
  children: ReactNode;
}) {
  const t = useTranslations("admin.form");
  return (
    <div dir="ltr" className="relative">
      {before ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 start-0 flex items-center ps-3.5 text-base text-muted"
        >
          {t("rs")}
        </span>
      ) : null}
      {children}
      {after ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 end-0 flex items-center pe-3.5 text-sm text-muted"
        >
          {after}
        </span>
      ) : null}
    </div>
  );
}

/** Few short options: a segmented control. More: a menu. */
function ChoiceBox({ spec, id, value, onChange, invalid, disabled }: FieldProps<"choice">) {
  const options = spec.none ? [{ value: NONE, label: spec.none }, ...spec.options] : spec.options;
  const chosen = typeof value === "string" && value !== "" ? value : spec.none ? NONE : "";
  const set = (next: string) => onChange(next === NONE ? "" : next);
  const letters = options.reduce((sum, option) => sum + option.label.length, 0);
  if (options.length <= 4 && letters <= 36) {
    return (
      <SegmentChoice
        label={spec.label}
        options={options}
        value={chosen}
        onChange={set}
        disabled={disabled}
      />
    );
  }
  return (
    <Select value={chosen} onValueChange={set} disabled={disabled}>
      <SelectTrigger id={id} aria-invalid={invalid || undefined}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function PickBox({ spec, id, value, onChange, invalid, disabled }: FieldProps<"pick">) {
  const t = useTranslations("admin.form");
  const [open, setOpen] = useState(false);
  const listId = useId();
  const chosen = spec.options.find((option) => option.value === value);
  const choose = (next: string) => {
    onChange(next);
    setOpen(false);
  };
  return (
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          id={id}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          className={cn(
            fieldClass,
            "flex h-12 items-center justify-between gap-2 px-3.5 text-start",
          )}
        >
          <span className={cn("truncate", !chosen && "text-muted")}>
            <bdi>{chosen?.label ?? spec.none ?? spec.placeholder ?? t("choose")}</bdi>
          </span>
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-muted" strokeWidth={1.75} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        id={listId}
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-64 overflow-hidden p-0"
      >
        <OptionList
          options={spec.options}
          isChosen={(option) => option === value}
          onChoose={choose}
          lead={
            spec.none ? (
              <CommandItem value={spec.none} onSelect={() => choose("")}>
                <span className="flex-1 text-muted">{spec.none}</span>
                {chosen ? null : <Check aria-hidden className="size-5 text-primary-strong" />}
              </CommandItem>
            ) : null
          }
        />
      </PopoverContent>
    </Popover>
  );
}

/** Several areas or dukans. Nothing chosen means all of them, and the box says so. */
function ManyBox({ spec, id, value, onChange, invalid, disabled }: FieldProps<"many">) {
  const chosen = Array.isArray(value) ? value : [];
  const t = useTranslations("admin.form");
  const [open, setOpen] = useState(false);
  const listId = useId();
  const labels = spec.options.filter((option) => chosen.includes(option.value));
  const toggle = (option: string) =>
    onChange(
      chosen.includes(option) ? chosen.filter((item) => item !== option) : [...chosen, option],
    );
  return (
    <div className="grid grid-cols-1 gap-2">
      <Popover modal open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            id={id}
            disabled={disabled}
            aria-invalid={invalid || undefined}
            className={cn(
              fieldClass,
              "flex h-12 items-center justify-between gap-2 px-3.5 text-start",
            )}
          >
            <span className={cn("truncate", labels.length === 0 && "text-muted")}>
              {labels.length === 0 ? spec.all : t("chosen", { count: labels.length })}
            </span>
            <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-muted" strokeWidth={1.75} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          id={listId}
          align="start"
          className="w-(--radix-popover-trigger-width) min-w-64 overflow-hidden p-0"
        >
          <OptionList
            options={spec.options}
            isChosen={(option) => chosen.includes(option)}
            onChoose={toggle}
          />
        </PopoverContent>
      </Popover>
      {labels.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {labels.map((option) => (
            <li key={option.value}>
              <button
                type="button"
                onClick={() => toggle(option.value)}
                className="inline-flex min-h-9 items-center gap-1 rounded-full bg-primary-soft ps-3 pe-2 text-sm font-semibold text-primary-strong"
              >
                <bdi>{option.label}</bdi>
                <X aria-hidden className="size-4" strokeWidth={1.75} />
                <span className="sr-only">{t("remove")}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** A few choices side by side, any number of them. */
function ChipsBox({ spec, id, value, onChange, disabled }: FieldProps<"chips">) {
  const chosen = Array.isArray(value) ? value : [];
  return (
    <div id={id} role="group" aria-label={spec.label} className="flex flex-wrap gap-2">
      {spec.options.map((option) => {
        const on = chosen.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() =>
              onChange(
                on ? chosen.filter((item) => item !== option.value) : [...chosen, option.value],
              )
            }
            className="relative inline-flex h-10 items-center gap-1.5 rounded-full border border-border-strong/50 bg-surface px-4 text-sm font-semibold text-ink transition-colors after:absolute after:inset-x-0 after:-inset-y-1 hover:bg-subtle disabled:opacity-50 aria-pressed:border-primary aria-pressed:bg-primary-soft aria-pressed:text-primary-strong"
          >
            {on ? <Check aria-hidden className="size-4" strokeWidth={2} /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Known places by name; anything else as an address. */
function LinkBox({ spec, id, value, onChange, invalid, disabled }: FieldProps<"link">) {
  const t = useTranslations("admin.form");
  const text = typeof value === "string" ? value : "";
  const place = spec.places.find((item) => item.value === text);
  const [typing, setTyping] = useState(text !== "" && !place);
  const [open, setOpen] = useState(false);
  const listId = useId();
  const other = typing || (text !== "" && !place);
  const choose = (next: string) => {
    setTyping(false);
    onChange(next);
    setOpen(false);
  };
  return (
    <div className="grid grid-cols-1 gap-2">
      <Popover modal open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            id={id}
            disabled={disabled}
            aria-invalid={(invalid && !other) || undefined}
            className={cn(
              fieldClass,
              "flex h-12 items-center justify-between gap-2 px-3.5 text-start",
            )}
          >
            <span className="min-w-0 truncate">
              <bdi>{other ? t("otherLink") : (place?.label ?? spec.none)}</bdi>
              {!other && place?.hint ? (
                <span className="text-muted">
                  {" · "}
                  {place.hint}
                </span>
              ) : null}
            </span>
            <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-muted" strokeWidth={1.75} />
          </button>
        </PopoverTrigger>
        <PopoverContent
          id={listId}
          align="start"
          className="w-(--radix-popover-trigger-width) min-w-64 overflow-hidden p-0"
        >
          <OptionList
            options={spec.places}
            isChosen={(option) => !other && option === text}
            onChoose={choose}
            lead={
              <>
                <CommandItem value={spec.none} onSelect={() => choose("")}>
                  <span className="flex-1 text-muted">{spec.none}</span>
                  {text === "" && !other ? (
                    <Check aria-hidden className="size-5 text-primary-strong" />
                  ) : null}
                </CommandItem>
                <CommandItem
                  value={t("otherLink")}
                  onSelect={() => {
                    if (place) onChange("");
                    setTyping(true);
                    setOpen(false);
                  }}
                >
                  <span className="flex-1 text-muted">{t("otherLink")}</span>
                  {other ? <Check aria-hidden className="size-5 text-primary-strong" /> : null}
                </CommandItem>
              </>
            }
          />
        </PopoverContent>
      </Popover>
      {other ? (
        <Input
          dir="ltr"
          inputMode="url"
          aria-label={t("otherLink")}
          aria-invalid={invalid || undefined}
          value={text}
          disabled={disabled}
          placeholder={spec.inApp ? "/" : "https://"}
          onChange={(event) => {
            setTyping(true);
            onChange(event.target.value);
          }}
        />
      ) : null}
    </div>
  );
}

function PhotoBox({ spec, id, value, onChange, invalid, disabled }: FieldProps<"photo">) {
  const t = useTranslations("admin.form");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const path = typeof value === "string" ? value : "";
  const url = storageUrl(path, spec.bucket);
  const wide = spec.shape === "wide";

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      onChange(await uploadImage(spec.bucket, spec.folder, file, wide ? 1600 : 1024));
    } catch {
      toast.error(t("photoFailed"));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className={cn("flex gap-3", wide ? "flex-col" : "items-center")}>
      <button
        type="button"
        id={id}
        disabled={disabled || busy}
        data-invalid={invalid || undefined}
        onClick={() => input.current?.click()}
        className={cn(
          "relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-dashed border-border-strong bg-image-surface text-muted transition-colors hover:border-primary data-invalid:border-danger-ink",
          wide ? "aspect-[5/2] w-full" : "size-28",
        )}
      >
        {url ? (
          <Image
            src={url}
            alt=""
            fill
            sizes={wide ? "480px" : "112px"}
            className={wide ? "object-cover" : "object-contain p-2"}
          />
        ) : (
          <ImagePlus aria-hidden className="size-7" strokeWidth={1.75} />
        )}
        {busy ? (
          <span className="absolute inset-0 flex items-center justify-center bg-overlay text-on-forest">
            <LoaderCircle aria-hidden className="size-7 animate-spin" strokeWidth={1.75} />
          </span>
        ) : null}
        <span className="sr-only">{url ? t("photoChange") : t("photoAdd")}</span>
      </button>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || busy}
          onClick={() => input.current?.click()}
        >
          {url ? t("photoChange") : t("photoAdd")}
        </Button>
        {url && !spec.required ? (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onChange("")}>
            <Trash2 aria-hidden strokeWidth={1.75} />
            {t("photoRemove")}
          </Button>
        ) : null}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => void upload(event.target.files?.[0])}
      />
    </div>
  );
}
