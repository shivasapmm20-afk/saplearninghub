// First-run wizard (spec 4, M1): name, PIN, GitHub data repo, local folder.
import { useState } from "react";
import { api, inTauri } from "../lib/api";
import type { AppStatus, RepoCheck } from "../lib/types";
import { useHub } from "../store/hub";
import { Icon } from "./icons";
import { DEFAULT_WALLS } from "./LockScreen";
import { Btn, errText, Field, Spinner } from "./ui";

export function FirstRun({ status }: { status: AppStatus }) {
  const setStatus = useHub((s) => s.setStatus);
  const [step, setStep] = useState(0);
  const [f, setF] = useState({ display_name: "Shiva Arul", pin: "", pin2: "", token: "", repo: "", data_dir: status.default_data_dir, offline: false });
  const [check, setCheck] = useState<RepoCheck | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string | boolean) => {
    setF({ ...f, [k]: v });
    setErr("");
  };

  const testRepo = async () => {
    setBusy(true);
    setErr("");
    try {
      const c = await api.checkGithub(f.token.trim(), f.repo.trim());
      setCheck(c);
      if (!c.can_push) setErr("This token can read the repo but not write to it. Give it Contents: read and write.");
    } catch (e) {
      setCheck(null);
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const pick = async () => {
    if (!inTauri()) return;
    const { open } = await import("@tauri-apps/plugin-dialog");
    const d = await open({ directory: true, defaultPath: f.data_dir });
    if (typeof d === "string") set("data_dir", d);
  };

  const finish = async () => {
    setBusy(true);
    setErr("");
    try {
      const s = await api.setupFirstRun({ display_name: f.display_name.trim() || "Shiva Arul", pin: f.pin, token: f.token.trim(), repo: f.repo.trim(), data_dir: f.data_dir, offline: f.offline });
      setStatus(s);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const steps = ["You", "PIN", "GitHub", "Folder"];
  const next = () => {
    if (step === 1) {
      if (!/^\d{4,12}$/.test(f.pin)) return setErr("Use 4 to 12 digits");
      if (f.pin !== f.pin2) return setErr("The two PINs don't match");
    }
    if (step === 2 && !f.offline && (!f.token || !f.repo)) return setErr("Add the token and repo, or tick “Set up offline”");
    setErr("");
    setStep(step + 1);
  };

  return (
    <div className="lock firstrun">
      <div className="wp on" style={{ background: DEFAULT_WALLS[0] }} />
      <div className="veil" />
      <div className="center" style={{ paddingTop: "9vh" }}>
        <div className="hello" style={{ marginTop: 0 }}>Welcome to your SAP Learning Hub</div>
        <div className="date" style={{ fontSize: 16 }}>Four quick steps. Everything you write stays in your own private GitHub repo.</div>
        <div className="wizard">
          <div className="steps">
            {steps.map((s, i) => (
              <span key={s} className={i === step ? "on" : i < step ? "done" : ""}>
                {i < step ? <Icon name="check" /> : <b>{i + 1}</b>} {s}
              </span>
            ))}
          </div>
          {step === 0 && (
            <Field label="Your name, shown as “Welcome, …” on the lock screen">
              <input className="field" value={f.display_name} onChange={(e) => set("display_name", e.target.value)} autoFocus />
            </Field>
          )}
          {step === 1 && (
            <>
              <Field label="Choose a PIN (4 to 12 digits)">
                <input className="field" type="password" inputMode="numeric" value={f.pin} onChange={(e) => set("pin", e.target.value)} autoFocus />
              </Field>
              <Field label="PIN again">
                <input className="field" type="password" inputMode="numeric" value={f.pin2} onChange={(e) => set("pin2", e.target.value)} onKeyDown={(e) => e.key === "Enter" && next()} />
              </Field>
            </>
          )}
          {step === 2 && (
            <>
              <Field label="Data repo (owner/name)" hint="A private repo, for example your-name/sap-learning-hub. It can be empty.">
                <input className="field" placeholder="owner/sap-learning-hub" value={f.repo} onChange={(e) => set("repo", e.target.value)} autoFocus />
              </Field>
              <Field label="GitHub token" hint="A fine-grained token with Contents: read and write on that repo only. Stored encrypted on this PC.">
                <input className="field" type="password" value={f.token} onChange={(e) => set("token", e.target.value)} />
              </Field>
              <div className="row">
                <Btn icon="github" onClick={testRepo} disabled={busy || !f.token || !f.repo}>Test connection</Btn>
                {busy && <Spinner />}
                {check && check.can_push && <span className="chip ok"><Icon name="check" />{check.full_name} · {check.private ? "private" : "public"}</span>}
              </div>
              <label className="row small" style={{ marginTop: 6 }}>
                <input type="checkbox" checked={f.offline} onChange={(e) => set("offline", e.target.checked)} /> Set up offline and connect GitHub later
              </label>
            </>
          )}
          {step === 3 && (
            <Field label="Local folder for your files" hint="You can open these files any time from File Explorer. The app keeps them in sync with GitHub.">
              <div className="row">
                <input className="field grow" value={f.data_dir} onChange={(e) => set("data_dir", e.target.value)} />
                <Btn icon="folder" onClick={pick}>Choose…</Btn>
              </div>
            </Field>
          )}
          <div className="hint" style={{ color: "#ffd2d2" }}>{err}</div>
          <div className="row" style={{ justifyContent: "space-between", marginTop: 8 }}>
            <Btn ghost onClick={() => setStep(Math.max(0, step - 1))} disabled={step === 0 || busy}>Back</Btn>
            {step < 3 ? (
              <Btn primary onClick={next}>Continue</Btn>
            ) : (
              <Btn primary icon="check" onClick={finish} disabled={busy}>{busy ? "Setting up…" : "Finish"}</Btn>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
