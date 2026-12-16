// App shell: side navigation (optional), top bar with real tabs, split panes.
import { useEffect, useMemo, useRef, useState } from "react";
import { useHub, moduleView, viewMeta, type Tab, type View } from "../store/hub";
import { api, chipText } from "../lib/api";
import { hhmm } from "../lib/dates";
import { str } from "../lib/fm";
import { Icon, type IconName } from "./icons";
import { MODULE, NAV, type ModuleId } from "./modules";
import { initials } from "./LockScreen";
import { TabView } from "./TabView";
import { IconBtn, openItems } from "./ui";

export function SyncChip({ compact }: { compact?: boolean }) {
  const sync = useHub((s) => s.sync);
  const open = useHub((s) => s.open);
  const h24 = useHub((s) => s.settings.appearance.clock_24h !== false);
  const st = sync?.status;
  const tone = !st ? "" : st.state === "failed" ? "bad" : st.state === "conflict" ? "warn" : st.state === "waiting" ? "warn" : st.state === "syncing" ? "info" : "ok";
  const icon: IconName = !st ? "sync" : st.state === "failed" ? "x" : st.state === "conflict" ? "warn" : st.state === "syncing" ? "sync" : st.state === "waiting" ? "clock" : "check";
  let text = st ? chipText(st) : "Sync";
  if (st?.state === "synced" && st.last_synced_at) text = `Synced ${hhmm(new Date(st.last_synced_at), h24)}${compact ? "" : ""}`;
  return (
    <button className={`syncchip ${tone}`} onClick={() => open(moduleView("settings", "sync"), "tab")} title={st?.message ?? "Open the sync panel"}>
      <Icon name={icon} className={st?.state === "syncing" ? "spin" : ""} />
      {text}
      {!compact && st?.state === "synced" && " · up to date"}
    </button>
  );
}

