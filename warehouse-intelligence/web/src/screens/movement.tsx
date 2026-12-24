import { Bot, Check, CircleHelp, Link2, X } from "lucide-react";
import { useState } from "react";
import { act } from "../lib/api.ts";
import { refresh } from "../lib/data.ts";
import { useMay } from "../lib/me.tsx";
import { A, useTitle } from "../lib/route.tsx";
import { clock, dayOf, dayName, many, moment, num, t } from "../lib/say.ts";
import { deliveryState, dispatchState, matchState, verdict, wayName } from "../lib/words.ts";
import { B, Card, Cell, Field, Head, In, L, Load, Note, Sheet, Status } from "../ui/bits.tsx";
import { MovementFilm } from "../ui/film.tsx";
import { type Carried, Feed, type Happening, Way } from "../ui/rows.tsx";

interface NearRow {
  id: string;
  code: string;
  state: string;
  at?: string;
  opened_at?: string;
  created_at?: string;
  supplier?: string | null;
  customer?: string | null;
  cartons: number;
}
export interface Near {
  deliveries: NearRow[];
  dispatches: NearRow[];
}
export interface MovementPage extends Carried {
  match?: { id: string; code: string } | null;
  events: Happening[];
  question: { id: string; reason: string; answer: string | null; answered_at: string | null; answered_via: string | null } | null;
  model: { version: number; origin: string } | null;
  near?: Near;
}

export const answerMovement = (movement: string, answer: "yes" | "no" | "unsure") => act("movement_review", { movement, answer }).then(() => refresh());

export function MovementScreen({ id }: { id: string }) {
  useTitle(t("A movement", "ایک نقل و حرکت"));
  return (
    <div className="page">
      <Load<MovementPage> path={`/api/movement/${id}`} lines={7}>
        {(m) => <Movement m={m} />}
      </Load>
    </div>
  );
}

