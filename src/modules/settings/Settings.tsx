// Settings (spec 7): appearance, profile, lock screen, sync panel, GitHub,
// interview prep, about & updates. Everything but secrets lives in _settings/.
import { useEffect, useState, type ReactNode } from "react";
import { api, inTauri } from "../../lib/api";
import { hhmm, relative } from "../../lib/dates";
import { str } from "../../lib/fm";
import type { Conflict, LargeFolder, TrashItem } from "../../lib/types";
import { GOOGLE_DRIVE_URL } from "../../lib/large";
import { moduleView, useHub } from "../../store/hub";
import { ACCENTS } from "../../app/modules";
import { Icon, type IconName } from "../../app/icons";
import { DEFAULT_WALLS } from "../../app/LockScreen";
import { Avatar } from "../../app/ui";
import { Btn, Card, Chip, errText, Field, InlineInput, Modal, PageHead, Seg, Spinner, Toggle, useTab } from "../../app/ui";

type Section = "appearance" | "profile" | "lock" | "sync" | "storage" | "github" | "interview" | "about";
const ITEMS: [Section, string, IconName][] = [
  ["appearance", "Appearance", "palette"],
  ["profile", "Profile", "user"],
  ["lock", "Lock screen", "lock"],
  ["sync", "Sync", "sync"],
  ["storage", "Big files", "folder"],
  ["github", "GitHub", "github"],
  ["interview", "Interview prep", "quiz"],
  ["about", "About & updates", "info"],
];

function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="row setrow">
      <div className="grow"><div>{label}</div>{hint && <div className="tiny muted">{hint}</div>}</div>
      {children}
    </div>
  );
}

function Appearance() {
  const a = useHub((s) => s.settings.appearance);
  const update = useHub((s) => s.updateSettings);
  const set = (k: string, v: unknown) => void update("appearance", { [k]: v });
  const layout = String(a.home_layout ?? "metro");
  const accent = String(a.accent ?? "#0a6ed1").toLowerCase();
  return (
    <>
      <Card title="Home layout">
        <div className="small muted" style={{ margin: "-6px 0 12px" }}>Switches instantly. Open tabs stay open.</div>
        <div className="g g3" style={{ maxWidth: 900 }}>
          <button className={`opt ${layout === "metro" ? "on" : ""}`} onClick={() => set("home_layout", "metro")}>
            <div className="minimetro">{["#00aba9", "#00aba9", "#7b2fd0", "#f09609", "#339933", "#e3008c", "#00aba9", "#00aba9", "#7b2fd0", "#f09609", "#339933", "#e3008c", "#1ba1e2", "#1ba1e2", "#d24726", "#8cbf26", "#a05000", "#2d89ef"].map((c, i) => <i key={i} style={{ background: c }} />)}</div>
            <div className="row"><b className="grow">Metro tiles</b>{layout === "metro" && <Chip tone="acc">On</Chip>}</div>
            <div className="tiny muted">Full-screen live tiles, Windows 8 style</div>
          </button>
          <button className={`opt ${layout === "sidenav" ? "on" : ""}`} onClick={() => set("home_layout", "sidenav")}>
            <div className="minisn"><div>{Array.from({ length: 6 }, (_, i) => <i key={i} />)}</div><div>{Array.from({ length: 4 }, (_, i) => <i key={i} />)}</div></div>
            <div className="row"><b className="grow">Side navigation</b>{layout === "sidenav" && <Chip tone="acc">On</Chip>}</div>
            <div className="tiny muted">Sidebar + dashboard landing page</div>
          </button>
          <button className={`opt ${layout === "mac" ? "on" : ""}`} onClick={() => set("home_layout", "mac")}>
            <div className="minimac"><span className="mm-bar" /><span className="mm-win" /><span className="mm-dock">{["#00aba9", "#7b2fd0", "#f09609", "#339933", "#e3008c", "#1ba1e2", "#d24726"].map((c) => <i key={c} style={{ background: c }} />)}</span></div>
            <div className="row"><b className="grow">Mac mode</b>{layout === "mac" && <Chip tone="acc">On</Chip>}</div>
            <div className="tiny muted">Menu bar, dock, Launchpad and app windows, like a MacBook</div>
          </button>
        </div>
      </Card>
      <Card title="Theme">
        <Seg value={String(a.theme ?? "system")} onChange={(v) => set("theme", v)} options={[["light", <><Icon name="sun" /> Light</>], ["dark", <><Icon name="moon" /> Dark</>], ["system", <><Icon name="gear" /> Follow system</>]]} />
        <h3 style={{ marginTop: 18 }}>Accent colour</h3>
        <div className="row wrap" style={{ gap: 12 }}>
          {ACCENTS.map(([n, c]) => (
            <div key={n} className="col" style={{ gap: 4, alignItems: "center" }}>
              <button className={`swatch ${accent === c ? "on" : ""}`} style={{ background: c }} aria-label={n} onClick={() => set("accent", c)} />
              <span className="tiny muted">{n}</span>
            </div>
          ))}
          <div className="col" style={{ gap: 4, alignItems: "center" }}>
            <label className="swatch custom" style={{ background: "conic-gradient(red,yellow,lime,cyan,blue,magenta,red)" }} aria-label="Custom colour">
              <input type="color" value={accent} onChange={(e) => set("accent", e.target.value)} />
            </label>
            <span className="tiny muted">Custom</span>
          </div>
        </div>
        <div className="g g2" style={{ marginTop: 18, maxWidth: 640, gap: 12 }}>
          <Row label="Tiles keep their own colours"><Toggle label="Tiles keep own colours" on={a.tiles_keep_colours !== false} onChange={(v) => set("tiles_keep_colours", v)} /></Row>
          <Row label="24-hour clock"><Toggle label="24-hour clock" on={a.clock_24h !== false} onChange={(v) => set("clock_24h", v)} /></Row>
          <Row label="Font size"><Seg value={String(a.font_size ?? "m")} onChange={(v) => set("font_size", v)} options={[["s", "S"], ["m", "M"], ["l", "L"]]} /></Row>
          <Row label="Density"><Seg value={String(a.density ?? "comfortable")} onChange={(v) => set("density", v)} options={[["compact", "Compact"], ["comfortable", "Comfortable"]]} /></Row>
        </div>
      </Card>
    </>
  );
}

