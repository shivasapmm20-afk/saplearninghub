// "MacBook" home layout (user request 0.1.8): a desktop with a menu bar and
// clock, the user's wallpaper, a dock with magnifying module icons, and every
// open tab as a movable, resizable window with close / minimise / zoom buttons.
// Windows open from their dock icon, minimise back into it and close with a
// short scale-out. Tabs in the store stay the source of truth: one tab = one window.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPE } from "react";
import { api } from "../lib/api";
import { str } from "../lib/fm";
import { moduleView, useHub, viewMeta, type MenuItem, type Tab, type View } from "../store/hub";
import { Icon, type IconName } from "./icons";
import { MODULE, NAV, recordModule, type ModuleId } from "./modules";
import { useStats } from "./stats";
import { TabView } from "./TabView";
import { Avatar, useNow } from "./ui";
import { SyncChip, newForView } from "./Shell";
import { GRADS } from "./Colour";

const BAR = 30; // menu bar height
const DOCK = 92; // space kept free for the dock
const GEO_KEY = "hub.mac.geo";

interface Geo { x: number; y: number; w: number; h: number; max?: boolean }
type Phase = "opening" | "open" | "closing" | "minimising" | "min" | "restoring";

export function viewModule(v: View): ModuleId {
  if (v.kind === "module") return v.module === "goals" || v.module === "syllabus" ? "exams" : v.module;
  if (v.kind === "record") return recordModule(v.type);
  return "study";
}

const DOCK_IDS: ModuleId[] = [...NAV.map((n) => n.id), "settings"];
const tileGrad = (id: ModuleId) => {
  const c = MODULE[id].color;
  return `linear-gradient(160deg, color-mix(in srgb, ${c} 78%, #fff) 0%, ${c} 55%, color-mix(in srgb, ${c} 70%, #000) 100%)`;
};

function loadGeo(): Record<string, Geo> {
  try {
    return JSON.parse(localStorage.getItem(GEO_KEY) || "{}") as Record<string, Geo>;
  } catch {
    return {};
  }
}

// ------------------------------------------------------------------ dock