function Movement({ m }: { m: MovementPage }) {
  const may = useMay();
  const v = verdict(m.verdict);
  const r = matchState(m.match_state);
  const seconds = Math.max(1, Math.round((Date.parse(m.ended_at) - Date.parse(m.at)) / 1000));
  return (
    <>
      <Head to="/search" title={`${wayName(m.direction)}: ${many(m.cartons, "carton", "cartons", "کارٹن")}`} under={`${dayName(dayOf(m.at))}, ${clock(m.at)}`} />
      <div className="two">
        <div className="stack">
          {m.views.length ? m.views.map((x) => <MovementFilm key={x.camera_id} view={x} />) : <Note>{t("The films of this moment are no longer kept.", "اس لمحے کی فلمیں اب محفوظ نہیں۔")}</Note>}
        </div>
        <div className="stack wide">
          {may("review.answer") && (
            <section className="stack">
              <h2>{t("Is somebody really carrying goods here?", "کیا یہاں واقعی کوئی مال لے جا رہا ہے؟")}</h2>
              <div className="row wrap">
                <B icon={X} aria-pressed={m.verdict === "no"} look={m.verdict === "no" ? "go" : undefined} run={() => answerMovement(m.id, "no")} done={t("Saved", "محفوظ")}>
                  {t("No", "نہیں")}
                </B>
                <B icon={Check} aria-pressed={m.verdict === "yes"} look={m.verdict === "yes" ? "go" : undefined} run={() => answerMovement(m.id, "yes")} done={t("Saved", "محفوظ")}>
                  {t("Yes", "ہاں")}
                </B>
                <B icon={CircleHelp} aria-pressed={m.verdict === "unsure"} look={m.verdict === "unsure" ? "go" : "quiet"} run={() => answerMovement(m.id, "unsure")} done={t("Saved", "محفوظ")}>
                  {t("Can't tell", "پتہ نہیں")}
                </B>
              </div>
            </section>
          )}
          <div className="label">
            <div className="cells">
              <Cell long name={t("Way", "راستہ")}>
                <Way of={m} />
              </Cell>
              <Cell long name={t("Time", "وقت")} under={t(`${num(seconds)} seconds`, `${num(seconds)} سیکنڈ`)}>
                {clock(m.at)}
              </Cell>
            </div>
            <div className="cells">
              <Cell long name={t("Who", "کون")} under={m.person_from === "badge" ? t("read from the badge", "بیج سے پڑھا") : undefined}>
                {m.person ?? t("Not known", "معلوم نہیں")}
              </Cell>
              <Cell long name={t("Carton label", "کارٹن کا لیبل")} to={m.carton_id ? `/carton/${m.carton_id}` : undefined}>
                {m.carton ? <L>{m.carton}</L> : t("Not read", "نہیں پڑھا گیا")}
              </Cell>
            </div>
            <div className="row wrap">
              <Status tone={v.tone} icon={v.icon}>
                {v.text}
              </Status>
              {m.direction !== "inside" && (
                <Status tone={r.tone} icon={r.icon}>
                  {r.text}
                </Status>
              )}
              {m.match && (
                <A to={`/${m.match_type === "receiving" ? "in" : "out"}/${m.match.id}`} className="link code">
                  {m.match.code}
                </A>
              )}
            </div>
          </div>
          {m.near && <Explain movements={[m.id]} near={m.near} />}
          <Card title={t("Its story", "اس کی کہانی")} flush>
            <Feed of={m.events} days />
            <p className="ai-line small soft">
              <Bot size={16} aria-hidden />{" "}
              {m.model
                ? t(`The AI (version ${m.model.version}) gave it ${num(Math.round(m.score * 100))} of 100 for “carrying”.`, `اے آئی (ورژن ${m.model.version}) نے "اٹھا کر لے جانے" کو 100 میں سے ${num(Math.round(m.score * 100))} دیے۔`)
                : t("Marked by a person.", "انسان نے درج کیا۔")}
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}

/** Which record belongs to what the cameras saw? Often it exists and was only made later. */
export function Explain({ movements, near }: { movements: string[]; near: Near }) {
  const may = useMay();
  const [own, setOwn] = useState(false);
  const [note, setNote] = useState("");
  if (!may("case.resolve")) return null;
  const rows = [...near.dispatches.map((d) => ({ ...d, type: "dispatch" as const })), ...near.deliveries.map((d) => ({ ...d, type: "receiving" as const }))];
  const explain = async (type: string | null, id: string | null, text?: string) => {
    for (const movement of movements) await act("movement_explain", { movement, type, id, note: text || null });
    refresh();
  };
  return (
    <section className="stack">
      <h2>{t("Which record belongs to this?", "یہ کس ریکارڈ کا مال ہے؟")}</h2>
      {rows.length ? (
        <ul className="card flush list">
          {rows.map((r) => {
            const s = (r.type === "dispatch" ? dispatchState : deliveryState)(r.state);
            return (
              <li key={r.id}>
                <span className="grow">
                  <A to={`/${r.type === "dispatch" ? "out" : "in"}/${r.id}`} className="link code">
                    <b>{r.code}</b>
                  </A>{" "}
                  {r.customer ?? r.supplier} · {many(r.cartons, "carton", "cartons", "کارٹن")}
                  <br />
                  <span className="small soft">
                    {moment(r.created_at ?? r.opened_at ?? r.at)} · {s.text}
                  </span>
                </span>
                <B small icon={Link2} run={() => explain(r.type, r.id)} done={t("Connected", "جوڑ دیا")}>
                  {t("This one", "یہی")}
                </B>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="soft">{t("No delivery or dispatch was recorded within three hours.", "تین گھنٹے کے اندر کوئی ڈیلیوری یا ڈسپیچ درج نہیں ہوئی۔")}</p>
      )}
      <B look="quiet" run={() => setOwn(true)}>
        {t("Something else: write it down", "کچھ اور: لکھ دیں")}
      </B>
      {own && (
        <Sheet title={t("What was it?", "یہ کیا تھا؟")} onClose={() => setOwn(false)}>
          <Field name={t("In your words", "اپنے الفاظ میں")} hint={t("This is kept in the book of the warehouse.", "یہ گودام کی کتاب میں محفوظ رہے گا۔")}>
            <In value={note} onText={setNote} autoFocus maxLength={300} />
          </Field>
          <B look="go" disabled={!note.trim()} run={() => explain(null, null, note.trim()).then(() => setOwn(false))} done={t("Saved", "محفوظ")}>
            {t("Save", "محفوظ کریں")}
          </B>
        </Sheet>
      )}
    </section>
  );
}