function Profile() {
  const p = useHub((s) => s.settings.profile);
  const exams = useHub((s) => s.data.exams);
  const update = useHub((s) => s.updateSettings);
  const set = (k: string, v: unknown) => void update("profile", { [k]: v });
  const photo = useHub((s) => s.photo);
  const loadPhoto = useHub((s) => s.loadPhoto);
  const toast = useHub((s) => s.toast);
  const pick = async () => {
    let src: string | null = null;
    if (inTauri()) {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const r = await open({ multiple: false, directory: false, filters: [{ name: "Picture", extensions: ["png", "jpg", "jpeg", "webp", "bmp", "gif"] }] });
      src = typeof r === "string" ? r : null;
    } else src = "C:\\Users\\Shiva\\Pictures\\me.jpg";
    if (!src) return;
    try { await api.profilePhotoSet(src); await loadPhoto(); toast("Profile photo updated", "ok"); } catch (e) { toast(errText(e), "bad"); }
  };
  const remove = async () => {
    try { await api.profilePhotoRemove(); await loadPhoto(); toast("Profile photo removed", "ok"); } catch (e) { toast(errText(e), "bad"); }
  };
  return (
    <Card title="Profile">
      <div className="row" style={{ gap: 18, marginBottom: 18 }}>
        <button className="avbtn photopick" onClick={() => void pick()} aria-label={photo ? "Change profile photo" : "Add profile photo"}>
          <Avatar name={str(p, "display_name", "Shiva Arul")} size={96} />
          <span className="photoedit"><Icon name="edit" /></span>
        </button>
        <div className="col" style={{ gap: 8 }}>
          <b>Profile photo</b>
          <div className="small muted">Shown on the lock screen, the start screen, the dashboard and the top bar. Synced to every PC.</div>
          <div className="row" style={{ gap: 8 }}>
            <Btn primary icon="upload" onClick={() => void pick()}>{photo ? "Change photo" : "Add photo"}</Btn>
            {photo && <Btn icon="trash" onClick={() => void remove()}>Remove</Btn>}
          </div>
        </div>
      </div>
      <div className="g g2" style={{ maxWidth: 680, gap: 14 }}>
        <Field label="Display name (lock screen says “Welcome, …”)"><InlineInput label="Display name" value={str(p, "display_name", "Shiva Arul")} onCommit={(v) => v.trim() && set("display_name", v.trim())} /></Field>
        <Field label="Role"><InlineInput label="Role" value={str(p, "role")} onCommit={(v) => set("role", v)} /></Field>
        <Field label="Target exam">
          <select className="field" value={str(p, "target_exam")} onChange={(e) => set("target_exam", e.target.value)}>
            {!exams.some((e) => str(e.fm, "code") === str(p, "target_exam")) && <option>{str(p, "target_exam")}</option>}
            {exams.map((e) => <option key={e.path}>{str(e.fm, "code")}</option>)}
          </select>
        </Field>
        <Field label="Exam date"><InlineInput type="date" label="Exam date" value={str(p, "exam_date").slice(0, 10)} onCommit={(v) => set("exam_date", v || null)} /></Field>
      </div>
    </Card>
  );
}

