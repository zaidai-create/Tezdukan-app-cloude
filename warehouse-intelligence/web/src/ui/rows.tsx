/** Rows that appear on many screens: what happened, what somebody carried, what waits. */
import { ArrowRight, Bot, Camera, ChevronRight, Hand } from "lucide-react";
import type { ReactNode } from "react";
import { addressOf, useMay } from "../lib/me.tsx";
import { A } from "../lib/route.tsx";
import { ago, clock, date, dayAdd, dayOf, many, moment, num, today } from "../lib/say.ts";
import { matchState, verdict, wayName } from "../lib/words.ts";
import { L, Status } from "./bits.tsx";
import { type Proof, Thumb, type View } from "./film.tsx";

export interface Happening {
  id: string | number;
  at: string;
  kind?: string;
  actor?: string;
  who?: string | null;
  text: string;
  links?: { type: string; id: string; name: string | null }[];
  proof?: Proof[];
  type?: string;
}
export interface Carried {
  id: string;
  at: string;
  ended_at: string;
  direction: "in" | "out" | "inside";
  verdict: string;
  score: number;
  match_state: string;
  match_type: string | null;
  match_id: string | null;
  after_hours: boolean;
  carton_id: string | null;
  carton: string | null;
  from_zone: string | null;
  to_zone: string | null;
  person: string | null;
  person_from: string | null;
  cartons: number;
  text: string;
  views: View[];
  type?: string;
  alike?: number;
}

/** A sentence from the server in which the names of things can be tapped. */
export function Linked({ text, links = [] }: { text: string; links?: Happening["links"] }) {
  const may = useMay();
  let parts: ReactNode[] = [text];
  const used = new Set<string>();
  for (const l of [...(links ?? [])].sort((a, b) => (b.name?.length ?? 0) - (a.name?.length ?? 0))) {
    const to = addressOf(l.type, l.id);
    if (!to || !l.name || l.name.length < 2 || used.has(l.name) || (l.type === "person" && !may("people.manage"))) continue;
    used.add(l.name);
    let done = false;
    parts = parts.flatMap((p) => {
      if (done || typeof p !== "string" || !l.name) return [p];
      const i = p.indexOf(l.name);
      if (i < 0) return [p];
      done = true;
      return [p.slice(0, i), <A key={l.id} to={to} className={`link${/^[A-Z]-\d/.test(l.name) ? " code" : ""}`}>{l.name}</A>, p.slice(i + l.name.length)];
    });
  }
  return <>{parts.map((p, i) => (typeof p === "string" ? <span key={i}>{p}</span> : p))}</>;
}

