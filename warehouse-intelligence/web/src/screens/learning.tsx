/** What the cameras' brain learned from this godown: how many answers, which version works, and why. */
import { Brain, Check, CircleHelp, Eye, History, Plus, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { act, post } from "../lib/api.ts";
import { refresh } from "../lib/data.ts";
import { useMay } from "../lib/me.tsx";
import { useTitle } from "../lib/route.tsx";
import { date, many, num } from "../lib/say.ts";
import { B, BA, Card, Empty, Head, Load, Note, say, Status, Sure, Tile } from "../ui/bits.tsx";
import { Chart, Meter, Ranks } from "../ui/chart.tsx";

interface Model {
  id: string;
  version: number;
  status: "active" | "shadow" | "retired" | "rejected" | "candidate";
  origin: "factory" | "site";
  created_at: string;
  activated_at: string | null;
  train: number | null;
  exam: number | null;
}
interface Task {
  name: string;
  models: Model[];
  steps: { id: number; at: string; decision: string; numbers: { new?: number; needed?: number }; text: string }[];
  labels: { answers: number; yes: number; no: number };
}
interface Learning {
  on: boolean;
  questions_per_day: number;
  tasks: Record<string, Task>;
  checks: { n: number; right: number; since: string | null };
  weeks: { week: string; n: number; right: number }[];
  month: { seen: number; alone: number; answered: number; open: number };
  cameras: { name: string; seen: number; yes: number; no: number }[];
}
const STATE: Record<Model["status"], { text: string; tone: "good" | "warn" | "plain" }> = {
  active: { text: "Works now", tone: "good" },
  shadow: { text: "On trial, silent", tone: "warn" },
  candidate: { text: "Being tested", tone: "warn" },
  retired: { text: "Replaced", tone: "plain" },
  rejected: { text: "Was not better", tone: "plain" },
};

export function LearningScreen() {
  useTitle("What it learned");
  return (
    <div className="page">
      <Load<Learning> path="/api/learning" lines={8}>
        {(l) => <Loaded l={l} />}
      </Load>
    </div>
  );
}

function Loaded({ l }: { l: Learning }) {
  const may = useMay();
  const [back, setBack] = useState<Model | null>(null);
  const carry = l.tasks.carry;
  const now = carry?.models.find((m) => m.status === "active");
  const last = carry?.steps[0];
  const share = l.month.seen ? Math.round((l.month.alone / l.month.seen) * 100) : null;
  return (
    <>
      <Head title="What it learned" under="Your yes and no are its only teachers. A guess is never used as a lesson.">
        {may("review.answer") && (
          <BA to="/review" look="go" icon={CircleHelp}>
            Answer questions
          </BA>
        )}
        {may("review.answer") && (
          <B icon={Plus} run={() => post<{ asked: number }>("/api/questions/more").then((r) => (say(r.asked ? `${many(r.asked, "question", "questions")} more` : "There is nothing left to ask today"), refresh()))}>
            Ask me more
          </B>
        )}
      </Head>
      {!l.on && <Note tone="warn">Learning is switched off. It still asks, but nothing changes by itself.</Note>}
      <section className="tiles">
        <Tile name="Your answers" icon={Check} under={carry ? `${num(carry.labels.yes)} yes, ${num(carry.labels.no)} no` : undefined}>
          {num(carry?.labels.answers ?? 0)}
        </Tile>
        <Tile name="Decides alone" icon={Sparkles} under={`${num(l.month.alone)} of ${num(l.month.seen)} in 30 days`}>
          {share === null ? "–" : `${share} %`}
        </Tile>
        <Tile name="Checked again by you" icon={Eye} under={l.checks.n ? "of what it decided alone" : "not yet"}>
          {l.checks.n ? `${num(l.checks.right)} of ${num(l.checks.n)} right` : "–"}
        </Tile>
        <Tile name="Version" icon={Brain} under={now ? (now.origin === "factory" ? "as delivered" : `taught by you, ${date(now.activated_at ?? now.created_at)}`) : undefined}>
          {now ? num(now.version) : "–"}
        </Tile>
      </section>
      <div className="two">
        <div className="stack wide">
          {last && (
            <Card title="Next lesson">
              <p>{last.text}</p>
              {last.numbers.needed != null && last.numbers.new != null && (
                <div style={{ marginTop: 12 }}>
                  <Meter name="Answers for the next lesson" value={last.numbers.new} of={last.numbers.needed} />
                </div>
              )}
              <p className="small soft" style={{ marginTop: 12 }}>
                A new version must be better on answers it never saw, then it runs along silently, and only then it takes over. If the earlier one would have done better, it comes back by itself.
              </p>
            </Card>
          )}
          {l.weeks.length > 1 && (
            <Card title="Your answers, week by week">
              <Chart
                rows={l.weeks.map((w) => ({ key: w.week, label: `Week of ${date(w.week)}`, tick: date(w.week).slice(0, 5), values: { right: w.right, wrong: w.n - w.right } }))}
                series={[
                  { key: "right", name: "It was right", colour: "var(--in)" },
                  { key: "wrong", name: "You corrected it", colour: "var(--out)" },
                ]}
                name="Answers in each week"
                head="Week"
                unit="answers"
                high={150}
              />
            </Card>
          )}
          <Card title="What it decided, and why" flush>
            {carry?.steps.length ? (
              <ul className="list">
                {carry.steps
                  .filter((s, i, all) => s.decision !== "not_yet" || i === 0 || all[i - 1].decision !== "not_yet")
                  .slice(0, 12)
                  .map((s) => (
                    <li key={s.id}>
                      <span className={`sign${s.decision === "promoted" || s.decision === "kept" ? "" : s.decision === "rejected" || s.decision === "rolled_back" ? " t-warn" : " t-plain"}`}>
                        {s.decision === "rejected" ? <X size={16} aria-hidden /> : s.decision === "promoted" || s.decision === "kept" ? <Check size={16} aria-hidden /> : <History size={16} aria-hidden />}
                      </span>
                      <span className="grow">
                        {s.text}
                        <br />
                        <span className="small soft">{date(s.at)}</span>
                      </span>
                    </li>
                  ))}
              </ul>
            ) : (
              <Empty title="No lesson yet" icon={Brain}>
                <p>It begins with what it learned at the factory. After about 40 answers it can learn from your own cameras.</p>
              </Empty>
            )}
          </Card>
        </div>
        <div className="stack wide">
          <Card title="Its versions" flush>
            <ul className="list">
              {carry?.models.map((m) => (
                <li key={m.id}>
                  <span className="grow">
                    <b>Version {num(m.version)}</b>
                    <br />
                    <span className="small soft">{m.origin === "factory" ? "As delivered" : `Learned from ${many(m.train ?? 0, "answer", "answers")}, tested on ${num(m.exam)}`}</span>
                  </span>
                  <Status tone={STATE[m.status].tone}>{STATE[m.status].text}</Status>
                  {may("model.manage") && m.status === "retired" && (
                    <B small run={() => setBack(m)}>
                      Take back
                    </B>
                  )}
                </li>
              ))}
            </ul>
          </Card>
          {l.cameras.some((c) => c.seen) && (
            <Card title="Seen by each camera in 30 days">
              <Ranks rows={l.cameras.filter((c) => c.seen).map((c) => ({ key: c.name, name: c.name, value: c.seen }))} />
            </Card>
          )}
          <Note>These numbers count only your own answers in this godown. Before there are enough of them, nobody can say how good it is here, and it says so too.</Note>
        </div>
      </div>
      {back && <Sure title={`Go back to version ${back.version}?`} text="It takes over at once. The present version is kept." yes="Go back" onClose={() => setBack(null)} run={() => act("model_rollback", { model: back.id }).then(() => refresh())} />}
    </>
  );
}
