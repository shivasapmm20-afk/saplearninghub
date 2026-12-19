// Top-level gate: first run -> lock screen -> launchpad / shell, plus the
// app-wide effects (theme, events, shortcuts, auto-lock, quiz reminders).
import { useCallback, useEffect, useRef, useState } from "react";
import { collectionsFor, moduleView, useHub, type Collection } from "../store/hub";
import { api, onFsChange, onSearchReady, onSync } from "../lib/api";
import { GOOGLE_DRIVE_URL } from "../lib/large";
import { DOW, ymd } from "../lib/dates";
import { FirstRun } from "./FirstRun";
import { LockScreen } from "./LockScreen";
import { Start } from "./Start";
import { MacDesk } from "./MacDesk";
import { newForView, Shell, useSyncNow } from "./Shell";
import { QuickSearch } from "./QuickSearch";
import { ContextMenu, Toasts } from "./Overlays";
import { quizSessions } from "./stats";
import { Loading } from "./ui";

const ALL: Collection[] = ["study", "notes", "links", "journal", "tasks", "interview", "goals", "exams", "books"];

function useTheme() {
  const a = useHub((s) => s.settings.appearance);
  const [sysDark, setSysDark] = useState(() => window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const f = (e: MediaQueryListEvent) => setSysDark(e.matches);
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);
  useEffect(() => {
    const el = document.documentElement;
    const theme = String(a.theme ?? "system");
    el.dataset.mode = theme === "dark" || (theme === "system" && sysDark) ? "dark" : "light";
    el.style.setProperty("--accent", String(a.accent || "#0a6ed1"));
    el.dataset.density = String(a.density ?? "comfortable");
    el.style.fontSize = { s: "13px", m: "14px", l: "15.5px" }[String(a.font_size ?? "m")] ?? "14px";
  }, [a.theme, a.accent, a.density, a.font_size, sysDark]);
}

