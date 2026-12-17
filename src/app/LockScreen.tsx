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
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [shake, setShake] = useState(false);
  const [caps, setCaps] = useState(false);
  const [cool, setCool] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [forgot, setForgot] = useState(false);
  const input = useRef<HTMLInputElement>(null);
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

  useEffect(() => input.current?.focus(), [forgot]);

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

  return (
    <div className={`lock ${leaving ? "unlocking" : ""}`} onKeyDown={(e) => setCaps(e.getModifierState?.("CapsLock") ?? false)}>
      {walls.map((w, i) => (
        <div key={i} className={`wp ${i === wall ? "on" : ""}`} style={{ background: w }} />
      ))}
      <div className="veil" />
      <div className="center">
        <div className="clock">{hhmm(now, h24).replace(/\s?[AP]M$/i, "")}</div>
        <div className="date">{longDate(now)}</div>
        <div className="hello">Welcome, {name}</div>
        <Avatar name={name} className="avatar" />
        {forgot ? (
          <ResetPin onCancel={() => setForgot(false)} onDone={(s) => setStatus(s)} />
        ) : (
          <>
            <form
              className={`pin ${shake ? "shake" : ""}`}
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <input
                ref={input}
                name="p"
                type={show ? "text" : "password"}
                inputMode="numeric"
                placeholder={cool > 0 ? `Try again in ${cool} s` : "Enter PIN"}
                aria-label="PIN"
                autoComplete="off"
                value={pin}
                disabled={cool > 0}
                onChange={(e) => {
                  setPin(e.target.value);
                  setErr("");
                }}
              />
              <button type="button" aria-label={show ? "Hide PIN" : "Show PIN"} onClick={() => setShow(!show)}>
                <Icon name="eye" />
              </button>
              <button type="submit" aria-label="Unlock">
                <Icon name="arrow" />
              </button>
            </form>
            <div className="hint">
              {err || (caps ? "Caps Lock is on" : "")}
              {!err && !caps && (
                <button className="linkbtn" onClick={() => setForgot(true)}>
                  Forgot PIN?
                </button>
              )}
            </div>
          </>
        )}
      </div>
      <div className="corner-l">
        <Icon name="image" /> Wallpaper {wall + 1} of {walls.length || 1}
        {walls.length > 1 ? ` · changes every ${info?.wallpaper_interval_s ?? 8} s` : ""}
      </div>
      {walls.length > 1 && (
        <div className="dots">
          {walls.map((_, i) => (
            <button key={i} aria-label={`Wallpaper ${i + 1}`} className={i === wall ? "on" : ""} onClick={() => setWall(i)} />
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
