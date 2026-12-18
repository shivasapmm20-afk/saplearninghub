// Lock screen (spec 6.1): wallpaper carousel, big clock, "Welcome, <name>", PIN.
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import type { LockScreen as LockInfo } from "../lib/types";
import { hhmm, longDate } from "../lib/dates";
import { useHub } from "../store/hub";
import { Icon } from "./icons";
import { Avatar, errText, useNow } from "./ui";

/** Built-in wallpapers used until the user adds their own (max 5). */
export const DEFAULT_WALLS = [
  "radial-gradient(900px 500px at 20% 20%,#3aa0c8,transparent),radial-gradient(800px 600px at 80% 80%,#0b3d5c,transparent),linear-gradient(160deg,#1c6e8c,#0a2740)",
  "radial-gradient(700px 500px at 70% 30%,#f6b26b,transparent),linear-gradient(170deg,#e07a5f,#3d405b)",
  "radial-gradient(900px 600px at 30% 70%,#7fb77e,transparent),linear-gradient(160deg,#2d6a4f,#081c15)",
  "radial-gradient(800px 500px at 60% 20%,#b39ddb,transparent),linear-gradient(160deg,#5e35b1,#1a1035)",
  "radial-gradient(900px 600px at 50% 90%,#ffcc80,transparent),linear-gradient(180deg,#263238,#455a64)",
];

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "SA";
}

