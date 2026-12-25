import { Bot, Check, CircleHelp, Link2, X } from "lucide-react";
import { useState } from "react";
import { act } from "../lib/api.ts";
import { refresh } from "../lib/data.ts";
import { useMay } from "../lib/me.tsx";
import { A, useTitle } from "../lib/route.tsx";
import { clock, dayOf, dayName, many, moment, num } from "../lib/say.ts";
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
  useTitle("A movement");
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
      <Head to="/search" title={`${wayName(m.direction)}: ${many(m.cartons, "carton", "cartons")}`} under={`${dayName(dayOf(m.at))}, ${clock(m.at)}`} />
      <div className="two">
        <div className="stack">
          {m.views.length ? m.views.map((x) => <MovementFilm key={x.camera_id} view={x} />) : <Note>The films of this moment are no longer kept.</Note>}
        </div>
        <div className="stack wide">
          {may("review.answer") && (
            <section className="stack">
              <h2>Is somebody really carrying goods here?</h2>
              <div className="row wrap">
                <B icon={X} aria-pressed={m.verdict === "no"} look={m.verdict === "no" ? "go" : undefined} run={() => answerMovement(m.id, "no")} done="Saved">
                  No
                </B>
                <B icon={Check} aria-pressed={m.verdict === "yes"} look={m.verdict === "yes" ? "go" : undefined} run={() => answerMovement(m.id, "yes")} done="Saved">
                  Yes
                </B>
                <B icon={CircleHelp} aria-pressed={m.verdict === "unsure"} look={m.verdict === "unsure" ? "go" : "quiet"} run={() => answerMovement(m.id, "unsure")} done="Saved">
                  Can't tell
                </B>
              </div>
            </section>
          )}
          <div className="label">
            <div className="cells">
              <Cell long name="Way">
                <Way of={m} />
              </Cell>
              <Cell long name="Time" under={`${num(seconds)} seconds`}>
                {clock(m.at)}
              </Cell>
            </div>
            <div className="cells">
              <Cell long name="Who" under={m.person_from === "badge" ? "read from the badge" : undefined}>
                {m.person ?? "Not known"}
              </Cell>
              <Cell long name="Carton label" to={m.carton_id ? `/carton/${m.carton_id}` : undefined}>
                {m.carton ? <L>{m.carton}</L> : "Not read"}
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
          <Card title="Its story" flush>
            <Feed of={m.events} days />
            <p className="ai-line small soft">
              <Bot size={16} aria-hidden />{" "}
              {m.model
                ? `The AI (version ${m.model.version}) gave it ${num(Math.round(m.score * 100))} of 100 for “carrying”.`
                : "Marked by a person."}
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
      <h2>Which record belongs to this?</h2>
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
                  {r.customer ?? r.supplier} · {many(r.cartons, "carton", "cartons")}
                  <br />
                  <span className="small soft">
                    {moment(r.created_at ?? r.opened_at ?? r.at)} · {s.text}
                  </span>
                </span>
                <B small icon={Link2} run={() => explain(r.type, r.id)} done="Connected">
                  This one
                </B>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="soft">No delivery or dispatch was recorded within three hours.</p>
      )}
      <B look="quiet" run={() => setOwn(true)}>
        Something else: write it down
      </B>
      {own && (
        <Sheet title="What was it?" onClose={() => setOwn(false)}>
          <Field name="In your words" hint="This is kept in the book of the warehouse.">
            <In value={note} onText={setNote} autoFocus maxLength={300} />
          </Field>
          <B look="go" disabled={!note.trim()} run={() => explain(null, null, note.trim()).then(() => setOwn(false))} done="Saved">
            Save
          </B>
        </Sheet>
      )}
    </section>
  );
}