function ChangePin({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ old: "", pin: "", pin2: "" });
  const [err, setErr] = useState("");
  const toast = useHub((s) => s.toast);
  const go = async () => {
    if (!/^\d{4,12}$/.test(f.pin)) return setErr("Use 4 to 12 digits");
    if (f.pin !== f.pin2) return setErr("The two PINs don't match");
    try {
      await api.changePin(f.old, f.pin);
      toast("PIN changed", "ok");
      onClose();
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal title="Change PIN" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn primary onClick={go}>Change PIN</Btn></>}>
      <div className="col">
        <Field label="Current PIN"><input className="field" type="password" inputMode="numeric" value={f.old} onChange={(e) => setF({ ...f, old: e.target.value })} /></Field>
        <Field label="New PIN"><input className="field" type="password" inputMode="numeric" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value })} /></Field>
        <Field label="New PIN again"><input className="field" type="password" inputMode="numeric" value={f.pin2} onChange={(e) => setF({ ...f, pin2: e.target.value })} onKeyDown={(e) => e.key === "Enter" && go()} /></Field>
        {err && <div className="small" style={{ color: "var(--bad)" }}>{err}</div>}
      </div>
    </Modal>
  );
}

function LockSettings() {
  const lock = useHub((s) => s.settings.lock);
  const profile = useHub((s) => s.settings.profile);
  const update = useHub((s) => s.updateSettings);
  const loadSettings = useHub((s) => s.loadSettings);
  const toast = useHub((s) => s.toast);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [pin, setPin] = useState(false);
  const list = Array.isArray(lock.wallpapers) ? (lock.wallpapers as string[]) : [];

  useEffect(() => {
    Promise.all(list.map((_, i) => api.lockScreenWallpaper(i).catch(() => null))).then((u) => setThumbs(u.map((x) => x ?? "")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(list)]);

  const add = async () => {
    if (list.length >= 5) return toast("Maximum 5 wallpapers. Remove one to add another.", "info");
    if (!inTauri()) return toast("Pick a picture in the desktop app", "info");
    const { open } = await import("@tauri-apps/plugin-dialog");
    const f = await open({ multiple: false, filters: [{ name: "Pictures", extensions: ["jpg", "jpeg", "png", "webp"] }] });
    if (typeof f !== "string") return;
    try {
      await api.wallpaperAdd(f);
      await loadSettings();
    } catch (e) {
      toast(errText(e), "bad");
    }
  };
  const remove = async (p: string) => {
    try {
      await api.wallpaperRemove(p);
      await loadSettings();
    } catch (e) {
      toast(errText(e), "bad");
    }
  };
  const move = async (i: number, d: number) => {
    const next = [...list];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    try {
      await api.wallpaperReorder(next);
      await loadSettings();
    } catch (e) {
      toast(errText(e), "bad");
    }
  };

  return (
    <>
      <Card title={`Wallpapers · ${list.length} of 5`}>
        <div className="small muted" style={{ margin: "-6px 0 12px" }}>Stored in _settings/wallpapers/ so every machine shows them. Until you add your own, built-in gradients rotate.</div>
        <div className="row wrap" style={{ gap: 12 }}>
          {list.map((p, i) => (
            <div key={p} className="wpthumb" style={{ background: thumbs[i] ? `url("${thumbs[i]}") center/cover` : DEFAULT_WALLS[i % 5] }}>
              <span>{i + 1}</span>
              <div className="wpact">
                {i > 0 && <button aria-label="Move left" onClick={() => void move(i, -1)}><Icon name="back" /></button>}
                {i < list.length - 1 && <button aria-label="Move right" onClick={() => void move(i, 1)}><Icon name="chev" /></button>}
                <button aria-label="Remove" onClick={() => void remove(p)}><Icon name="trash" /></button>
              </div>
            </div>
          ))}
          {list.length === 0 && DEFAULT_WALLS.map((w, i) => <div key={i} className="wpthumb" style={{ background: w, opacity: 0.6 }}><span>built-in</span></div>)}
          <button className="wpthumb addwp" onClick={add} disabled={list.length >= 5} aria-label="Add wallpaper"><Icon name="plus" /></button>
        </div>
        {list.length >= 5 && <div className="callout" style={{ marginTop: 12 }}><Icon name="info" /><span className="small">Maximum 5 wallpapers. Remove one to add another.</span></div>}
        <div className="g g2" style={{ marginTop: 16, maxWidth: 680, gap: 12 }}>
          <Row label="Change every" hint="3 to 60 seconds">
            <input className="field slim" type="number" min={3} max={60} style={{ width: 80 }} value={Number(lock.wallpaper_interval_s ?? 8)} onChange={(e) => { const n = Number(e.target.value); if (n >= 3 && n <= 60) void update("lock", { wallpaper_interval_s: n }); }} aria-label="Wallpaper interval" />
          </Row>
          <Row label="Auto-lock after">
            <Seg value={String(lock.auto_lock_minutes ?? 15)} onChange={(v) => void update("lock", { auto_lock_minutes: Number(v) })} options={[["0", "Off"], ["5", "5"], ["15", "15"], ["30", "30"], ["60", "60"]]} />
          </Row>
        </div>
      </Card>
      <Card title="PIN">
        <div className="row"><Btn icon="lock" onClick={() => setPin(true)}>Change PIN</Btn><span className="small muted">Forgot PIN? On the lock screen, re-enter your GitHub token to reset it.</span></div>
      </Card>
      <Card title="Greeting">
        <div className="row">
          <InlineInput label="Display name" value={str(profile, "display_name", "Shiva Arul")} onCommit={(v) => v.trim() && void update("profile", { display_name: v.trim() })} style={{ maxWidth: 280 }} />
          <span className="small muted">Shown as “Welcome, {str(profile, "display_name", "Shiva Arul")}” on every lock</span>
        </div>
      </Card>
      {pin && <ChangePin onClose={() => setPin(false)} />}
    </>
  );
}

const STATE_CHIP: Record<string, ["ok" | "bad" | "warn" | "info", IconName, string]> = {
  synced: ["ok", "check", "Synced"],
  syncing: ["info", "sync", "Syncing…"],
  failed: ["bad", "x", "Failed"],
  waiting: ["warn", "clock", "Waiting"],
  conflict: ["warn", "warn", "Conflict"],
  idle: ["info", "sync", "Not synced yet"],
};

function Sync() {
  const sync = useHub((s) => s.sync);
  const settings = useHub((s) => s.settings.sync);
  const update = useHub((s) => s.updateSettings);
  const loadSync = useHub((s) => s.loadSync);
  const status = useHub((s) => s.status);
  const toast = useHub((s) => s.toast);
  const tab = useTab();
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [trash, setTrash] = useState<TrashItem[]>([]);
  const [showErr, setShowErr] = useState(false);
  const st = sync?.status;
  const running = sync?.running || st?.state === "syncing";

  useEffect(() => {
    void loadSync();
    api.conflictsList().then(setConflicts).catch(() => setConflicts([]));
    api.listTrash().then(setTrash).catch(() => setTrash([]));
  }, [loadSync, st?.state]);

  const now = async () => {
    try {
      await api.syncNow();
    } catch (e) {
      toast(errText(e), "bad");
    }
  };

  const resolve = async (c: Conflict, choice: "keep_mine" | "keep_theirs" | "keep_both") => {
    try {
      await api.conflictResolve(c.copy, { choice });
      setConflicts(await api.conflictsList());
      toast("Conflict resolved", "ok");
    } catch (e) {
      toast(errText(e), "bad");
    }
  };

  const line = (() => {
    if (!st) return ["info", "Checking…"] as const;
    if (st.state === "synced") return ["ok", `Last synced ${st.last_synced_at ? `${hhmm(new Date(st.last_synced_at))} ${relative(st.last_synced_at).startsWith("today") ? "today" : relative(st.last_synced_at)}` : ""} · all files up to date`] as const;
    if (st.state === "syncing") return ["info", `Syncing… ${st.message}`] as const;
    if (st.state === "failed") return ["bad", `Sync failed${st.last_attempt_at ? ` at ${hhmm(new Date(st.last_attempt_at))}` : ""}: ${st.message}`] as const;
    if (st.state === "waiting") return ["warn", `${st.message}${st.pending_changes ? ` · ${st.pending_changes} change${st.pending_changes === 1 ? "" : "s"} waiting to upload` : ""}`] as const;
    if (st.state === "conflict") return ["warn", `${st.conflicts.length} file${st.conflicts.length === 1 ? "" : "s"} need${st.conflicts.length === 1 ? "s" : ""} your choice`] as const;
    return ["info", st.message || "Not synced yet"] as const;
  })();

  return (
    <>
      <Card>
        <div className="row" style={{ gap: 16 }}>
          <Btn primary icon="sync" onClick={now} disabled={running} style={{ padding: "10px 18px" }}>{running ? "Syncing…" : st?.state === "failed" ? "Retry" : "Sync now"}</Btn>
          <div className="grow">
            <div className="row" style={{ gap: 8, color: `var(--${line[0]})`, fontWeight: 600 }}>
              {running ? <Spinner /> : <Icon name={STATE_CHIP[st?.state ?? "idle"][1]} />}
              {line[1]}
            </div>
            <div className="small muted">Local folder {status?.data_dir ?? "—"} ↔ github.com/{status?.repo ?? "—"} (private)</div>
            {st?.detail && <button className="linkbtn small" onClick={() => setShowErr(!showErr)}>{showErr ? "Hide details" : "Show details"}</button>}
            {showErr && st?.detail && <div className="fm" style={{ marginTop: 6 }}>{st.detail}</div>}
          </div>
          {st?.state === "conflict" && <Btn icon="warn" onClick={() => document.getElementById("resolver")?.scrollIntoView({ behavior: "smooth" })}>Open resolver</Btn>}
        </div>
      </Card>
      {conflicts.length > 0 && (
        <Card title={`Conflicts · ${conflicts.length}`}>
          <div id="resolver" className="small muted" style={{ marginBottom: 8 }}>The same file changed here and on another machine. Nothing is lost: your version is in the conflict copy. Pick what to keep.</div>
          {conflicts.map((c) => (
            <div key={c.copy} className="listrow">
              <Icon name="warn" />
              <div className="grow" style={{ minWidth: 0 }}><div className="small trunc" style={{ fontWeight: 600 }}>{c.path}</div><div className="tiny muted trunc">{c.copy}</div></div>
              <Btn small onClick={() => void resolve(c, "keep_mine")}>Keep mine</Btn>
              <Btn small onClick={() => void resolve(c, "keep_theirs")}>Keep theirs</Btn>
              <Btn small onClick={() => void resolve(c, "keep_both")}>Keep both</Btn>
            </div>
          ))}
        </Card>
      )}
      <Card title="Sync history · last 20" style={{ padding: 0 }}>
        <table className="t">
          <thead><tr><th>Time</th><th>Result</th><th>Trigger</th><th>Pulled</th><th>Pushed</th><th>Detail</th></tr></thead>
          <tbody>
            {(sync?.history ?? []).slice(0, 20).map((h, i) => {
              const c = STATE_CHIP[h.result] ?? STATE_CHIP.idle;
              return (
                <tr key={i}>
                  <td className="small" style={{ whiteSpace: "nowrap" }}>{hhmm(new Date(h.at))} <span className="tiny muted">{relative(h.at).startsWith("today") ? "" : relative(h.at)}</span></td>
                  <td><Chip tone={c[0]}>{c[2]}</Chip></td>
                  <td className="small muted">{h.trigger}</td>
                  <td className="small">{h.pulled}</td>
                  <td className="small">{h.pushed}</td>
                  <td className="small muted">{h.error ?? `${h.duration_ms} ms`}</td>
                </tr>
              );
            })}
            {!sync?.history.length && <tr><td colSpan={6} className="small muted">No syncs yet.</td></tr>}
          </tbody>
        </table>
      </Card>
      <Card title="Options">
        <div className="g g2" style={{ maxWidth: 680, gap: 12 }}>
          <Row label="Auto-sync"><Toggle label="Auto-sync" on={settings.auto_sync !== false} onChange={(v) => void update("sync", { auto_sync: v })} /></Row>
          <Row label="Push delay" hint="seconds after you stop typing">
            <input className="field slim" type="number" min={1} max={600} style={{ width: 80 }} value={Number(settings.push_delay_s ?? 5)} onChange={(e) => { const n = Number(e.target.value); if (n >= 1 && n <= 600) void update("sync", { push_delay_s: n }); }} aria-label="Push delay" />
          </Row>
          <Row label="Pull every" hint="seconds">
            <input className="field slim" type="number" min={15} max={3600} style={{ width: 80 }} value={Number(settings.pull_interval_s ?? 60)} onChange={(e) => { const n = Number(e.target.value); if (n >= 15 && n <= 3600) void update("sync", { pull_interval_s: n }); }} aria-label="Pull interval" />
          </Row>
          <Row label="Local folder" hint={status?.data_dir ?? ""}><Btn small icon="folder" onClick={() => status?.data_dir && void api.revealInExplorer("")}>Open folder</Btn></Row>
        </div>
      </Card>
      <Card title="Bin · deleted files are kept for 30 days">
        {trash.length === 0 && <div className="small muted">The bin is empty.</div>}
        {trash.slice(0, 15).map((t) => (
          <div key={t.trash_path} className="listrow">
            <Icon name="trash" />
            <div className="grow small trunc">{t.original_path}</div>
            <span className="tiny muted">{relative(t.deleted_at)}</span>
            <Btn small onClick={async () => { try { await api.restoreTrash(t.trash_path); setTrash(await api.listTrash()); void useHub.getState().reload("study", "notes", "links", "journal", "tasks", "interview", "goals", "exams", "books"); toast("Restored", "ok"); } catch (e) { toast(errText(e), "bad"); } }}>Restore</Btn>
          </div>
        ))}
        <div className="tiny muted" style={{ marginTop: 6 }}>Need the full sync history of a file? It's on GitHub. <button className="linkbtn" onClick={() => tab.nav(moduleView("search"))}>Search instead</button></div>
      </Card>
    </>
  );
}

function GitHub() {
  const status = useHub((s) => s.status);
  const toast = useHub((s) => s.toast);
  const [f, setF] = useState({ pin: "", token: "" });
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState("");
  const test = async () => {
    setBusy(true);
    setCheck("");
    try {
      const r = await api.checkGithub(f.token.trim(), status?.repo ?? "");
      setCheck(r.can_push ? `Connected to ${r.full_name} · ${r.private ? "private" : "public"} · can push` : `Connected to ${r.full_name}, but this token can't write to it`);
    } catch (e) {
      setCheck(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    try {
      await api.replaceToken(f.pin, f.token.trim());
      setF({ pin: "", token: "" });
      toast("Token replaced. Sync will use it from now on.", "ok");
    } catch (e) {
      toast(errText(e), "bad");
    }
  };
  return (
    <Card title="GitHub data repo">
      <div className="row" style={{ marginBottom: 14 }}><Icon name="github" /><b>{status?.repo ?? "not connected"}</b><Chip tone="ok">private</Chip></div>
      <div className="g g2" style={{ maxWidth: 680, gap: 12 }}>
        <Field label="New token" hint="Fine-grained, Contents: read and write on this repo only"><input className="field" type="password" value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })} /></Field>
        <Field label="Your PIN (to confirm)"><input className="field" type="password" inputMode="numeric" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value })} /></Field>
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <Btn icon="github" onClick={test} disabled={!f.token || busy}>Test connection</Btn>
        <Btn primary onClick={save} disabled={!f.token || !f.pin}>Replace token</Btn>
        {busy && <Spinner />}
        {check && <span className="small">{check}</span>}
      </div>
      <div className="tiny muted" style={{ marginTop: 12 }}>The token is stored encrypted on this PC only and is never written to the repo or logs.</div>
    </Card>
  );
}