export function LockScreen() {
  const setStatus = useHub((s) => s.setStatus);
  const sync = useHub((s) => s.sync);
  const [info, setInfo] = useState<LockInfo | null>(null);
  const [walls, setWalls] = useState<string[]>([]);
  const [wall, setWall] = useState(0);
  const [pin, setPin] = useState("");
  const [stage, setStage] = useState<"lock" | "pin">("lock");
  const root = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState("");
  const [shake, setShake] = useState(false);
  const [caps, setCaps] = useState(false);
  const [cool, setCool] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [forgot, setForgot] = useState(false);
  const now = useNow(1000);

  useEffect(() => {
    api.lockScreen().then(async (l) => {
      setInfo(l);
      const urls = await Promise.all(Array.from({ length: Math.min(5, l.wallpaper_count) }, (_, i) => api.lockScreenWallpaper(i).catch(() => null)));
      const own = urls.filter((u): u is string => !!u).map((u) => `url("${u}") center/cover no-repeat`);
      setWalls(own.length ? own : DEFAULT_WALLS);
    }).catch(() => setWalls(DEFAULT_WALLS));
    void useHub.getState().loadPhoto();
    api.appStatus().then((s) => s.lock.cooldown_s > 0 && setCool(s.lock.cooldown_s)).catch(() => undefined);
  }, []);

  // carousel keeps rotating while the PIN is typed
  useEffect(() => {
    if (walls.length < 2) return;
    const t = setInterval(() => setWall((w) => (w + 1) % walls.length), Math.max(3, info?.wallpaper_interval_s ?? 8) * 1000);
    return () => clearInterval(t);
  }, [walls.length, info?.wallpaper_interval_s]);

  useEffect(() => {
    if (cool <= 0) return;
    const t = setInterval(() => setCool((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cool]);

  useEffect(() => root.current?.focus(), [forgot, stage]);
  // like a phone: the keypad goes away again after 30 s of no typing
  useEffect(() => {
    if (stage !== "pin" || forgot) return;
    const t = setTimeout(() => { setPin(""); setErr(""); setStage("lock"); }, 30000);
    return () => clearTimeout(t);
  }, [stage, pin, forgot]);

  const fail = (msg: string) => {
    setErr(msg);
    setShake(true);
    setPin("");
    setTimeout(() => setShake(false), 450);
  };

  const submit = async () => {
    if (!pin || cool > 0) return;
    try {
      const s = await api.unlock(pin);
      setLeaving(true);
      setTimeout(() => setStatus(s), 480);
    } catch (e) {
      const he = e as { kind?: string; seconds?: number | null };
      if (he.kind === "locked_out" && he.seconds) {
        setCool(he.seconds);
        fail(`Too many tries. Wait ${he.seconds} s.`);
      } else if (he.kind === "incorrect_pin") fail("Incorrect PIN");
      else fail(errText(e));
    }
  };

  const name = info?.display_name || "Shiva Arul";
  const h24 = info?.clock_24h ?? true;
  const syncText = sync?.status.state === "failed" ? "Sync paused" : "Sync keeps running · content hidden";

  const KEYS: [string, string][] = [["1", ""], ["2", "ABC"], ["3", "DEF"], ["4", "GHI"], ["5", "JKL"], ["6", "MNO"], ["7", "PQRS"], ["8", "TUV"], ["9", "WXYZ"]];
  const press = (d: string) => {
    if (cool > 0) return;
    setErr("");
    setPin((p) => (p.length < 12 ? p + d : p));
  };
  const dots = Math.max(4, pin.length);

  return (
    <div
      className={`lock ios ${stage === "pin" ? "pinstage" : ""} ${leaving ? "unlocking" : ""}`}
      tabIndex={-1}
      ref={root}
      onClick={() => stage === "lock" && setStage("pin")}
      onWheel={(e) => stage === "lock" && e.deltaY > 0 && setStage("pin")}
      onKeyDown={(e) => {
        setCaps(e.getModifierState?.("CapsLock") ?? false);
        if (forgot) return;
        if (stage === "lock") {
          setStage("pin");
          if (/^\d$/.test(e.key)) press(e.key);
          return;
        }
        if (/^\d$/.test(e.key)) press(e.key);
        else if (e.key === "Backspace") setPin((p) => p.slice(0, -1));
        else if (e.key === "Enter") void submit();
        else if (e.key === "Escape") { setPin(""); setErr(""); setStage("lock"); }
      }}
    >
      {walls.map((w, i) => (
        <div key={i} className={`wp ${i === wall ? "on" : ""}`} style={{ background: w }} />
      ))}
      <div className="veil" />

      <section className="ios-lock" aria-hidden={stage !== "lock"}>
        <div className="ios-padlock"><Icon name="lock" /></div>
        <div className="ios-date">{longDate(now)}</div>
        <div className="ios-clock">{hhmm(now, h24).replace(/\s?[AP]M$/i, "")}</div>
        <div className="ios-who">
          <Avatar name={name} className="avatar sm" />
          <div className="hello">Welcome, {name}</div>
        </div>
        <div className="ios-swipe">Click, scroll or press any key to unlock</div>
        <div className="ios-homebar" />
      </section>

      <section className="ios-pin" aria-hidden={stage !== "pin"} onClick={(e) => e.stopPropagation()}>
        <Avatar name={name} className="avatar" />
        <div className="hello">Welcome, {name}</div>
        {forgot ? (
          <ResetPin onCancel={() => setForgot(false)} onDone={(s) => setStatus(s)} />
        ) : (
          <>
            <div className="ios-title">{cool > 0 ? `Try again in ${cool} s` : err || (caps ? "Caps Lock is on" : "Enter PIN")}</div>
            <div className={`ios-dots ${shake ? "shake" : ""}`} aria-label={`${pin.length} digits entered`}>
              {Array.from({ length: dots }, (_, i) => <i key={i} className={i < pin.length ? "on" : ""} />)}
            </div>
            <div className="ios-pad" role="group" aria-label="PIN keypad">
              {KEYS.map(([d, l]) => (
                <button key={d} type="button" disabled={cool > 0} onClick={() => press(d)} aria-label={d}>
                  <span className="n">{d}</span><span className="l">{l}</span>
                </button>
              ))}
              <button type="button" className="txt" onClick={() => setForgot(true)}>Forgot?</button>
              <button type="button" disabled={cool > 0} onClick={() => press("0")} aria-label="0"><span className="n">0</span></button>
              {pin.length >= 4 ? (
                <button type="button" className="go" aria-label="Unlock" onClick={() => void submit()}><Icon name="arrow" /></button>
              ) : (
                <button type="button" className="txt" onClick={() => (pin ? setPin((p) => p.slice(0, -1)) : setStage("lock"))}>{pin ? "Delete" : "Cancel"}</button>
              )}
            </div>
            <div className="ios-foot">{pin.length >= 4 ? <button type="button" className="txt" onClick={() => setPin((p) => p.slice(0, -1))}>Delete</button> : <span>Type with the keyboard or tap the numbers</span>}</div>
          </>
        )}
      </section>

      {walls.length > 1 && stage === "lock" && (
        <div className="dots">
          {walls.map((_, i) => (
            <button key={i} aria-label={`Wallpaper ${i + 1}`} className={i === wall ? "on" : ""} onClick={(e) => { e.stopPropagation(); setWall(i); }} />
          ))}
        </div>
      )}
      <div className="corner">
        <Icon name="lock" /> {syncText}
      </div>
    </div>
  );
}

function ResetPin({ onCancel, onDone }: { onCancel: () => void; onDone: (s: import("../lib/types").AppStatus) => void }) {
  const [token, setToken] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (pin.length < 4) return setErr("PIN needs at least 4 digits");
    if (pin !== pin2) return setErr("The two PINs don't match");
    setBusy(true);
    try {
      onDone(await api.resetPin(token.trim(), pin));
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="resetpin"
      onSubmit={(e) => {
        e.preventDefault();
        void go();
      }}
    >
      <div className="small" style={{ opacity: 0.9 }}>Re-enter your GitHub token to prove it's you, then choose a new PIN.</div>
      <input className="glassin" type="password" placeholder="GitHub token" aria-label="GitHub token" value={token} onChange={(e) => setToken(e.target.value)} autoFocus />
      <input className="glassin" type="password" inputMode="numeric" placeholder="New PIN" aria-label="New PIN" value={pin} onChange={(e) => setPin(e.target.value)} />
      <input className="glassin" type="password" inputMode="numeric" placeholder="New PIN again" aria-label="Repeat new PIN" value={pin2} onChange={(e) => setPin2(e.target.value)} />
      <div className="hint">{err}</div>
      <div className="row" style={{ justifyContent: "center" }}>
        <button type="button" className="glassbtn" onClick={onCancel}>Back</button>
        <button type="submit" className="glassbtn strong" disabled={busy || !token}>Reset PIN</button>
      </div>
    </form>
  );
}
