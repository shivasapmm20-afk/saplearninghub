// Metro launchpad (spec 6.2 A): glossy live tiles, 3D tilt, flips, fly-in,
// drag to reorder, right-click to resize / recolour, Ctrl+click for split.
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useHub, moduleView, tilesFrom, viewMeta } from "../store/hub";
import { DEFAULT_TILES, MODULE, MODULES, TILE_COLOURS, type ModuleId, type TileConf, type TileSize } from "./modules";
import { Icon } from "./icons";
import { useStats, type Stats } from "./stats";
import { initials } from "./LockScreen";
import { hhmm } from "../lib/dates";
import { str } from "../lib/fm";
import { hours } from "../lib/progress";

const SIZE_CLASS: Record<TileSize, string> = { small: "s", medium: "m", wide: "w" };

function Ring({ pct }: { pct: number }) {
  const c = 2 * Math.PI * 15;
  return (
    <svg width="70" height="70" viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="15" fill="none" stroke="rgba(255,255,255,.3)" strokeWidth="4" />
      <circle cx="18" cy="18" r="15" fill="none" stroke="#fff" strokeWidth="4" strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 18 18)" strokeLinecap="round" />
    </svg>
  );
}

const big = (t: ReactNode) => <div style={{ fontSize: 30, fontWeight: 300, lineHeight: 1.15 }}>{t}</div>;