function Bell() {
  const notices = useHub((s) => s.notices);
  const markRead = useHub((s) => s.markNoticesRead);
  const open = useHub((s) => s.open);
  const [show, setShow] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const unread = notices.some((n) => !n.read);
  useEffect(() => {
    if (!show) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setShow(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [show]);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <IconBtn icon="bell" label="Notifications" badge={unread} onClick={() => { setShow(!show); markRead(); }} />
      {show && (
        <div className="popover" style={{ right: 0, width: 320 }}>
          <div className="ctxh">Notifications</div>
          {notices.length === 0 && <div className="small muted" style={{ padding: "6px 10px 10px" }}>Nothing new. Quiz reminders and due tasks show up here.</div>}
          {notices.map((n) => (
            <button key={n.id} className="notice" onClick={() => { if (n.view) open(n.view, "tab"); setShow(false); }}>
              <Icon name="bell" />
              <span className="grow">{n.text}</span>
              <span className="tiny muted">{hhmm(new Date(n.at))}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Sidebar() {
  const tabs = useHub((s) => s.tabs);
  const active = useHub((s) => s.active);
  const open = useHub((s) => s.open);
  const showMenu = useHub((s) => s.showMenu);
  const lock = useHub((s) => s.lock);
  const profile = useHub((s) => s.settings.profile);
  const cur = tabs.find((t) => t.id === active)?.view;
  const curModule = cur?.kind === "module" ? (cur.module === "goals" ? "exams" : cur.module) : cur?.kind === "topic" || cur?.kind === "chapter" || cur?.kind === "new-chapter" ? "study" : cur?.kind === "record" ? recordModule(cur.type) : null;
  const name = str(profile, "display_name", "Shiva Arul");
  return (
    <aside className="side">
      <div className="logo"><div className="mark">MM</div>SAP Learning Hub</div>
      {NAV.map((n) => {
        const v = moduleView(n.id);
        return (
          <button
            key={n.id}
            className={`nav ${curModule === n.id ? "on" : ""}`}
            onClick={(e) => open(v, e.ctrlKey || e.metaKey ? "split" : "tab")}
            onAuxClick={(e) => e.button === 1 && open(v, "background")}
            onContextMenu={(e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, openItems(v, (x) => open(x, "tab")), n.label); }}
          >
            <Icon name={MODULE[n.id].icon} />
            {n.label}
          </button>
        );
      })}
      <div className="foot">
        <SyncChip />
        <div className="row" style={{ gap: 4 }}>
          <button className="nav" style={{ width: "auto" }} onClick={() => void lock()}><Icon name="lock" />Lock</button>
          <button className={`nav ${curModule === "settings" ? "on" : ""}`} style={{ width: "auto" }} onClick={() => open(moduleView("settings"), "tab")}><Icon name="gear" />Settings</button>
        </div>
        <div className="prof">
          <div className="av">{initials(name)}</div>
          <div className="grow" style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600 }} className="trunc">{name}</div>
            <div className="tiny muted trunc">{str(profile, "role", "SAP MM Consultant")}</div>
          </div>
        </div>
      </div>
    </aside>
  );
}

export function recordModule(type: string): ModuleId {
  switch (type) {
    case "sap-note": return "sap-notes";
    case "question": return "interview";
    case "goal": case "exam": return "exams";
    case "link": return "links";
    case "book": return "books";
    case "task": return "tasks";
    case "journal": return "journal";
    case "syllabus": return "syllabus";
    default: return "search";
  }
}

function TabStrip({ onHome }: { onHome: () => void }) {
  const tabs = useHub((s) => s.tabs);
  const active = useHub((s) => s.active);
  const split = useHub((s) => s.split);
  const activate = useHub((s) => s.activate);
  const closeTab = useHub((s) => s.closeTab);
  const moveTab = useHub((s) => s.moveTab);
  const splitWith = useHub((s) => s.splitWith);
  const showMenu = useHub((s) => s.showMenu);
  const [over, setOver] = useState<number | null>(null);

  const menu = (t: Tab, e: React.MouseEvent) => {
    e.preventDefault();
    const i = tabs.indexOf(t);
    showMenu(e.clientX, e.clientY, [
      { label: "Open in split view", icon: "split", kbd: "Ctrl+\\", run: () => splitWith(t.id) },
      { label: "Close tab", icon: "x", kbd: "Ctrl+W", run: () => closeTab(t.id) },
      { label: "Close other tabs", icon: "x", run: () => tabs.filter((x) => x.id !== t.id).forEach((x) => closeTab(x.id)) },
      { label: "Close tabs to the right", icon: "x", run: () => tabs.slice(i + 1).forEach((x) => closeTab(x.id)) },
    ], viewMeta(t.view).title);
  };

  return (
    <div className="tabs" role="tablist" onDragLeave={() => setOver(null)}>
      {tabs.map((t, i) => {
        const m = viewMeta(t.view);
        const on = t.id === active;
        return (
          <div
            key={t.id}
            className={`tab ${on ? "on" : ""} ${split.includes(t.id) ? "insplit" : ""} ${over === i ? "dropbefore" : ""}`}
            role="tab"
            aria-selected={on}
            tabIndex={0}
            title={m.title}
            draggable
            onDragStart={(e) => { e.dataTransfer.setData("text/hub-tab", t.id); e.dataTransfer.effectAllowed = "move"; }}
            onDragOver={(e) => { if (e.dataTransfer.types.includes("text/hub-tab")) { e.preventDefault(); setOver(i); } }}
            onDrop={(e) => { const id = e.dataTransfer.getData("text/hub-tab"); setOver(null); if (id) moveTab(id, i); }}
            onClick={() => activate(t.id)}
            onKeyDown={(e) => e.key === "Enter" && activate(t.id)}
            onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); closeTab(t.id); } }}
            onContextMenu={(e) => menu(t, e)}
          >
            <Icon name={m.icon} />
            <span>{m.title}</span>
            <button className="tx" aria-label="Close tab" onClick={(e) => { e.stopPropagation(); closeTab(t.id); }}>
              <Icon name="x" className="x" />
            </button>
          </div>
        );
      })}
      <button className="iconbtn" aria-label="New tab" title="New tab" style={{ width: 30, height: 30 }} onClick={onHome}>
        <Icon name="plus" />
      </button>
      <span className="tiny muted" style={{ marginLeft: 6, whiteSpace: "nowrap" }}>{tabs.length} tab{tabs.length === 1 ? "" : "s"}</span>
    </div>
  );
}

function TopBar({ metro, onHome }: { metro: boolean; onHome: () => void }) {
  const setQuick = useHub((s) => s.setQuickSearch);
  const lock = useHub((s) => s.lock);
  const open = useHub((s) => s.open);
  const profile = useHub((s) => s.settings.profile);
  const timer = useHub((s) => s.timer);
  return (
    <div className="topbar">
      <IconBtn icon={metro ? "grid" : "home"} label="Home" onClick={onHome} />
      <TabStrip onHome={onHome} />
      {timer && (
        <button className="timerchip" onClick={() => open(moduleView("tasks"), "tab")} title="Task timer running">
          <Icon name="clock" /> <TimerClock since={timer.startedAt} />
        </button>
      )}
      <button className="searchbox" onClick={() => setQuick(true)}>
        <Icon name="search" />
        <span className="grow" style={{ textAlign: "left" }}>Search everything</span>
        <kbd>Ctrl</kbd>
        <kbd>K</kbd>
      </button>
      <SyncChip compact />
      <Bell />
      <IconBtn icon="lock" label="Lock (Ctrl+L)" onClick={() => void lock()} />
      <IconBtn icon="gear" label="Settings" onClick={() => open(moduleView("settings"), "tab")} />
      <div className="av" style={{ width: 32, height: 32, fontSize: 12 }} title={str(profile, "display_name", "Shiva Arul")}>
        {initials(str(profile, "display_name", "Shiva Arul"))}
      </div>
    </div>
  );
}

export function TimerClock({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.floor((Date.now() - since) / 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return <span>{p(Math.floor(s / 3600))}:{p(Math.floor((s % 3600) / 60))}:{p(s % 60)}</span>;
}

function Panes() {
  const tabs = useHub((s) => s.tabs);
  const active = useHub((s) => s.active);
  const split = useHub((s) => s.split);
  const activate = useHub((s) => s.activate);
  const closePane = useHub((s) => s.closePane);
  const splitWith = useHub((s) => s.splitWith);
  const [dropHint, setDropHint] = useState(false);
  const shown = split.length >= 2 ? split : active ? [active] : [];

  return (
    <div
      className={`panes n${shown.length}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("text/hub-tab") && split.length < 3) {
          e.preventDefault();
          setDropHint(true);
        }
      }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDropHint(false); }}
      onDrop={(e) => {
        setDropHint(false);
        const id = e.dataTransfer.getData("text/hub-tab");
        if (id) splitWith(id);
      }}
    >
      {tabs.map((t) => {
        const idx = shown.indexOf(t.id);
        const visible = idx >= 0;
        return (
          <div
            key={t.id}
            className={`pane ${visible ? "" : "hidden"} ${split.length >= 2 && t.id === active ? "focused" : ""}`}
            style={visible ? { order: idx } : undefined}
            onMouseDownCapture={() => visible && split.length >= 2 && t.id !== active && activate(t.id)}
          >
            {split.length >= 2 && visible && (
              <div className="panehead">
                <span className="tab on">
                  <Icon name={viewMeta(t.view).icon} />
                  <span>{viewMeta(t.view).title}</span>
                </span>
                <span className="grow" />
                <IconBtn icon="x" label="Close pane" onClick={() => closePane(t.id)} style={{ width: 28, height: 28 }} />
              </div>
            )}
            <div className="panebody">
              <TabView tab={t} visible={visible} />
            </div>
          </div>
        );
      })}
      {dropHint && <div className="splitdrop"><Icon name="split" /> Drop to open side by side (up to 3 panes)</div>}
    </div>
  );
}

export function Shell({ metro, onHome }: { metro: boolean; onHome: () => void }) {
  return (
    <div className="app">
      {!metro && <Sidebar />}
      <div className="main">
        <TopBar metro={metro} onHome={onHome} />
        <Panes />
      </div>
    </div>
  );
}

/** Ctrl+N: the most useful "new" for where you are (spec 13). */
export function newForView(v: View | undefined): View {
  if (!v) return { kind: "new-chapter" };
  if (v.kind === "topic") return { kind: "new-chapter", topic: v.name };
  return { kind: "new-chapter" };
}

export function useSyncNow() {
  const toast = useHub((s) => s.toast);
  return useMemo(
    () => () =>
      api.syncNow().then(
        () => toast("Syncing now…", "info"),
        (e) => toast(`Sync didn't start: ${(e as { message?: string }).message ?? e}`, "bad"),
      ),
    [toast],
  );
}