function Dock({ running, bounce, onPick, iconRef, onLaunchpad }: { running: Set<ModuleId>; bounce: ModuleId | null; onPick: (id: ModuleId) => void; iconRef: (id: ModuleId, el: HTMLElement | null) => void; onLaunchpad: () => void }) {
  const [mx, setMx] = useState<number | null>(null);
  const refs = useRef<Record<string, HTMLElement | null>>({});
  const scale = (id: string) => {
    const el = refs.current[id];
    if (mx === null || !el) return 1;
    const r = el.getBoundingClientRect();
    const d = Math.abs(mx - (r.left + r.width / 2));
    return 1 + 0.55 * Math.max(0, 1 - d / 120);
  };
  const item = (id: ModuleId) => {
    const s = scale(id);
    return (
      <button
        key={id}
        className={`dk-item ${bounce === id ? "bounce" : ""}`}
        aria-label={MODULE[id].label}
        ref={(el) => { refs.current[id] = el; iconRef(id, el); }}
        style={{ ["--s" as string]: s } as CSSProperties}
        onClick={() => onPick(id)}
      >
        <span className="dk-tip">{id === "exams" ? "Exam & syllabus" : NAV.find((n) => n.id === id)?.label ?? MODULE[id].label}</span>
        <span className="dk-icon" style={{ background: tileGrad(id) }}><Icon name={MODULE[id].icon} /></span>
        <i className={`dk-dot ${running.has(id) ? "on" : ""}`} />
      </button>
    );
  };
  return (
    <div className="dock-wrap">
      <div className="dock" onMouseMove={(e) => setMx(e.clientX)} onMouseLeave={() => setMx(null)}>
        <button className="dk-item" aria-label="Launchpad" ref={(el) => { refs.current.lp = el; }} style={{ ["--s" as string]: scale("lp") } as CSSProperties} onClick={onLaunchpad}>
          <span className="dk-tip">Launchpad</span>
          <span className="dk-icon lp-icon"><i /><i /><i /><i /><i /><i /><i /><i /><i /></span>
          <i className="dk-dot" />
        </button>
        {DOCK_IDS.filter((id) => id !== "settings").map(item)}
        <span className="dk-sep" />
        {item("settings")}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ window

function Win({ tab, geo, z, phase, focused, origin, onFocus, onGeo, onClose, onMin, onZoom }: {
  tab: Tab; geo: Geo; z: number; phase: Phase; focused: boolean; origin: { x: number; y: number } | null;
  onFocus: () => void; onGeo: (g: Geo) => void; onClose: () => void; onMin: () => void; onZoom: () => void;
}) {
  const meta = viewMeta(tab.view);
  const drag = useRef<{ kind: "move" | "size"; sx: number; sy: number; g: Geo } | null>(null);
  const down = (kind: "move" | "size") => (e: RPE) => {
    if (e.button !== 0) return;
    if (kind === "move" && (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    onFocus();
    drag.current = { kind, sx: e.clientX, sy: e.clientY, g: geo };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: RPE) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (d.kind === "move") {
      const base = d.g.max ? { ...d.g, max: false } : d.g;
      onGeo({ ...base, x: Math.max(-base.w + 120, Math.min(window.innerWidth - 120, base.x + dx)), y: Math.max(0, Math.min(window.innerHeight - BAR - 60, base.y + dy)) });
    } else onGeo({ ...d.g, max: false, w: Math.max(420, d.g.w + dx), h: Math.max(300, d.g.h + dy) });
  };
  const up = () => (drag.current = null);
  const g = geo.max ? { x: 8, y: 6, w: window.innerWidth - 16, h: window.innerHeight - BAR - DOCK - 6 } : geo;
  const ox = origin ? origin.x - g.x : g.w / 2;
  const oy = origin ? origin.y - BAR - g.y : g.h;
  return (
    <div
      className={`mwin ${phase} ${focused ? "focused" : ""}`}
      style={{ left: g.x, top: g.y, width: g.w, height: g.h, zIndex: z, transformOrigin: `${ox}px ${oy}px` }}
      onMouseDownCapture={onFocus}
      role="dialog"
      aria-label={meta.title}
    >
      <div className="mw-bar" onPointerDown={down("move")} onPointerMove={move} onPointerUp={up} onDoubleClick={onZoom}>
        <div className="lights">
          <button className="l close" aria-label="Close window" onClick={onClose}><svg viewBox="0 0 10 10"><path d="M2.5 2.5l5 5M7.5 2.5l-5 5" /></svg></button>
          <button className="l min" aria-label="Minimise window" onClick={onMin}><svg viewBox="0 0 10 10"><path d="M2 5h6" /></svg></button>
          <button className="l zoom" aria-label={geo.max ? "Restore window size" : "Zoom window"} onClick={onZoom}><svg viewBox="0 0 10 10"><path d="M3 7V3h4M7 3v4H3" /></svg></button>
        </div>
        <div className="mw-title"><Icon name={meta.icon} />{meta.title}</div>
      </div>
      <div className="mw-body">
        <TabView tab={tab} visible={phase !== "min"} />
      </div>
      {!geo.max && <div className="mw-size" onPointerDown={down("size")} onPointerMove={move} onPointerUp={up} aria-hidden />}
    </div>
  );
}

// ------------------------------------------------------------------ desktop widgets

function Widgets({ onOpen }: { onOpen: (v: View) => void }) {
  const s = useStats();
  const name = useHub((x) => str(x.settings.profile, "display_name", "Shiva Arul"));
  const now = useNow(30000);
  return (
    <div className="widgets">
      <button className="wdg big" onClick={() => onOpen(moduleView("dashboard"))}>
        <div className="w-k">{now.toLocaleDateString("en-GB", { weekday: "long" }).toUpperCase()}</div>
        <div className="w-day">{now.getDate()}</div>
        <div className="w-s">Welcome back, {name.split(" ")[0]}</div>
      </button>
      <button className="wdg" style={{ background: `linear-gradient(135deg,${GRADS[1][0]},${GRADS[1][1]})` }} onClick={() => onOpen(moduleView("exams"))}>
        <div className="w-k"><Icon name="flag" /> {s.exam.code || "Exam"}</div>
        <div className="w-v">{s.exam.daysLeft ?? "—"}<small> days</small></div>
        <div className="w-s">{s.exam.syllabusPct}% syllabus · readiness {s.exam.readiness}%</div>
      </button>
      <button className="wdg" style={{ background: `linear-gradient(135deg,${GRADS[2][0]},${GRADS[2][1]})` }} onClick={() => onOpen(moduleView("tasks"))}>
        <div className="w-k"><Icon name="check" /> Today</div>
        <div className="w-v">{s.tasks.dueToday}<small> task{s.tasks.dueToday === 1 ? "" : "s"}</small></div>
        <div className="w-s">{s.tasks.open} open · {s.interview.due} quiz questions due</div>
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ launchpad

function Launchpad({ onPick, onClose, closing }: { onPick: (id: ModuleId) => void; onClose: () => void; closing: boolean }) {
  const [q, setQ] = useState("");
  const ids = DOCK_IDS.filter((id) => (id === "exams" ? "exam & syllabus" : (NAV.find((n) => n.id === id)?.label ?? MODULE[id].label)).toLowerCase().includes(q.toLowerCase()));
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className={`launchpad ${closing ? "closing" : ""}`} onClick={onClose}>
      <input className="lp-search" autoFocus placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} onClick={(e) => e.stopPropagation()} aria-label="Search apps" />
      <div className="lp-grid">
        {ids.map((id, i) => (
          <button key={id} className="lp-app" style={{ ["--i" as string]: i } as CSSProperties} onClick={(e) => { e.stopPropagation(); onPick(id); }}>
            <span className="dk-icon" style={{ background: tileGrad(id) }}><Icon name={MODULE[id].icon} /></span>
            <span className="lp-name">{id === "exams" ? "Exam & syllabus" : NAV.find((n) => n.id === id)?.label ?? MODULE[id].label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ desk

export function MacDesk() {
  const tabs = useHub((s) => s.tabs);
  const active = useHub((s) => s.active);
  const open = useHub((s) => s.open);
  const activate = useHub((s) => s.activate);
  const closeTab = useHub((s) => s.closeTab);
  const showMenu = useHub((s) => s.showMenu);
  const lock = useHub((s) => s.lock);
  const setQuick = useHub((s) => s.setQuickSearch);
  const update = useHub((s) => s.updateSettings);
  const profile = useHub((s) => s.settings.profile);
  const h24 = useHub((s) => s.settings.appearance.clock_24h !== false);
  const now = useNow(1000);

  const [wall, setWall] = useState<string | null>(null);
  const [geo, setGeo] = useState<Record<string, Geo>>(loadGeo);
  const [order, setOrder] = useState<string[]>(() => tabs.map((t) => t.id));
  const [phase, setPhase] = useState<Record<string, Phase>>({});
  const [bounce, setBounce] = useState<ModuleId | null>(null);
  const [lp, setLp] = useState<"" | "open" | "closing">(() => (tabs.length ? "" : "open"));
  const closeLp = useCallback(() => {
    setLp("closing");
    setTimeout(() => setLp(""), 260);
  }, []);
  const icons = useRef<Record<string, HTMLElement | null>>({});
  const seen = useRef(new Set(tabs.map((t) => t.id)));

  useEffect(() => {
    api.lockScreen()
      .then((l) => (l.wallpaper_count > 0 ? api.lockScreenWallpaper(0) : null))
      .then((u) => u && setWall(u))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    localStorage.setItem(GEO_KEY, JSON.stringify(geo));
  }, [geo]);

  const iconCenter = useCallback((id: ModuleId) => {
    const el = icons.current[id];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, []);

  // new tabs become windows: place them in a cascade and play the open animation
  useEffect(() => {
    const fresh = tabs.filter((t) => !seen.current.has(t.id));
    if (!fresh.length) {
      setOrder((o) => o.filter((id) => tabs.some((t) => t.id === id)));
      return;
    }
    fresh.forEach((t) => seen.current.add(t.id));
    setGeo((g) => {
      const next = { ...g };
      fresh.forEach((t, i) => {
        if (next[t.id]) return;
        const n = (Object.keys(next).length + i) % 6;
        const w = Math.min(1180, window.innerWidth - 160);
        const y = 16 + n * 26;
        const h = Math.min(780, window.innerHeight - BAR - DOCK - 10 - y);
        next[t.id] = { x: Math.max(20, (window.innerWidth - w) / 2 - 60 + n * 28), y, w, h };
      });
      return next;
    });
    setOrder((o) => [...o.filter((id) => tabs.some((t) => t.id === id)), ...fresh.map((t) => t.id)]);
    setPhase((p) => ({ ...p, ...Object.fromEntries(fresh.map((t) => [t.id, "opening" as Phase])) }));
    setTimeout(() => setPhase((p) => ({ ...p, ...Object.fromEntries(fresh.map((t) => [t.id, "open" as Phase])) })), 420);
  }, [tabs]);

  // the store's active tab is the front window
  useEffect(() => {
    if (!active) return;
    setOrder((o) => (o[o.length - 1] === active ? o : [...o.filter((x) => x !== active), active]));
    setPhase((p) => (p[active] === "min" ? { ...p, [active]: "restoring" } : p));
    setTimeout(() => setPhase((p) => (p[active] === "restoring" ? { ...p, [active]: "open" } : p)), 420);
  }, [active]);

  const focus = (id: string) => {
    if (useHub.getState().active !== id) activate(id);
    setOrder((o) => (o[o.length - 1] === id ? o : [...o.filter((x) => x !== id), id]));
  };
  const close = (id: string) => {
    setPhase((p) => ({ ...p, [id]: "closing" }));
    setTimeout(() => {
      closeTab(id);
      setGeo((g) => { const n = { ...g }; delete n[id]; return n; });
    }, 200);
  };
  const minimise = (id: string) => {
    setPhase((p) => ({ ...p, [id]: "minimising" }));
    setTimeout(() => {
      setPhase((p) => ({ ...p, [id]: "min" }));
      // hand focus to the next visible window
      const next = [...order].reverse().find((x) => x !== id && phase[x] !== "min");
      if (next) activate(next);
    }, 460);
  };
  const restore = (id: string) => {
    setPhase((p) => ({ ...p, [id]: "restoring" }));
    focus(id);
    setTimeout(() => setPhase((p) => ({ ...p, [id]: "open" })), 420);
  };
  const zoom = (id: string) => setGeo((g) => ({ ...g, [id]: { ...g[id], max: !g[id]?.max } }));

  const running = useMemo(() => new Set(tabs.map((t) => viewModule(t.view))), [tabs]);
  const pick = (id: ModuleId) => {
    const wins = tabs.filter((t) => viewModule(t.view) === id);
    if (wins.length) {
      const top = [...order].reverse().find((x) => wins.some((w) => w.id === x)) ?? wins[0].id;
      if (phase[top] === "min") restore(top);
      else focus(top);
      return;
    }
    setBounce(id);
    setTimeout(() => setBounce(null), 1300);
    setTimeout(() => open(moduleView(id), "tab"), 450);
  };

  const front = [...order].reverse().find((id) => phase[id] !== "min" && tabs.some((t) => t.id === id)) ?? null;
  const frontTab = tabs.find((t) => t.id === front);
  const appName = frontTab ? viewMeta(frontTab.view).title : "SAP Learning Hub";

  const menu = (items: MenuItem[], title: string) => (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, items, title);
  };
  const layoutItems: MenuItem[] = [
    { label: "MacBook desktop", icon: "layout", run: () => void update("appearance", { home_layout: "mac" }) },
    { label: "Side panel", icon: "list", run: () => void update("appearance", { home_layout: "sidenav" }) },
    { label: "Metro tiles", icon: "grid", run: () => void update("appearance", { home_layout: "metro" }) },
  ];
  const menus: [string, MenuItem[]][] = [
    ["File", [
      { label: "New chapter", icon: "plus", kbd: "Ctrl+N", run: () => open(newForView(frontTab?.view), "tab") },
      { label: "New task", icon: "check", run: () => open(moduleView("tasks"), "tab") },
      { label: "Log what I learned", icon: "pen", run: () => open(moduleView("journal"), "tab") },
      { divider: true },
      { label: "Close window", icon: "x", kbd: "Ctrl+W", run: () => front && close(front) },
    ]],
    ["View", [{ label: "Search everything", icon: "search", kbd: "Ctrl+K", run: () => setQuick(true) }, { divider: true }, { heading: true, label: "Layout" }, ...layoutItems]],
    ["Go", [{ label: "Launchpad", icon: "grid" as IconName, run: () => setLp("open") }, { divider: true } as MenuItem, ...DOCK_IDS.map((id) => ({ label: id === "exams" ? "Exam & syllabus" : NAV.find((n) => n.id === id)?.label ?? MODULE[id].label, icon: MODULE[id].icon as IconName, run: () => pick(id) }))]],
    ["Window", [
      { label: "Minimise", icon: "chevd", run: () => front && minimise(front) },
      { label: "Zoom", icon: "layout", run: () => front && zoom(front) },
      { label: "Bring all to front", icon: "layers", run: () => tabs.forEach((t) => phase[t.id] === "min" && restore(t.id)) },
      ...(tabs.length ? [{ divider: true } as MenuItem] : []),
      ...tabs.map((t) => ({ label: `${phase[t.id] === "min" ? "◦ " : t.id === front ? "✓ " : ""}${viewMeta(t.view).title}`, icon: viewMeta(t.view).icon, run: () => (phase[t.id] === "min" ? restore(t.id) : focus(t.id)) })),
    ]],
  ];

  return (
    <div className="macdesk" style={wall ? { backgroundImage: `url("${wall}")` } : undefined}>
      <header className="menubar">
        <button className="mb-mark" aria-label="SAP Learning Hub menu" onClick={menu([
          { label: "Settings…", icon: "gear", run: () => open(moduleView("settings"), "tab") },
          { label: "Profile…", icon: "user", run: () => open(moduleView("settings", "profile"), "tab") },
          { divider: true },
          { label: "Lock", icon: "lock", kbd: "Ctrl+L", run: () => void lock() },
        ], "SAP Learning Hub")}>SA</button>
        <b className="mb-app">{appName}</b>
        {menus.map(([t, items]) => <button key={t} className="mb-item" onClick={menu(items, t)}>{t}</button>)}
        <span className="grow" />
        <SyncChip compact />
        <button className="mb-ico" aria-label="Search" onClick={() => setQuick(true)}><Icon name="search" /></button>
        <button className="mb-ico" aria-label="Lock" onClick={() => void lock()}><Icon name="lock" /></button>
        <button className="mb-ico" aria-label="Profile" onClick={() => open(moduleView("settings", "profile"), "tab")}><Avatar name={str(profile, "display_name", "Shiva Arul")} size={20} /></button>
        <span className="mb-clock">
          {now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}&nbsp;&nbsp;
          {now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: !h24 })}
        </span>
      </header>
      <main className="desk">
        <Widgets onOpen={(v) => pick(viewModule(v))} />
        {tabs.map((t) => {
          const z = 10 + order.indexOf(t.id);
          const g = geo[t.id] ?? { x: 80, y: 30, w: 1000, h: 700 };
          return (
            <Win
              key={t.id}
              tab={t}
              geo={g}
              z={z}
              phase={phase[t.id] ?? "open"}
              focused={t.id === front}
              origin={iconCenter(viewModule(t.view))}
              onFocus={() => focus(t.id)}
              onGeo={(ng) => setGeo((x) => ({ ...x, [t.id]: ng }))}
              onClose={() => close(t.id)}
              onMin={() => minimise(t.id)}
              onZoom={() => zoom(t.id)}
            />
          );
        })}
      </main>
      {lp && <Launchpad closing={lp === "closing"} onClose={closeLp} onPick={(id) => { closeLp(); setTimeout(() => pick(id), 120); }} />}
      <Dock running={running} bounce={bounce} onPick={pick} onLaunchpad={() => (lp === "open" ? closeLp() : setLp("open"))} iconRef={(id, el) => { icons.current[id] = el; }} />
    </div>
  );
}