/** Live tile faces: [front, back?] (spec 6.2 live content table). */
function faces(m: ModuleId, s: Stats, size: TileSize, h24: boolean): [ReactNode, ReactNode?] {
  if (size === "small") return [null];
  switch (m) {
    case "study": {
      const l = s.study.latest;
      const front = (
        <div className="live">
          <div style={{ fontSize: 24, fontWeight: 300, marginBottom: 6 }} className="trunc">{l ? `${l.title}.docx` : "Create your first chapter"}</div>
          {s.study.chapters} chapter{s.study.chapters === 1 ? "" : "s"} in {s.study.topics} topic{s.study.topics === 1 ? "" : "s"}
          {l && <><br />Last saved in Word {new Date(l.modified ?? "").toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · {l.topic}</>}
        </div>
      );
      const b = s.study.second;
      return [front, b ? (
        <div className="live">
          <div style={{ fontSize: 24, fontWeight: 300, marginBottom: 6 }} className="trunc">{b.title}.docx</div>
          {b.topic}<br />{s.study.editedToday} chapter{s.study.editedToday === 1 ? "" : "s"} edited today
        </div>
      ) : undefined];
    }
    case "exams":
      return [
        <div>
          <div className="big">{s.exam.daysLeft ?? "—"}</div>
          <div style={{ fontSize: 14 }}>{s.exam.daysLeft === null ? `set a date for ${s.exam.code || "your exam"}` : `days to ${s.exam.code}`}</div>
          <div style={{ fontSize: 13, opacity: 0.9, marginTop: 6 }}>{s.exam.syllabusPct}% syllabus · cut score {s.exam.passing}%</div>
        </div>,
      ];
    case "syllabus":
      return [
        <div className="row" style={{ gap: 14 }}>
          <Ring pct={s.exam.syllabusPct} />
          <div>
            <div style={{ fontSize: 26, fontWeight: 300 }}>{s.exam.syllabusPct}%</div>
            <div style={{ fontSize: 12 }}>{s.exam.done} of {s.exam.total} objectives</div>
          </div>
        </div>,
      ];
    case "interview": {
      const n = s.interview.next;
      const q = s.interview.nextDue;
      return [
        <div className="live">
          {big(`${s.interview.due} due`)}
          {n ? `Next quiz ${hhmm(n.at, h24)}` : "No quiz scheduled"}
          <br />
          {n ? `${n.session.mode === "mock-interview" ? "Mock interview" : "Review"} · ${n.session.questions} Qs` : `${s.interview.bank} in the bank`}
        </div>,
        q ? (
          <div>
            <div style={{ fontSize: 15, lineHeight: 1.4 }} className="clamp3">“{str(q.fm, "question")}”</div>
            <div style={{ fontSize: 12, opacity: 0.85, marginTop: 6 }}>Next up · {str(q.fm, "difficulty", "medium")}</div>
          </div>
        ) : undefined,
      ];
    }
    case "sap-notes": {
      const l = s.notes.latest;
      return [
        <div className="live">
          {big(`${s.notes.count} note${s.notes.count === 1 ? "" : "s"}`)}
          {s.notes.week} added this week
          {l && <><br />Latest: {str(l.fm, "note_no")}{str(l.fm, "component") && ` · ${str(l.fm, "component")}`}</>}
        </div>,
        s.notes.second ? (
          <div>
            <div style={{ fontSize: 22, fontWeight: 300 }}>{str(s.notes.second.fm, "note_no")}</div>
            <div style={{ fontSize: 13, marginTop: 4 }} className="clamp3">{str(s.notes.second.fm, "title")}</div>
          </div>
        ) : undefined,
      ];
    }
    case "dashboard":
      return [
        <div style={{ display: "flex", gap: 22 }}>
          <div>{big(hours(s.journal.weekTotal))}this week</div>
          <div>{big(s.journal.streak)}day streak</div>
          <div>{big(s.tasks.dueToday)}tasks today</div>
        </div>,
      ];
    case "tasks": {
      const t = s.tasks.next;
      const timer = useHub.getState().timer;
      return [
        <div className="live">
          {big(`${s.tasks.dueToday} due today`)}
          {s.tasks.dueWork} Work · {s.tasks.dueStudy} Study
          {t && <><br />Next: <span className="trunc">{str(t.fm, "title")}</span></>}
        </div>,
        timer ? (
          <div>
            <div style={{ fontSize: 13, opacity: 0.85 }}>Now</div>
            <div style={{ fontSize: 20, fontWeight: 300, margin: "2px 0 6px" }} className="clamp2">{timer.title}</div>
            <div style={{ fontSize: 13 }}>⏱ running since {hhmm(new Date(timer.startedAt), h24)}</div>
          </div>
        ) : undefined,
      ];
    }
    case "journal":
      return [
        <div className="live">
          {big(`${s.journal.streak} day${s.journal.streak === 1 ? "" : "s"}`)}
          streak · {hours(s.journal.weekTotal)} this week
          <br />
          Today: {s.journal.todayWritten ? "written" : "not written yet"}
        </div>,
      ];
    case "links":
      return [<div className="live">{big(s.links.count)}{s.links.latest ? <span className="trunc" style={{ display: "block" }}>{str(s.links.latest.fm, "title")}</span> : "Paste your first link"}</div>];
    case "books":
      return [<div className="live">{big(s.books.count)}{s.books.reading} reading now</div>];
    case "goals":
      return [<div className="live">{big(s.goals.active)}active goal{s.goals.active === 1 ? "" : "s"}{s.goals.latest && <span className="trunc" style={{ display: "block" }}>{str(s.goals.latest.fm, "title")}</span>}</div>];
    case "search":
      return [<div className="live">Everything you have learnt<br /><span style={{ opacity: 0.85 }}>Ctrl+K anywhere</span></div>];
    case "settings":
      return [<div className="live">Theme, layout, lock screen, sync</div>];
  }
}

function tilt(e: React.MouseEvent<HTMLElement>) {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width;
  const y = (e.clientY - r.top) / r.height;
  el.style.setProperty("--mx", `${x * 100}%`);
  el.style.setProperty("--my", `${y * 100}%`);
  el.style.setProperty("--ry", `${(x - 0.5) * 10}deg`);
  el.style.setProperty("--rx", `${(0.5 - y) * 10}deg`);
}

function untilt(e: React.MouseEvent<HTMLElement>) {
  e.currentTarget.style.setProperty("--rx", "0deg");
  e.currentTarget.style.setProperty("--ry", "0deg");
}

export function Start({ onOpen }: { onOpen: () => void }) {
  const settings = useHub((s) => s.settings);
  const tabs = useHub((s) => s.tabs);
  const open = useHub((s) => s.open);
  const activate = useHub((s) => s.activate);
  const update = useHub((s) => s.updateSettings);
  const showMenu = useHub((s) => s.showMenu);
  const setQuick = useHub((s) => s.setQuickSearch);
  const lock = useHub((s) => s.lock);
  const stats = useStats();
  const tiles = useMemo(() => tilesFrom(settings.launchpad), [settings.launchpad]);
  const keepColours = settings.appearance.tiles_keep_colours !== false;
  const accent = String(settings.appearance.accent || "#0a6ed1");
  const h24 = settings.appearance.clock_24h !== false;
  const name = str(settings.profile, "display_name", "Shiva Arul");
  const [first, ...rest] = name.split(/\s+/);
  const dragFrom = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const save = (next: TileConf[]) => update("launchpad", { tiles: next.map((t) => (t.color ? { ...t } : { module: t.module, size: t.size })) });

  const go = (m: ModuleId, e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey) open(moduleView(m), "split");
    else open(moduleView(m), "tab");
    onOpen();
  };

  const tileMenu = (i: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const t = tiles[i];
    const v = moduleView(t.module);
    const setTile = (patch: Partial<TileConf>) => save(tiles.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    showMenu(e.clientX, e.clientY, [
      { label: "Open", icon: "arrow", kbd: "Click", run: () => { open(v, "tab"); onOpen(); } },
      { label: "Open in new tab", icon: "plus", kbd: "Middle", run: () => open(v, "background") },
      { label: "Open in split view", icon: "split", kbd: "Ctrl+Click", run: () => { open(v, "split"); onOpen(); } },
      { divider: true },
      { heading: true, label: "Tile size" },
      {
        render: () => (
          <div className="seg" style={{ margin: "2px 10px 6px" }}>
            {(["small", "medium", "wide"] as TileSize[]).map((sz) => (
              <button key={sz} className={t.size === sz ? "on" : ""} onClick={() => { setTile({ size: sz }); useHub.getState().hideMenu(); }}>
                {sz[0].toUpperCase() + sz.slice(1)}
              </button>
            ))}
          </div>
        ),
      },
      { heading: true, label: "Tile colour" },
      {
        render: () => (
          <div className="row wrap" style={{ padding: "4px 12px 8px", gap: 7 }}>
            {TILE_COLOURS.map((c) => (
              <button key={c} className={`dot ${(t.color ?? MODULE[t.module].color) === c ? "on" : ""}`} style={{ background: c }} aria-label={`Colour ${c}`} onClick={() => { setTile({ color: c }); useHub.getState().hideMenu(); }} />
            ))}
          </div>
        ),
      },
      { divider: true },
      { label: "Unpin from Start", icon: "x", run: () => save(tiles.filter((_, j) => j !== i)) },
    ], MODULE[t.module].label);
  };

  const bgMenu = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(".tile")) return;
    e.preventDefault();
    const missing = MODULES.filter((m) => !tiles.some((t) => t.module === m.id));
    showMenu(e.clientX, e.clientY, [
      ...(missing.length
        ? missing.map((m) => ({ label: `Pin ${m.label}`, icon: m.icon, run: () => save([...tiles, { module: m.id, size: "medium" as TileSize }]) }))
        : [{ label: "Every module is pinned", icon: "check" as const }]),
      { divider: true },
      { label: "Reset to default layout", icon: "refresh", run: () => save(DEFAULT_TILES) },
    ], "Start");
  };

  const drop = (to: number) => {
    const from = dragFrom.current;
    dragFrom.current = null;
    setOver(null);
    if (from === null || from === to) return;
    const next = [...tiles];
    const [t] = next.splice(from, 1);
    next.splice(from < to ? to - 1 : to, 0, t);
    save(next);
  };

  const groups: ("Study" | "Plan")[] = ["Study", "Plan"];
  let col = 0;

  return (
    <div
      className="start"
      ref={root}
      onContextMenu={bgMenu}
      onMouseMove={(e) => {
        const st = root.current;
        if (!st) return;
        st.style.setProperty("--px", `${-(e.clientX / innerWidth - 0.5) * 24}px`);
        st.style.setProperty("--py", `${-(e.clientY / innerHeight - 0.5) * 16}px`);
      }}
    >
      <svg className="swirl" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <g fill="none" stroke="rgba(255,255,255,.07)" strokeLinecap="round">
          {[60, 110, 160, 210, 260, 320].map((r, i) => (
            <path key={r} d={`M ${1250 - r} 180 A ${r} ${r} 0 1 1 1250 ${180 + r}`} strokeWidth={i % 2 ? 14 : 6} />
          ))}
          {[50, 95, 140, 190].map((r, i) => (
            <path key={r} d={`M ${220 + r} 900 A ${r} ${r} 0 1 1 220 ${900 - r}`} strokeWidth={i % 2 ? 12 : 5} />
          ))}
        </g>
      </svg>
      <header>
        <div>
          <h1>Start</h1>
          {tabs.length > 0 && (
            <div className="tabstrip">
              <Icon name="layers" />
              <span>Open tabs</span>
              {tabs.map((t) => {
                const m = viewMeta(t.view);
                return (
                  <button key={t.id} onClick={() => { activate(t.id); onOpen(); }}>
                    <Icon name={m.icon} />
                    {m.title}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div className="row">
          <div className="topicons">
            <button aria-label="Search" title="Search (Ctrl+K)" onClick={() => setQuick(true)}><Icon name="search" /></button>
            <button aria-label="Lock" title="Lock (Ctrl+L)" onClick={() => void lock()}><Icon name="lock" /></button>
            <button aria-label="Settings" title="Settings" onClick={() => { open(moduleView("settings"), "tab"); onOpen(); }}><Icon name="gear" /></button>
          </div>
          <div className="me">
            <div>
              <div style={{ fontSize: 20, fontWeight: 300 }}>{first}</div>
              <div style={{ fontSize: 13, opacity: 0.85 }}>{rest.join(" ")}</div>
            </div>
            <div className="av">{initials(name)}</div>
          </div>
        </div>
      </header>
      <div className="tilegroups">
        {groups.map((g) => {
          const items = tiles.map((t, i) => ({ t, i })).filter(({ t }) => MODULE[t.module].group === g);
          if (!items.length) return null;
          return (
            <div key={g}>
              <div className="groupttl">{g}</div>
              <div className="tiles">
                {items.map(({ t, i }) => {
                  const m = MODULE[t.module];
                  const sz = SIZE_CLASS[t.size];
                  const [front, back] = faces(t.module, stats, t.size, h24);
                  const colour = keepColours ? t.color ?? m.color : accent;
                  const c = col++;
                  return (
                    <button
                      key={`${t.module}-${i}`}
                      className={`tile ${sz} ${back ? "flip" : ""} ${over === i ? "dropbefore" : ""}`}
                      style={{ ["--c" as string]: colour, ["--i" as string]: i, ["--col" as string]: Math.floor(c / 2) }}
                      onClick={(e) => go(t.module, e)}
                      onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); open(moduleView(t.module), "background"); } }}
                      onContextMenu={(e) => tileMenu(i, e)}
                      onMouseMove={tilt}
                      onMouseLeave={untilt}
                      draggable
                      onDragStart={(e) => { dragFrom.current = i; e.dataTransfer.effectAllowed = "move"; }}
                      onDragOver={(e) => { e.preventDefault(); setOver(i); }}
                      onDragLeave={() => setOver((o) => (o === i ? null : o))}
                      onDrop={(e) => { e.preventDefault(); drop(i); }}
                      onDragEnd={() => { dragFrom.current = null; setOver(null); }}
                      aria-label={`${m.label} tile`}
                    >
                      {back ? (
                        <div className="faces">
                          <div className="face">{front}</div>
                          <div className="face">{back}</div>
                        </div>
                      ) : (
                        front
                      )}
                      {sz === "s" && <Icon name={m.icon} />}
                      <div className="name">
                        <span>{m.label}</span>
                        {sz !== "s" && <Icon name={m.icon} />}
                      </div>
                    </button>
                  );
                })}
                {g === "Plan" && (
                  <button className="tile s" style={{ ["--c" as string]: "#e671b8", ["--col" as string]: 4 }} onClick={() => void lock()} onMouseMove={tilt} onMouseLeave={untilt} aria-label="Lock tile">
                    <Icon name="lock" />
                    <div className="name"><span>Lock</span></div>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 28, fontSize: 12, opacity: 0.75 }}>
        Drag to reorder · right-click a tile to resize or change colour · Ctrl+click opens in split view · right-click the background to pin more tiles
      </div>
    </div>
  );
}
