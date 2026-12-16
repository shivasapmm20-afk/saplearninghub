// Dashboard (spec 11): profile, gradient KPIs, charts, today strip, syllabus table, latest items.
import { useEffect } from "react";
import { day, str } from "../../lib/fm";
import { greeting, hhmm, longDate, shortDate } from "../../lib/dates";
import { hours, monthMinutes, pct, weightLabel, bestStreak } from "../../lib/progress";
import { moduleView, recordView, useHub } from "../../store/hub";
import { Icon, type IconName } from "../../app/icons";
import { initials } from "../../app/LockScreen";
import { useStats, taskDue } from "../../app/stats";
import { Bar, Btn, Chip, PageHead, rise, useOpener, useTab } from "../../app/ui";
import { api } from "../../lib/api";

const KPI: [IconName, string, string, string][] = [
  ["fire", "Study streak", "#ff9500", "#ff5e3a"],
  ["clock", "This week", "#2f80ed", "#56ccf2"],
  ["flag", "Days to exam", "#8e2de2", "#c471ed"],
  ["tree", "Syllabus", "#11998e", "#38ef7d"],
  ["quiz", "Questions due", "#ff2d55", "#ff6b9a"],
  ["check", "Tasks today", "#f7b733", "#fc4a1a"],
];

export function Kpis() {
  const s = useStats();
  const vals: [string | number, string][] = [
    [`${s.journal.streak} day${s.journal.streak === 1 ? "" : "s"}`, `best ${bestStreak(s.journal.entries)}`],
    [hours(s.journal.weekTotal), "from journal minutes"],
    [s.exam.daysLeft ?? "—", s.exam.date ? shortDate(s.exam.date) : "set the exam date"],
    [`${s.exam.syllabusPct}%`, `${s.exam.done} of ${s.exam.total} ticked`],
    [s.interview.due, s.interview.next ? `next quiz ${hhmm(s.interview.next.at)}` : `${s.interview.bank} in the bank`],
    [s.tasks.dueToday, `${s.tasks.dueWork} Work · ${s.tasks.dueStudy} Study`],
  ];
  return (
    <div className="g g3" style={{ gap: 14 }}>
      {KPI.map(([ic, label, a, b], i) => (
        <div key={label} className="kpi ckpi rise" style={{ background: `linear-gradient(135deg,${a},${b})`, boxShadow: `0 12px 28px color-mix(in srgb,${a} 35%,transparent)`, ...rise(i) }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <span className="kl">{label}</span>
            <span className="ki"><Icon name={ic} /></span>
          </div>
          <div className="v">{vals[i][0]}</div>
          <div className="ks">{vals[i][1]}</div>
        </div>
      ))}
    </div>
  );
}

function WeekChart({ week }: { week: number[] }) {
  const max = Math.max(60, ...week);
  const top = Math.ceil(max / 60);
  const today = (new Date().getDay() + 6) % 7;
  const scale = 120 / (top * 60);
  return (
    <svg viewBox="0 0 420 170" width="100%" role="img" aria-label="Study hours per day this week">
      {Array.from({ length: top + 1 }, (_, g) => (
        <g key={g}>
          <line x1="30" x2="410" y1={140 - g * 60 * scale} y2={140 - g * 60 * scale} stroke="var(--border)" />
          <text x="0" y={144 - g * 60 * scale} fontSize="11" fill="var(--muted)">{g}h</text>
        </g>
      ))}
      {week.map((m, i) => (
        <g key={i}>
          <rect className="barrise" style={{ ["--i" as string]: i }} x={46 + i * 53} y={140 - m * scale} width="30" height={Math.max(0, m * scale)} rx="6" fill={i === today ? "var(--accent)" : "color-mix(in srgb,var(--accent) 40%,transparent)"} />
          <text x={61 + i * 53} y="162" fontSize="11" textAnchor="middle" fill="var(--muted)">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i]}</text>
        </g>
      ))}
    </svg>
  );
}