function Storage() {
  const toast = useHub((s) => s.toast);
  const [f, setF] = useState<LargeFolder | null>(null);
  const load = () => api.storageGet().then(setF).catch((e) => toast(errText(e), "bad"));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = async () => {
    if (!inTauri()) return toast("Folders are picked in the desktop app", "info");
    const { open } = await import("@tauri-apps/plugin-dialog");
    const r = await open({ directory: true, multiple: false });
    if (typeof r !== "string") return;
    try { setF(await api.storageSet(r)); toast("Big files will go to this folder", "ok"); } catch (e) { toast(errText(e), "bad"); }
  };
  const auto = async () => { try { setF(await api.storageSet(null)); } catch (e) { toast(errText(e), "bad"); } };
  const ok = !!f?.path;
  return (
    <>
      <Card title="Files over 50 MB">
        <div className="small muted" style={{ margin: "-6px 0 14px" }}>GitHub can't hold files bigger than 50 MB. The Hub keeps them in your Google Drive instead, in a folder called <b>SAP Learning Hub</b>, and leaves a small card in their place. They still show in Study and Books, open with one click and are found by search.</div>
        {!f ? <Spinner /> : ok ? (
          <div className="row infobox" style={{ cursor: "default" }}>
            <span className="ti big" style={{ background: "color-mix(in srgb,var(--ok) 15%,transparent)", color: "var(--ok)" }}><Icon name="check" /></span>
            <div className="grow">
              <b>{f.detected ? "Google Drive found" : "Using your chosen folder"}</b>
              <div className="small muted" style={{ wordBreak: "break-all" }}>{f.path}{f.path!.endsWith("\\") || f.path!.endsWith("/") ? "" : "\\"}SAP Learning Hub</div>
            </div>
            <Chip tone="acc">Automatic</Chip>
          </div>
        ) : (
          <div className="callout col" style={{ gap: 8, alignItems: "stretch" }}>
            <div className="row" style={{ gap: 8 }}><Icon name="warn" /><b>Google Drive for desktop isn't installed on this PC</b></div>
            <div className="small">Install it once and sign in. The Hub finds it by itself, so there's nothing else to set up.</div>
            <div className="row"><Btn primary icon="ext" onClick={() => void api.openUrl(GOOGLE_DRIVE_URL)}>Get Google Drive for desktop</Btn><Btn onClick={() => void load()}>Check again</Btn></div>
          </div>
        )}
        <div className="row" style={{ marginTop: 14, gap: 8 }}>
          <Btn icon="folder" onClick={() => void choose()}>Use a different folder…</Btn>
          {f && !f.detected && f.google_drive && <Btn onClick={() => void auto()}>Back to Google Drive</Btn>}
        </div>
      </Card>
    </>
  );
}

