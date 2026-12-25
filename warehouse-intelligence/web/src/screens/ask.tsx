/** Asking the warehouse in plain words, and the messages it sent. */
import { ArrowUp, Bell } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { post } from "../lib/api.ts";
import { useData } from "../lib/data.ts";
import { useMe } from "../lib/me.tsx";
import { ringHere, ringNoMore, rings } from "../lib/ring.ts";
import { A } from "../lib/route.tsx";
import { ago } from "../lib/say.ts";
import { B, complain, Empty, In, Load, Sheet, Switch, Wait } from "../ui/bits.tsx";
import { Films, type Proof } from "../ui/film.tsx";

interface Answer {
  intent: string;
  title: string;
  lines: { text: string; link: string | null; tone: string }[];
  link: string | null;
  proof: Proof[];
  examples: string[];
}
interface Turn {
  text: string;
  answer?: Answer;
}
let talk: Turn[] = [];
const IDEAS = ["What happened today?", "Which products are running low?", "Which cartons arrived today?", "Which bills do not match?", "What left without a record?", "How much do I owe?"];

export function AskSheet({ onClose }: { onClose: () => void }) {
  const [turns, setTurns] = useState(talk);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const put = (list: Turn[]) => {
    talk = list.slice(-12);
    setTurns(talk);
  };
  useEffect(() => end.current?.scrollIntoView({ block: "end", behavior: "smooth" }), [turns, busy]);
  const ask = async (q: string) => {
    if (!q.trim() || busy) return;
    setText("");
    setBusy(true);
    put([...talk, { text: q.trim() }]);
    try {
      const answer = await post<Answer>("/api/ask", { text: q.trim() });
      put(talk.map((x, i) => (i === talk.length - 1 ? { ...x, answer } : x)));
    } catch (e) {
      put(talk.slice(0, -1));
      setText(q);
      complain(e);
    } finally {
      setBusy(false);
    }
  };
  const last = turns[turns.length - 1]?.answer;
  const ideas = last?.examples.length ? last.examples : turns.length ? [] : IDEAS;
  return (
    <Sheet title="Ask your godown" onClose={onClose} wide={turns.some((x) => x.answer?.proof.length)}>
      {!turns.length && <p className="soft">It answers from the records and the cameras of this godown, and from nothing else. Roman Urdu works too.</p>}
      <div className="talk">
        {turns.map((x, i) => (
          <div key={i} className="talk">
            <div className="mine">{x.text}</div>
            {x.answer ? (
              <div className="theirs">
                <h3>{x.answer.title}</h3>
                {x.answer.lines.length > 0 && (
                  <ul className="stack tight">
                    {x.answer.lines.map((l, n) => (
                      <li key={n} className={l.tone || undefined}>
                        {l.link ? (
                          <A to={l.link} className="link">
                            {l.text}
                          </A>
                        ) : (
                          <span>{l.text}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {x.answer.proof.length > 0 && <Films of={x.answer.proof.slice(0, 6)} />}
                {x.answer.link && (
                  <A to={x.answer.link} className="link small">
                    Open the page
                  </A>
                )}
              </div>
            ) : (
              <div className="theirs">
                <Wait lines={2} />
              </div>
            )}
          </div>
        ))}
      </div>
      {ideas.length > 0 && (
        <div className="ideas">
          {ideas.slice(0, 8).map((q) => (
            <button key={q} type="button" onClick={() => void ask(q)}>
              {q}
            </button>
          ))}
        </div>
      )}
      <form
        className="ask-line"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        <In value={text} onText={setText} placeholder="How much soap do we have?" aria-label="Your question" autoFocus maxLength={400} />
        <B look="go" icon={ArrowUp} type="submit" aria-label="Ask" disabled={!text.trim() || busy} run={() => undefined} />
      </form>
      <div ref={end} />
    </Sheet>
  );
}

interface Notice {
  id: string;
  kind: string;
  link: string | null;
  at: string;
  read_at: string | null;
  title: string;
  text: string;
}
export function NoticeSheet({ onClose }: { onClose: () => void }) {
  const { data, reload } = useData<Notice[]>("/api/notices");
  const [first] = useState(() => new Set((data ?? []).filter((n) => !n.read_at).map((n) => n.id)));
  useEffect(() => {
    void post("/api/notices/read")
      .then(reload)
      .catch(() => {});
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Sheet title="Messages" onClose={onClose}>
      <Ring />
      <Load<Notice[]> path="/api/notices">
        {(rows) =>
          rows.length ? (
            <div className="list" style={{ marginInline: -22 }}>
              {rows.map((n) => (
                <A key={n.id} to={n.link ?? "/"} onClick={onClose}>
                  <span className={`sign${first.has(n.id) ? "" : " t-plain"}`}>
                    <Bell size={16} aria-hidden />
                  </span>
                  <span className="grow">
                    <b>{n.title}</b>
                    {n.text && (
                      <>
                        <br />
                        <span className="soft">{n.text}</span>
                      </>
                    )}
                    <br />
                    <span className="small soft">{ago(n.at)}</span>
                  </span>
                </A>
              ))}
            </div>
          ) : (
            <Empty title="No messages" icon={Bell}>
              What needs you is told here.
            </Empty>
          )
        }
      </Load>
    </Sheet>
  );
}

/** Only shown where it can work: on a safe address and when the computer has its keys. */
function Ring() {
  const { on } = useMe();
  const [state, setState] = useState<"on" | "off" | "never">("never");
  useEffect(() => void rings().then(setState, () => {}), []);
  if (!on.push || state === "never") return null;
  const change = async (to: boolean) => {
    try {
      await (to ? ringHere(on.push as string) : ringNoMore());
      setState(await rings());
    } catch (e) {
      complain(e);
    }
  };
  return (
    <Switch on={state === "on"} onSwitch={(to) => void change(to)}>
      <b>Ring this phone</b>
      <br />
      <span className="small soft">When something needs you, also with the app closed.</span>
    </Switch>
  );
}
