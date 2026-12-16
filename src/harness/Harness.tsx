// Developer harness: one plain page to drive every backend feature by hand.
// Not the product UI. Deliberately unstyled.
import { useCallback, useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, chipText, highlightParts, isHubError, onFsChange, onSync } from "../lib/api";
import { checkForUpdate, installUpdate, type UpdateInfo } from "../lib/updates";
import type { AppStatus, ChapterSummary, SearchResult, SyncPanel, TopicSummary } from "../lib/types";

const box = { border: "1px solid #ccc", padding: 12, margin: "12px 0", borderRadius: 6 } as const;

function errText(e: unknown) {
  return isHubError(e) ? e.message : String(e);
}

export function Harness() {
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [msg, setMsg] = useState("");
  const refresh = useCallback(() => api.appStatus().then(setStatus).catch((e) => setMsg(errText(e))), []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  if (!status) return <p>Loading…</p>;
  return (
    <div style={{ fontFamily: "Segoe UI, sans-serif", padding: 16, maxWidth: 960 }}>
      <h2>SAP Learning Hub · backend harness</h2>
      {msg && <p style={{ color: "#b00" }}>{msg}</p>}
      {!status.setup_complete ? (
        <Setup status={status} onDone={setStatus} onError={setMsg} />
      ) : !status.unlocked ? (
        <Unlock onDone={setStatus} onError={setMsg} />
      ) : (
        <Unlocked onLock={() => api.lock().then(refresh)} onError={setMsg} />
      )}
    </div>
  );
}

function Setup({ status, onDone, onError }: { status: AppStatus; onDone: (s: AppStatus) => void; onError: (m: string) => void }) {
  const [f, setF] = useState({ display_name: "Shiva Arul", pin: "", token: "", repo: "", data_dir: status.default_data_dir, offline: false });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  return (
    <div style={box}>
      <h3>First run</h3>
      <p><input placeholder="Display name" value={f.display_name} onChange={set("display_name")} /></p>
      <p><input placeholder="PIN" type="password" value={f.pin} onChange={set("pin")} /></p>
      <p><input placeholder="GitHub token" type="password" value={f.token} onChange={set("token")} size={50} /></p>
      <p><input placeholder="owner/sap-learning-hub" value={f.repo} onChange={set("repo")} size={40} /></p>
      <p>
        <input value={f.data_dir} onChange={set("data_dir")} size={50} />{" "}
        <button onClick={async () => { const d = await open({ directory: true }); if (typeof d === "string") setF({ ...f, data_dir: d }); }}>Choose…</button>
      </p>
      <p><label><input type="checkbox" checked={f.offline} onChange={set("offline")} /> Skip GitHub check (offline)</label></p>
      <button onClick={() => api.setupFirstRun(f).then(onDone).catch((e) => onError(errText(e)))}>Set up</button>
    </div>
  );
}

function Unlock({ onDone, onError }: { onDone: (s: AppStatus) => void; onError: (m: string) => void }) {
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [wall, setWall] = useState<string | null>(null);
  useEffect(() => {
    api.lockScreen().then((l) => setName(l.display_name));
    api.lockScreenWallpaper(0).then(setWall);
  }, []);
  return (
    <div style={{ ...box, background: wall ? `url(${wall}) center/cover` : "linear-gradient(135deg,#0FA3A3,#1F4E79)", color: "#fff", minHeight: 200 }}>
      <h1>{new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</h1>
      <h3>Welcome, {name}</h3>
      <input type="password" placeholder="PIN" value={pin} onChange={(e) => setPin(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && api.unlock(pin).then(onDone).catch((er) => onError(errText(er)))} />
    </div>
  );
}

function Unlocked({ onLock, onError }: { onLock: () => void; onError: (m: string) => void }) {
  const [sync, setSync] = useState<SyncPanel | null>(null);
  const [topics, setTopics] = useState<TopicSummary[]>([]);
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [topic, setTopic] = useState("Procurement");
  const [title, setTitle] = useState("");
  const [q, setQ] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [log, setLog] = useState<string[]>([]);

  const loadStudy = useCallback(() => {
    api.studyListTopics().then(setTopics).catch((e) => onError(errText(e)));
  }, [onError]);
  useEffect(() => {
    loadStudy();
    api.syncStatus().then(setSync).catch(() => {});
    const un1 = onSync((e) => {
      api.syncStatus().then(setSync).catch(() => {});
      if (e.kind === "pulled") setLog((l) => [`pulled ${e.paths.length} file(s)`, ...l].slice(0, 20));
    });
    const un2 = onFsChange((b) => {
      setLog((l) => [`changed: ${b.changed.join(", ")}${b.external.length ? ` (external: ${b.external.length})` : ""}`, ...l].slice(0, 20));
      loadStudy();
    });
    return () => {
      un1.then((f) => f());
      un2.then((f) => f());
    };
  }, [loadStudy]);

  return (
    <>
      <div style={box}>
        <b>Sync:</b> {sync ? `${chipText(sync.status)} · ${sync.status.message}` : "…"}{" "}
        <button disabled={sync?.running} onClick={() => api.syncNow().catch((e) => onError(errText(e)))}>Sync now</button>{" "}
        <button onClick={onLock}>Lock</button>
        <details><summary>History</summary>
          <ul>{sync?.history.map((h, i) => <li key={i}>{h.at} · {h.result} · {h.trigger} · ↓{h.pulled} ↑{h.pushed} {h.error ?? ""}</li>)}</ul>
        </details>
      </div>
      <div style={box}>
        <h3>Study (Word chapters)</h3>
        <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Topic" />{" "}
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Chapter title" />{" "}
        <button onClick={() => api.studyCreateChapter(topic, title).then(() => { setTitle(""); loadStudy(); }).catch((e) => onError(errText(e)))}>
          Create chapter + open in Word
        </button>
        <ul>
          {topics.map((t) => (
            <li key={t.dir}>
              <a href="#" onClick={() => api.studyListChapters(t.dir).then(setChapters)}>{t.name}</a> ({t.chapter_count})
            </li>
          ))}
        </ul>
        <ul>{chapters.map((c) => <li key={c.path}><a href="#" onClick={() => api.openExternal(c.path)}>{c.title}</a></li>)}</ul>
      </div>
      <div style={box}>
        <h3>Search</h3>
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && api.search(q).then(setResult)} placeholder="OBYC, 1234567, MIRO…" />
        {result && (
          <>
            <p>{result.total} results in {result.took_ms} ms · {Object.entries(result.facets.kind).map(([k, n]) => `${k} ${n}`).join(" · ")}</p>
            <ul>
              {result.hits.map((h) => (
                <li key={h.path}>
                  <b>{h.title}</b> <small>[{h.kind}] {h.breadcrumb.join(" › ")}</small>
                  <div>{highlightParts(h.snippet, h.highlights).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</div>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <About onError={onError} />
      <div style={box}><h3>Events</h3><ul>{log.map((l, i) => <li key={i}>{l}</li>)}</ul></div>
    </>
  );
}

function About({ onError }: { onError: (m: string) => void }) {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const run = useCallback(() => checkForUpdate().then(setInfo).catch((e) => onError(`Update check failed: ${errText(e)}`)), [onError]);
  // Spec 4: check on launch too.
  useEffect(() => {
    run();
  }, [run]);
  return (
    <div style={box}>
      <h3>About</h3>
      <p>Version {info?.current ?? "…"}</p>
      {info?.available ? (
        <p>
          Update available v{info.version}{" "}
          <button disabled={pct !== null} onClick={() => info.update && installUpdate(info.update, setPct).catch((e) => onError(errText(e)))}>
            {pct === null ? "Update now" : `Downloading ${pct}%`}
          </button>
        </p>
      ) : (
        <p>{info ? "You have the latest version." : ""} <button onClick={run}>Check for updates</button></p>
      )}
    </div>
  );
}
