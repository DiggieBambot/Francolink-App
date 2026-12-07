// francolink.net/tcf-tef-coaching: 1-on-1 TCF / TEF Canada exam coaching.
//
// Sold by application to a small intake. When the intake is full (or paused
// in /tutor/coaching settings) the same page shows the waitlist instead, with
// the option to start Premium self-study while waiting. Open/full comes from
// the database, refreshed every minute.
//
// Claims rules (docs: marketing claims): no score guarantee, no examiner or
// certification claims, and every number of spots shown is real.

import type { Metadata } from "next";
import "./coaching.css";
import { getPublicState } from "@/lib/coaching/server";
import { DIAGNOSTIC, FOUNDING_EXAM_READY_CENTS, PROGRAMS, formatCad } from "@/lib/coaching/programs";
import { CoachingApplyForm } from "@/components/site/coaching-apply-form";
import { APP_URL } from "@/lib/site/hosts";

export const revalidate = 60;

const TITLE = "TCF & TEF Canada exam coaching, 1-on-1";
const DESCRIPTION =
  "Live 1-on-1 coaching for the TCF Canada and TEF Canada: weekly sessions, timed mocks with written feedback, and a plan built around your target NCLC level.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/tcf-tef-coaching" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/tcf-tef-coaching", type: "website" },
};

const LEVEL_CHECK = `${APP_URL}/student/level-check`;

const FAQ: [string, string][] = [
  [
    "TCF Canada or TEF Canada: which should I take?",
    "Both are accepted for Canadian immigration. The best choice usually comes down to test dates and centres near you. We'll go over it in your diagnostic.",
  ],
  [
    "How long should I prepare?",
    "It depends on your level and your target. Your diagnostic session gives you a realistic timeline before you commit to a programme.",
  ],
  [
    "How do sessions work?",
    "Live on video, 50 minutes each, scheduled with you through your FrancoLink account. You can message me between sessions.",
  ],
  [
    "Why is it by application?",
    "I keep the group small so every student gets detailed feedback. The application makes sure coaching is the right fit before you pay anything.",
  ],
  [
    "What if the intake is full?",
    "Join the waitlist. You can start FrancoLink Premium self-study right away, and you'll be offered the next open spot in the order you joined.",
  ],
  [
    "Can I pay in two parts?",
    "Yes. Programmes can be paid in two parts, the second halfway through.",
  ],
  [
    "Do you guarantee a score?",
    "No one honestly can. You get a clear plan, timed practice and honest feedback every week.",
  ],
];