function MonthChart({ months }: { months: { label: string; minutes: number }[] }) {
  const max = Math.max(60, ...months.map((m) => m.minutes));
  const y = (m: number) => 140 - (m / max) * 120;
  const pts = months.map((m, i) => `${50 + i * 70},${y(m.minutes)}`).join(" ");
  return (
    <svg viewBox="0 0 420 170" width="100%" role="img" aria-label="Study hours per month">
      {[0, 0.5, 1].map((g) => (
        <g key={g}>
          <line x1="34" x2="410" y1={140 - g * 120} y2={140 - g * 120} stroke="var(--border)" />
          <text x="0" y={144 - g * 120} fontSize="11" fill="var(--muted)">{Math.round((max * g) / 60)}h</text>
        </g>
      ))}
      <polyline className="linedraw" fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinejoin="round" points={pts} />
      {months.map((m, i) => (
        <g key={i}>
          <circle cx={50 + i * 70} cy={y(m.minutes)} r="4" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2" />
          <text x={50 + i * 70} y="162" fontSize="11" textAnchor="middle" fill="var(--muted)">{m.label}</text>
        </g>
      ))}
    </svg>
  );
}

export function Dashboard() {
  const s = useStats();
  const data = useHub((x) => x.data);
  const profile = useHub((x) => x.settings.profile);
  const status = useHub((x) => x.status);
  const ensure = useHub((x) => x.ensure);
  const tab = useTab();
  const opener = useOpener();
  useEffect(() => ensure("study", "notes", "links", "journal", "tasks", "interview", "goals", "exams", "books"), [ensure]);
  const name = str(profile, "display_name", "Shiva Arul");
  const goal = s.goals.latest;
  const todayTasks = data.tasks
    .filter((t) => taskDue(t) === s.today || day(t.fm, "start") === s.today)
    .sort((a, b) => str(a.fm, "start").localeCompare(str(b.fm, "start")));

  const openJournal = async () => {
    const c = await api.createRecord("journal_today");
    void useHub.getState().reload("journal");
    tab.open({ kind: "record", path: c.path, title: s.today, type: "journal" }, "tab");
  };

  return (
    <>
      <PageHead crumbs={["Home", "Dashboard"]} title={`${greeting()}, ${name.split(" ")[0]}`}>
        <Btn icon="pen" onClick={openJournal}>Today's journal</Btn>
        <Btn primary icon="plus" onClick={() => tab.open({ kind: "new-chapter" }, "tab")}>New chapter</Btn>
      </PageHead>
      <div className="g" style={{ gridTemplateColumns: "330px minmax(0,1fr)", alignItems: "start" }}>
        <div className="col" style={{ gap: 18 }}>
          <div className="card rise" style={{ padding: 0, overflow: "hidden" }}>
            <div style={{ height: 86, background: "linear-gradient(135deg,var(--accent),color-mix(in srgb,var(--accent) 50%,#e8a33d))" }} />
            <div style={{ padding: "0 18px 18px", marginTop: -34 }}>
              <div className="av" style={{ width: 72, height: 72, fontSize: 24, border: "4px solid var(--surface)" }}>{initials(name)}</div>
              <div style={{ fontSize: 19, fontWeight: 700, marginTop: 8 }}>{name}</div>
              <div className="muted">{str(profile, "role", "SAP MM Consultant")} · S/4HANA Sourcing & Procurement</div>
              <div className="col" style={{ gap: 8, marginTop: 14 }}>
                <div className="row infobox" onClick={() => tab.nav(moduleView("exams"))}>
                  <Icon name="flag" />
                  <div className="grow"><div className="tiny muted">Target exam</div><b>{s.exam.code || "—"}</b>{s.exam.date && ` · ${shortDate(s.exam.date)}`}</div>
                  {s.exam.daysLeft !== null && <Chip tone="acc">{s.exam.daysLeft} days</Chip>}
                </div>
                <div className="row infobox" onClick={() => tab.nav(moduleView("exams"))}>
                  <Icon name="target" />
                  <div className="grow"><div className="tiny muted">Active goal</div>{goal ? str(goal.fm, "title") : "Set your first goal"}</div>
                </div>
                <div className="row infobox" onClick={() => tab.nav(moduleView("settings", "sync"))}>
                  <Icon name="github" />
                  <div className="grow"><div className="tiny muted">Data repo</div><span className="trunc">{status?.repo ?? "not connected"}</span></div>
                </div>
              </div>
            </div>
          </div>
          <div className="card rise" style={rise(1)}>
            <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Today · {longDate(new Date())}</h3>
              <button className="iconbtn" aria-label="Open calendar" onClick={() => tab.nav(moduleView("tasks"))}><Icon name="cal" /></button>
            </div>
            <div className="col" style={{ gap: 8 }}>
              {todayTasks.length === 0 && <div className="small muted">Nothing planned today. Add a task with a start time to see it here.</div>}
              {todayTasks.map((t) => {
                const work = str(t.fm, "section") === "work";
                const c = work ? "#e8a33d" : "var(--accent)";
                const st = str(t.fm, "start");
                const v = recordView(t);
                return (
                  <div key={t.path} className="row" style={{ alignItems: "stretch", cursor: "pointer" }} onClick={opener.click(v)}>
                    <div className="tiny muted" style={{ width: 40, paddingTop: 9 }}>{st.length > 10 ? st.slice(11, 16) : "—"}</div>
                    <div className="grow" style={{ background: `color-mix(in srgb,${c} 14%,transparent)`, borderRadius: 10, padding: "8px 10px" }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{str(t.fm, "title")}</div>
                      <div className="tiny muted">{work ? "Work" : "Study"}{str(t.fm, "project") && ` · ${str(t.fm, "project")}`}</div>
                    </div>
                  </div>
                );
              })}
              {s.interview.next && s.interview.next.at.toDateString() === new Date().toDateString() && (
                <div className="row" style={{ alignItems: "stretch", cursor: "pointer" }} onClick={() => tab.nav(moduleView("interview"))}>
                  <div className="tiny muted" style={{ width: 40, paddingTop: 9 }}>{hhmm(s.interview.next.at)}</div>
                  <div className="grow" style={{ background: "color-mix(in srgb,#c2185b 14%,transparent)", borderRadius: 10, padding: "8px 10px" }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>Quiz · {s.interview.next.session.questions} questions</div>
                    <div className="tiny muted">Interview prep</div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="col" style={{ gap: 18 }}>
          <Kpis />
          <div className="g g2">
            <div className="card rise" style={rise(6)}>
              <div className="row" style={{ justifyContent: "space-between" }}><h3>Study hours · this week</h3><Chip>Mon to Sun</Chip></div>
              <WeekChart week={s.journal.week} />
            </div>
            <div className="card rise" style={rise(7)}>
              <div className="row" style={{ justifyContent: "space-between" }}><h3>Study hours · by month</h3><Chip>Last 6 months</Chip></div>
              <MonthChart months={monthMinutes(s.journal.entries, 6)} />
            </div>
          </div>
          <div className="g" style={{ gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1fr)" }}>
            <div className="card rise" style={{ padding: 0, ...rise(8) }}>
              <div className="row" style={{ justifyContent: "space-between", padding: "16px 18px 6px" }}>
                <h3 style={{ margin: 0 }}>Syllabus areas · {s.exam.code}</h3>
                <Btn ghost small onClick={() => tab.nav(moduleView("syllabus"))}>Open tree <Icon name="chev" /></Btn>
              </div>
              <table className="t">
                <thead><tr><th>Area</th><th>Weight</th><th style={{ width: "34%" }}>Completion</th><th>Status</th></tr></thead>
                <tbody>
                  {s.exam.areas.map((a, i) => {
                    const st = a.pct >= 100 ? ["Done", "ok"] : a.pct === 0 ? ["Not started", ""] : a.confidence && a.confidence < 3 ? ["Revise", "warn"] : ["Reading", "info"];
                    return (
                      <tr key={a.rec.path}>
                        <td style={{ fontWeight: 500 }}>{str(a.rec.fm, "area")}</td>
                        <td className="muted" style={{ whiteSpace: "nowrap" }}>{weightLabel(a.rec.fm.weight_pct)}</td>
                        <td><div className="row"><Bar value={a.pct} i={i} style={{ flex: 1 }} /><span className="small">{a.pct}%</span></div></td>
                        <td><Chip tone={st[1] as "ok"}>{st[0]}</Chip></td>
                      </tr>
                    );
                  })}
                  {s.exam.areas.length === 0 && <tr><td colSpan={4} className="small muted">No syllabus yet.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="card rise" style={rise(9)}>
              <h3>Confidence by area</h3>
              {s.exam.areas.map((a, i) => (
                <div key={a.rec.path} className="row" style={{ margin: "7px 0" }}>
                  <div className="small trunc" style={{ width: 150 }}>{str(a.rec.fm, "area")}</div>
                  <Bar value={a.confidence * 20} i={i} color={a.confidence && a.confidence < 2.5 ? "var(--warn)" : undefined} style={{ flex: 1 }} />
                  <div className="small muted" style={{ width: 32, textAlign: "right" }}>{a.confidence ? a.confidence.toFixed(1) : "–"}</div>
                </div>
              ))}
              <div className="tiny muted" style={{ marginTop: 8 }}>Average of the ★ ratings on each objective. Readiness {pct(s.exam.readiness / 100)}%.</div>
            </div>
          </div>
          <div className="g g3">
            <div className="card rise" style={rise(10)}>
              <h3>Latest SAP Notes</h3>
              {s.notes.sorted.slice(0, 3).map((n) => (
                <div key={n.path} className="listrow" style={{ cursor: "pointer" }} onClick={opener.click(recordView(n))}>
                  <Chip tone="acc">{str(n.fm, "note_no")}</Chip>
                  <span className="small grow trunc">{str(n.fm, "title")}</span>
                </div>
              ))}
              {s.notes.count === 0 && <div className="small muted">No notes yet.</div>}
            </div>
            <div className="card rise" style={rise(11)}>
              <h3>Latest links</h3>
              {s.links.sorted.slice(0, 3).map((l) => (
                <div key={l.path} className="listrow" style={{ cursor: "pointer" }} onClick={() => void api.openUrl(str(l.fm, "url"))}>
                  <Icon name="link" />
                  <div className="small grow" style={{ minWidth: 0 }}><div className="trunc">{str(l.fm, "title")}</div><div className="tiny muted">{str(l.fm, "kind")}</div></div>
                </div>
              ))}
              {s.links.count === 0 && <div className="small muted">No links yet.</div>}
            </div>
            <div className="card rise" style={rise(12)}>
              <h3>Journal</h3>
              {[...data.journal].sort((a, b) => b.path.localeCompare(a.path)).filter((j) => Number(j.fm.minutes ?? 0) > 0).slice(0, 3).map((j) => (
                <div key={j.path} className="listrow" style={{ cursor: "pointer" }} onClick={opener.click(recordView(j))}>
                  <Icon name="pen" />
                  <div className="small grow" style={{ minWidth: 0 }}>
                    <div className="trunc">{(j.body.split("\n").find((l) => l.trim() && !l.startsWith("#")) ?? "").slice(0, 80) || "Entry"}</div>
                    <div className="tiny muted">{shortDate(day(j.fm, "date"))} · {hours(Number(j.fm.minutes ?? 0))}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