export function Feed({ of, days, fresh }: { of: (Happening | Carried)[]; days?: boolean; fresh?: Set<string | number> }) {
  let day = days ? today() : "";
  return (
    <ul className="feed">
      {of.map((e) => {
        const its = days ? dayOf(e.at) : "";
        const next = its !== day;
        day = its;
        const seen = e.type === "movement" ? (e as Carried) : null;
        const proof = seen ? null : (e as Happening).proof?.find((p) => p.state === "ready" && p.kind !== "clip");
        return (
          <li key={`${e.type}${e.id}`} className={fresh?.has(e.id) ? "fresh" : undefined}>
            {next && <h4>{its === dayAdd(today(), -1) ? "Yesterday" : date(e.at)}</h4>}
            <time dateTime={e.at}>{clock(e.at)}</time>
            {seen ? <CarriedLine of={seen} /> : <span><Linked text={e.text} links={(e as Happening).links} /></span>}
            {seen ? (
              <A to={`/movement/${seen.id}`} aria-label="Open the film">
                <Thumb id={seen.views[0]?.snapshot_id} ready={seen.views[0]?.snapshot === "ready"} />
              </A>
            ) : proof ? (
              <Thumb id={proof.id} ready />
            ) : (
              <span />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export const Way = ({ of }: { of: Pick<Carried, "from_zone" | "to_zone" | "direction"> }) => (
  <span className="way" dir="ltr">
    {of.from_zone ?? (of.direction === "in" ? "Outside" : "?")} <ArrowRight size={14} aria-hidden /> <span className="hidden">to</span>
    {of.to_zone ?? (of.direction === "out" ? "Outside" : "?")}
  </span>
);

/** One movement in a line: how many cartons, which way, how sure, and whether a record fits. */
export function CarriedLine({ of: m }: { of: Carried }) {
  const loose = m.match_state === "unmatched" && m.direction !== "inside" && m.verdict !== "no" && m.verdict !== "auto_no";
  return (
    <span>
      <A to={`/movement/${m.id}`} className="link">
        Cameras saw {many(m.cartons, "carton", "cartons")}
      </A>
      {m.person && ` · ${m.person}`}
      {m.carton && <> · <L>{m.carton}</L></>}
      <br />
      <span className="row wrap small soft">
        <Way of={m} />
        {m.verdict === "pending" && <Status tone="warn">not sure yet</Status>}
        {loose && <Status tone="warn">{matchState(m.match_state).text}</Status>}
        {m.after_hours && <Status tone="warn">outside working hours</Status>}
      </span>
    </span>
  );
}

export function CarriedCard({ of: m, days }: { of: Carried; days?: boolean }) {
  const v = verdict(m.verdict);
  const r = matchState(m.match_state);
  return (
    <A to={`/movement/${m.id}`}>
      <Thumb id={m.views[0]?.snapshot_id} ready={m.views[0]?.snapshot === "ready"} />
      <span className="grow stack tight">
        <span className="row wrap">
          <b>
            {wayName(m.direction)} · {many(m.cartons, "carton", "cartons")}
          </b>
          <span className="small soft n">{days ? moment(m.at) : clock(m.at)}</span>
        </span>
        <span className="row wrap small">
          <span className="soft">
            <Way of={m} />
          </span>
          <Status tone={v.tone} icon={v.icon}>
            {v.text}
          </Status>
          {m.direction !== "inside" && (
            <Status tone={r.tone} icon={r.icon}>
              {r.text}
            </Status>
          )}
        </span>
      </span>
      <ChevronRight size={18} className="flip soft" aria-hidden />
    </A>
  );
}

export interface Waiting {
  type: "case" | "dispatch" | "delivery";
  id: string;
  kind: string;
  at: string;
  title: string;
  text: string;
  link: string;
  proof?: Proof[];
}
export function TodoRow({ of: x }: { of: Waiting }) {
  const picture = x.proof?.find((p) => p.state === "ready" && p.kind !== "clip") ?? x.proof?.find((p) => p.state === "ready");
  return (
    <A to={x.link}>
      <span className="grow">
        <b>{x.title}</b>
        <br />
        <span className="soft">{x.text}</span>
        <br />
        <span className="small soft">{ago(x.at)}</span>
      </span>
      {picture && picture.kind !== "clip" && <Thumb id={picture.id} ready />}
      <ChevronRight size={20} className="flip soft" aria-hidden />
    </A>
  );
}

/** Who says so? The camera, a person, or the learning system. The four are never mixed. */
export const ActorIcon = ({ of }: { of: string | undefined }) => (of === "camera" ? <Camera size={15} aria-hidden /> : of === "ai" ? <Bot size={15} aria-hidden /> : of === "person" ? <Hand size={15} aria-hidden /> : null);

export const Pieces = ({ n, pack }: { n: number; pack?: number | null }) => (
  <>
    <span className="n">{num(n)}</span> {n === 1 ? "piece" : "pieces"}
    {pack ? <span className="soft small"> ({inCartons(n, pack)})</span> : null}
  </>
);
/** 1,234 pieces of 48: "25 cartons + 34" */
export function inCartons(n: number, pack: number): string {
  const c = Math.trunc(n / pack);
  const rest = n - c * pack;
  return [c ? many(c, "carton", "cartons") : "", rest ? `${num(rest)} ${"loose"}` : ""].filter(Boolean).join(" + ") || "0";
}
export const DayLine = ({ at }: { at: string }) => <span className="n">{date(at)}</span>;