export default async function CoachingPage() {
  const state = await getPublicState();
  const er = PROGRAMS.exam_ready;
  const it = PROGRAMS.intensive;
  const cta = state.open ? "Apply for coaching →" : "Join the waitlist →";

  return (
    <div className={`tcfc${state.open ? "" : " full"}`}>
      <div className="hero">
        <div className="wrap">
          <div>
            <span className="pill"><span className="dot" /> TCF Canada · TEF Canada</span>
            <h1>
              Get the <span className="blue">TCF or TEF</span> score <span className="orange">your move needs.</span>
            </h1>
            <p className="sub">
              1-on-1 live coaching built around how the exam is actually scored. Weekly sessions, mock-test feedback,
              and a plan that ends on your test date.
            </p>
            <div className="ctas">
              <a className="btn btn-o" href="#apply">{cta}</a>
              <a className="btn btn-w" href={LEVEL_CHECK}>Take the free level check</a>
            </div>
            <div className="reassure">
              <span>For Express Entry &amp; citizenship</span>
              <span>Small intake, {state.capacity} students at a time</span>
              <span>Part of FrancoLink Live Lessons</span>
            </div>
          </div>
          <div className="stage" aria-hidden="true">
            <div className="chip" style={{ left: 0, top: 0 }}>🎙️ Expression orale · Tâche 3</div>
            <div className="chip o" style={{ right: 10, top: 8, animationDelay: "1s" }}>✍️ Expression écrite</div>
            <div className="chip" style={{ left: 0, top: 420, animationDelay: "2s" }}>🇨🇦 NCLC target</div>
            <div className="chip o" style={{ right: -6, top: 250, animationDelay: "3s" }}>⏱️ Timed mock</div>
            <div className="session">
              <div className="top">
                <div className="avatar">FL</div>
                <div>
                  <div className="name">Exam coaching session</div>
                  <div className="meta">Live · 50 min</div>
                </div>
                <div className="live">● Live</div>
              </div>
              <div className="task">
                <div className="lbl">Today&apos;s task</div>
                <div className="q">« Êtes-vous pour ou contre le télétravail ? »</div>
                <div className="fb"><b>Feedback</b> Strong opinion, but add a counter-argument and a clear conclusion.</div>
              </div>
              <div className="bars">
                {[["Oral", 78, "Comprehension"], ["Écrit", 70, "Comprehension"], ["Oral", 55, "Expression"], ["Écrit", 48, "Expression"]].map(
                  ([t, w, v], i) => (
                    <div className="bar" key={i}>
                      <div className="t">{t}</div>
                      <div className="track"><div className="fill" style={{ width: `${w}%` }} /></div>
                      <div className="v">{v}</div>
                    </div>
                  ),
                )}
              </div>
            </div>
            <div className="target">
              <div className="ring"><div>72%</div></div>
              <div>
                <div className="k">Progress to target</div>
                <div className="val">NCLC 7 in 6 weeks</div>
              </div>
            </div>
            <div className="mocknote">Illustrative example</div>
          </div>
        </div>
      </div>

      <div className="wrap strip">
        <div className="box">
          <div className="intro">
            Part of FrancoLink Live Lessons<small>Learn and message your coach in the account you already have.</small>
          </div>
          <Feat ic="📅" t="Live sessions" d="Scheduled with you, joined from your account" />
          <Feat ic="🔁" t="Review deck" d="Phrases from your sessions saved for recall" />
          <Feat ic="📘" t="Premium+ included" d="Full FrancoLink access for your whole programme" />
          <Feat ic="💬" t="Between sessions" d="Message your coach and practise speaking" />
        </div>
      </div>

      <section>
        <div className="wrap">
          <div className="head">
            <div className="eyebrow">Why scores stall</div>
            <h2>It&apos;s rarely your vocabulary.</h2>
            <p>Most learners lose points on structure, timing and what the examiner is listening for.</p>
          </div>
          <div className="prob">
            <Prob n="01" t="You don't know the rubric" d={`Speaking and writing are scored on specific criteria. Practising "general French" doesn't move them.`} fr="« Il faut nuancer… »" />
            <Prob n="02" t="Good ideas, wrong shape" d="A clear opinion, two arguments and a conclusion beats a long answer that wanders." fr="« D'une part… d'autre part… »" />
            <Prob n="03" t="The clock beats you" d="You know the answer but run out of time. Timed mocks with feedback fix that fast." fr="« Pour conclure… »" />
          </div>
        </div>
      </section>

      <div className="wrap">
        <div className="skills">
          <div>
            <div className="eyebrow">What we train</div>
            <h2>All four skills, weighted to where you lose points.</h2>
            <p>Your diagnostic shows which skills hold back your NCLC level. That&apos;s where the sessions go first.</p>
          </div>
          <div className="sk">
            <Skill fr="Expression orale" en="Speaking" w="Task formats, opinion structure, connectors, timing." />
            <Skill fr="Expression écrite" en="Writing" w="Word counts, formal vs informal, essay shape." />
            <Skill fr="Compréhension orale" en="Listening" w="Accents, speed, spotting the trap answer." />
            <Skill fr="Compréhension écrite" en="Reading" w="Skimming strategy under time pressure." />
          </div>
        </div>
      </div>

      <section>
        <div className="wrap">
          <div className="head">
            <div className="eyebrow">How it works</div>
            <h2>From application to test day</h2>
          </div>
          <div className="steps">
            <Step n={1} t="Apply" d="Tell me your exam, target and test date. The free level check is optional." />
            <Step n={2} t="Diagnostic session" d="75 minutes of speaking and writing, then a written plan. Credited to your programme." />
            <Step n={3} t="8-week programme" d="Weekly live sessions, homework and messages between." />
            <Step n={4} t="Timed mocks" d="Exam conditions with detailed feedback before test day." />
          </div>
        </div>
      </section>

      <section className="pricing" id="plans">
        <div className="wrap">
          <div className="head">
            <div className="eyebrow">Coaching programmes</div>
            <h2>A small group of serious candidates</h2>
            <p>
              I work with {state.capacity} students at a time so each one gets real attention. Every programme starts
              with a diagnostic.
            </p>
          </div>
          {state.open && state.foundingLeft > 0 && (
            <div className="founding">
              <b>Founding students</b>
              <span style={{ flex: 1, minWidth: 260 }}>
                Exam Ready for <b>{formatCad(FOUNDING_EXAM_READY_CENTS)}</b> in exchange for an honest testimonial after
                your exam.
              </span>
              <span className="left">
                {state.foundingLeft} founding {state.foundingLeft === 1 ? "spot" : "spots"} left
              </span>
            </div>
          )}
          <div className="plans">
            <Plan
              name="Diagnostic"
              forWho="Start here: know exactly where you stand"
              price={formatCad(DIAGNOSTIC.priceCents)}
              per={`${DIAGNOSTIC.minutes} min · credited if you join a programme`}
              items={["Speaking + writing assessment, exam format", "Estimated NCLC level per skill", "Written plan with a realistic timeline", "An honest recommendation: which programme, or none"]}
              cta={state.open ? "Apply for a diagnostic" : "Join the waitlist"}
            />
            <Plan
              hot
              name={er.label}
              forWho={`${er.weeks} weeks to your target score`}
              price={formatCad(er.priceCents)}
              per={`or 2 × ${formatCad(er.partCents)}`}
              items={[`${er.sessions} × 50-min live sessions`, `${er.mocks} full timed mocks with written feedback`, "Weekly writing corrections", "Message support between sessions", "Premium+ for your whole programme"]}
              cta={state.open ? `Apply for ${er.label}` : "Join the waitlist"}
            />
            <Plan
              name={it.label}
              forWho="Test date close, or a big jump needed"
              price={formatCad(it.priceCents)}
              per={`or 2 × ${formatCad(it.partCents)} · ${it.weeks} weeks`}
              items={[`${it.sessions} × 50-min live sessions (2 per week)`, `${it.mocks} full timed mocks with written feedback`, "Speaking drills recorded and reviewed", "Priority messaging", `Everything in ${er.label}`]}
              cta={state.open ? `Apply for ${it.label}` : "Join the waitlist"}
            />
          </div>
          <p className="single">
            Prices in CAD. Programmes are by application. If coaching isn&apos;t the right fit, I&apos;ll tell you in the
            diagnostic and point you to self-study.
          </p>
        </div>
      </section>

      <section id="apply">
        <div className="wrap">
          <CoachingApplyForm
            open={state.open}
            spotsLeft={state.spotsLeft}
            waiting={state.waiting}
            nextIntakeOn={state.nextIntakeOn}
            nextSpotNote={state.nextSpotNote}
            premiumHref={`${APP_URL}/pricing`}
          />
        </div>
      </section>

      <section style={{ paddingTop: 0 }}>
        <div className="wrap">
          <div className="head">
            <div className="eyebrow">Questions</div>
            <h2>Before you apply</h2>
          </div>
          <div className="faq">
            {FAQ.map(([q, a], i) => (
              <details key={q} open={i === 0}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <div className="final">
        <div className="wrap">
          <div className="box">
            <div style={{ position: "relative", zIndex: 1 }}>
              <div className="eyebrow">Start here</div>
              <h2>Ready to stop guessing?</h2>
              <p>
                {state.open ? "Apply for coaching." : "Join the waitlist."} Not ready yet? Take the free level check and see
                which skills hold back your score.
              </p>
            </div>
            <div className="act">
              <a className="btn btn-o" href="#apply">{cta}</a>
              <small><a href={LEVEL_CHECK} style={{ color: "#fff" }}>or take the free level check</a></small>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Feat({ ic, t, d }: { ic: string; t: string; d: string }) {
  return (
    <div className="feat">
      <div className="ic">{ic}</div>
      <div><b>{t}</b>{d}</div>
    </div>
  );
}

function Prob({ n, t, d, fr }: { n: string; t: string; d: string; fr: string }) {
  return (
    <div className="pc">
      <div className="n">{n}</div>
      <h3>{t}</h3>
      <p>{d}</p>
      <span className="fr">{fr}</span>
    </div>
  );
}

function Skill({ fr, en, w }: { fr: string; en: string; w: string }) {
  return (
    <div>
      <div className="fr">{fr}</div>
      <div className="en">{en}</div>
      <div className="w">{w}</div>
    </div>
  );
}

function Step({ n, t, d }: { n: number; t: string; d: string }) {
  return (
    <div className="st">
      <div className="c">{n}</div>
      <h4>{t}</h4>
      <p>{d}</p>
    </div>
  );
}

function Plan(props: { hot?: boolean; name: string; forWho: string; price: string; per: string; items: string[]; cta: string }) {
  return (
    <div className={`plan${props.hot ? " hot" : ""}`}>
      {props.hot && <div className="badge">RECOMMENDED</div>}
      <h3>{props.name}</h3>
      <div className="for">{props.forWho}</div>
      <div className="price">{props.price} <span>CAD</span></div>
      <div className="per">{props.per}</div>
      <ul>{props.items.map((i) => <li key={i}>{i}</li>)}</ul>
      <a className={`btn ${props.hot ? "btn-o" : "btn-w"}`} href="#apply">{props.cta}</a>
    </div>
  );
}