function About() {
  const toast = useHub((s) => s.toast);
  const [ver, setVer] = useState("");
  const [state, setState] = useState<"idle" | "checking" | "none" | "available" | "installing" | "error">("idle");
  const [info, setInfo] = useState<{ version?: string; notes?: string } | null>(null);
  const [pct, setPct] = useState(0);
  const [upd, setUpd] = useState<unknown>(null);
  const [indexing, setIndexing] = useState(false);
  useEffect(() => {
    if (!inTauri()) return setVer("preview");
    import("@tauri-apps/api/app").then((m) => m.getVersion()).then(setVer).catch(() => setVer("?"));
  }, []);
  const check = async () => {
    if (!inTauri()) return toast("Updates are checked in the desktop app", "info");
    setState("checking");
    try {
      const { checkForUpdate } = await import("../../lib/updates");
      const r = await checkForUpdate();
      setInfo(r);
      setUpd(r.update ?? null);
      setState(r.available ? "available" : "none");
    } catch (e) {
      setState("error");
      setInfo({ notes: errText(e) });
    }
  };
  const install = async () => {
    setState("installing");
    try {
      const { installUpdate } = await import("../../lib/updates");
      await installUpdate(upd as Parameters<typeof installUpdate>[0], setPct);
    } catch (e) {
      setState("error");
      setInfo({ notes: errText(e) });
    }
  };
  return (
    <>
      <Card title="SAP Learning Hub">
        <div className="row" style={{ gap: 14 }}>
          <div className="logo"><div className="mark" style={{ width: 48, height: 48, fontSize: 18 }}>MM</div></div>
          <div className="grow"><div style={{ fontWeight: 700, fontSize: 17 }}>Version {ver}</div><div className="small muted">Updates are signed and installed from GitHub Releases.</div></div>
          {state === "available" ? (
            <Btn primary icon="download" onClick={install}>Update now to {info?.version}</Btn>
          ) : (
            <Btn primary icon="refresh" onClick={check} disabled={state === "checking" || state === "installing"}>{state === "checking" ? "Checking…" : "Check for updates"}</Btn>
          )}
        </div>
        {state === "none" && <div className="callout" style={{ marginTop: 12, background: "color-mix(in srgb,var(--ok) 12%,transparent)" }}><Icon name="check" /><span className="small">You're on the latest version.</span></div>}
        {state === "available" && info?.notes && <div className="fm" style={{ marginTop: 12, whiteSpace: "pre-wrap" }}>{info.notes}</div>}
        {state === "installing" && <div style={{ marginTop: 12 }}><div className="small">Downloading and verifying… {pct}%</div><div className="bar" style={{ marginTop: 6 }}><i style={{ width: `${pct}%`, animation: "none" }} /></div></div>}
        {state === "error" && <div className="callout" style={{ marginTop: 12 }}><Icon name="warn" /><span className="small">Couldn't check for updates: {info?.notes}</span></div>}
      </Card>
      <Card title="Search index">
        <div className="row">
          <span className="grow small muted">Search reads every Markdown file and the text inside your Word chapters. Rebuild if results look stale.</span>
          <Btn icon="refresh" disabled={indexing} onClick={async () => { setIndexing(true); try { const n = await api.searchRebuild(); toast(`Indexed ${n} files`, "ok"); } catch (e) { toast(errText(e), "bad"); } finally { setIndexing(false); } }}>{indexing ? "Rebuilding…" : "Rebuild index"}</Btn>
        </div>
      </Card>
      <Card title="Keyboard shortcuts">
        <div className="g g2 small" style={{ gap: 8 }}>
          {[["Ctrl+K", "Quick search"], ["Ctrl+N", "New chapter"], ["Ctrl+L", "Lock"], ["Ctrl+W", "Close tab"], ["Ctrl+Tab", "Next tab"], ["Ctrl+\\", "Split view"], ["Ctrl+S", "Sync now"], ["Ctrl+Click", "Open in split view"]].map(([k, l]) => (
            <div key={k} className="row"><kbd>{k}</kbd><span className="muted">{l}</span></div>
          ))}
        </div>
      </Card>
    </>
  );
}

export function Settings({ section }: { section?: string }) {
  const [cur, setCur] = useState<Section>((ITEMS.some((i) => i[0] === section) ? section : "appearance") as Section);
  const ensure = useHub((s) => s.ensure);
  const tab = useTab();
  useEffect(() => ensure("exams", "interview"), [ensure]);
  useEffect(() => {
    if (section && ITEMS.some((i) => i[0] === section)) setCur(section as Section);
  }, [section]);
  const label = ITEMS.find((i) => i[0] === cur)![1];
  return (
    <>
      <PageHead crumbs={["Settings", label]} title="Settings"><span className="small muted">Saved to _settings/ and synced to every machine</span></PageHead>
      <div className="g" style={{ gridTemplateColumns: "220px minmax(0,1fr)", alignItems: "start" }}>
        <div className="card setnav" style={{ padding: 8 }}>
          {ITEMS.map(([id, l, ic]) => (
            <a key={id} href="#" className={id === cur ? "on" : ""} onClick={(e) => { e.preventDefault(); setCur(id); }}><Icon name={ic} />{l}</a>
          ))}
        </div>
        <div className="col rise" style={{ gap: 18 }} key={cur}>
          {cur === "appearance" && <Appearance />}
          {cur === "profile" && <Profile />}
          {cur === "lock" && <LockSettings />}
          {cur === "sync" && <Sync />}
          {cur === "github" && <GitHub />}
          {cur === "interview" && <Card title="Interview prep"><div className="small muted" style={{ marginBottom: 12 }}>The quiz schedule lives with your questions (07-interview/_schedule.md). Reminders pop up while the app is open.</div><Btn primary icon="quiz" onClick={() => tab.nav(moduleView("interview"))}>Edit quiz schedule</Btn></Card>}
          {cur === "storage" && <Storage />}
          {cur === "about" && <About />}
        </div>
      </div>
    </>
  );
}