function Unlocked() {
  const s = useHub();
  const layout = String(s.settings.appearance.home_layout ?? "metro");
  const mac = layout === "mac";
  const metro = layout === "metro";
  const [showStart, setShowStart] = useState(() => metro && useHub.getState().tabs.length === 0);
  const [leaving, setLeaving] = useState(false);
  const syncNow = useSyncNow();
  const fsTimer = useRef<ReturnType<typeof setTimeout>>();
  const pending = useRef(new Set<Collection>());

  // first load + backend events
  useEffect(() => {
    const st = useHub.getState();
    void st.loadSettings();
    void st.loadSync();
    void st.reload(...ALL);
    const un = [
      onSync((e) => {
        if (e.kind === "status") {
          const { kind: _k, ...status } = e;
          void _k;
          useHub.getState().setSync(status);
          if (status.state !== "syncing") void useHub.getState().loadSync();
        } else if (e.kind === "large_files") {
          const n = (p: string) => p.split("/").pop()!.replace(/\.cloud\.md$/i, "");
          if (e.moved.length) useHub.getState().toast(`${e.moved.map(n).join(", ")} ${e.moved.length === 1 ? "is" : "are"} over 50 MB, so ${e.moved.length === 1 ? "it was" : "they were"} moved to your Google Drive. ${e.moved.length === 1 ? "It still opens" : "They still open"} from the Hub.`, "info");
          if (e.too_large.length) useHub.getState().toast(`${e.too_large.map(n).join(", ")} is over 50 MB and can't go to GitHub. Install Google Drive for desktop and it will be stored there automatically.`, "bad", { label: "Get Google Drive", run: () => void api.openUrl(GOOGLE_DRIVE_URL) });
        } else {
          collectionsFor(e.paths).forEach((c) => pending.current.add(c));
          if (e.paths.some((p) => p.startsWith("_settings/"))) void useHub.getState().loadSettings();
          flush();
        }
      }),
      onFsChange((b) => {
        collectionsFor([...b.changed, ...b.external]).forEach((c) => pending.current.add(c));
        if ([...b.changed, ...b.external].some((p) => p.startsWith("_settings/"))) void useHub.getState().loadSettings();
        flush();
      }),
      onSearchReady((n) => useHub.setState({ searchDocs: n })),
    ];
    function flush() {
      clearTimeout(fsTimer.current);
      fsTimer.current = setTimeout(() => {
        const cs = [...pending.current];
        pending.current.clear();
        useHub.setState((x) => ({ fsTick: x.fsTick + 1 }));
        if (cs.length) void useHub.getState().reload(...cs);
      }, 350);
    }
    return () => un.forEach((p) => p.then((f) => f()).catch(() => undefined));
  }, []);

  // side-nav layout lands on the dashboard (spec 6.2 B)
  useEffect(() => {
    if (layout === "sidenav" && useHub.getState().tabs.length === 0) useHub.getState().open(moduleView("dashboard"), "tab");
    if (!metro) setShowStart(false);
  }, [metro, layout]);

  // metro: closing the last tab returns to Start
  useEffect(() => {
    if (metro && s.tabs.length === 0) setShowStart(true);
  }, [metro, s.tabs.length]);

  const home = useCallback(() => {
    if (metro) setShowStart(true);
    else useHub.getState().open(moduleView("dashboard"), "tab");
  }, [metro]);

  const leaveStart = useCallback(() => {
    setLeaving(true);
    setTimeout(() => {
      setShowStart(false);
      setLeaving(false);
    }, 260);
  }, []);

  // keyboard shortcuts (spec 13)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const st = useHub.getState();
      const ctrl = e.ctrlKey || e.metaKey;
      if (!ctrl) {
        if (e.key === "Escape" && showStart && st.tabs.length) leaveStart();
        return;
      }
      const key = e.key.toLowerCase();
      if (key === "k") { e.preventDefault(); st.setQuickSearch(true); }
      else if (key === "l") { e.preventDefault(); void st.lock(); }
      else if (key === "w") { e.preventDefault(); if (st.active) st.closeTab(st.active); }
      else if (key === "tab") {
        e.preventDefault();
        if (!st.tabs.length) return;
        const i = st.tabs.findIndex((t) => t.id === st.active);
        const n = st.tabs[(i + (e.shiftKey ? -1 : 1) + st.tabs.length) % st.tabs.length];
        st.activate(n.id);
        setShowStart(false);
      } else if (key === "\\") {
        e.preventDefault();
        const i = st.tabs.findIndex((t) => t.id === st.active);
        const other = st.tabs[i + 1] ?? st.tabs[i - 1];
        if (other) st.splitWith(other.id);
      } else if (key === "s") { e.preventDefault(); void syncNow(); }
      else if (key === "n") {
        e.preventDefault();
        st.open(newForView(st.tabs.find((t) => t.id === st.active)?.view), "tab");
        setShowStart(false);
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [showStart, leaveStart, syncNow]);

  // auto-lock after idle (spec 6.1)
  const autoLock = Number(s.settings.lock.auto_lock_minutes ?? 15);
  useEffect(() => {
    if (!autoLock) return;
    let last = Date.now();
    const bump = () => (last = Date.now());
    const evs = ["mousemove", "keydown", "mousedown", "wheel"];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => {
      if (Date.now() - last > autoLock * 60000) void useHub.getState().lock();
    }, 15000);
    return () => {
      clearInterval(t);
      evs.forEach((e) => window.removeEventListener(e, bump));
    };
  }, [autoLock]);

  // quiz reminders + due tasks into the bell (in-app while running)
  useEffect(() => {
    const check = () => {
      const st = useHub.getState();
      const now = new Date();
      const hm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      for (const q of quizSessions(st.data.schedule)) {
        if (q.days.includes(DOW[now.getDay()]) && q.time === hm) {
          const id = `quiz-${ymd(now)}-${q.time}`;
          if (!st.notices.some((n) => n.id === id)) {
            st.notify({ id, text: `Quiz time: ${q.mode === "mock-interview" ? "mock interview" : "review"} · ${q.questions} questions`, view: moduleView("interview") });
            st.toast(`Quiz time · ${q.questions} questions`, "info", { label: "Start", run: () => st.open(moduleView("interview"), "tab") });
          }
        }
      }
      const today = ymd(now);
      const due = st.data.tasks.filter((t) => String(t.fm.status) !== "done" && String(t.fm.due ?? "").slice(0, 10) === today);
      if (due.length) st.notify({ id: `tasks-${today}`, text: `${due.length} task${due.length === 1 ? "" : "s"} due today`, view: moduleView("tasks") });
    };
    const t = setInterval(check, 30000);
    const first = setTimeout(check, 4000);
    return () => {
      clearInterval(t);
      clearTimeout(first);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.ui = mac ? "mac" : "";
  }, [mac]);

  if (mac)
    return (
      <>
        <MacDesk />
        {s.quickSearch && <QuickSearch onOpen={() => undefined} />}
      </>
    );

  return (
    <>
      {(!showStart || s.tabs.length > 0) && (
        <div className={`shellwrap ${showStart ? "behind" : ""}`}>
          <Shell metro={metro} onHome={home} />
        </div>
      )}
      {metro && showStart && (
        <div className={`startwrap ${leaving ? "leaving" : ""}`}>
          <Start onOpen={leaveStart} />
        </div>
      )}
      {s.quickSearch && <QuickSearch onOpen={() => setShowStart(false)} />}
    </>
  );
}

export function App() {
  const status = useHub((s) => s.status);
  const bootError = useHub((s) => s.bootError);
  const refresh = useHub((s) => s.refreshStatus);
  useTheme();
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // background sync keeps running while locked: keep the chip fresh for the lock screen
  useEffect(() => {
    const un = onSync((e) => e.kind === "status" && useHub.getState().setSync((({ kind: _k, ...x }) => (void _k, x))(e)));
    return () => void un.then((f) => f()).catch(() => undefined);
  }, []);

  let body;
  if (bootError) body = <div className="loading"><div className="card" style={{ maxWidth: 520 }}><h3>The app couldn't start</h3><p className="small muted">{bootError}</p></div></div>;
  else if (!status) body = <Loading />;
  else if (!status.setup_complete) body = <FirstRun status={status} />;
  else if (!status.unlocked) body = <LockScreen />;
  else body = <Unlocked />;

  return (
    <>
      {body}
      <ContextMenu />
      <Toasts />
    </>
  );
}
