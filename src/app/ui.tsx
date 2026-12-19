// Small shared UI pieces in the prototype's visual language.
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { collectionsFor, useHub, type MenuItem, type OpenMode, type View } from "../store/hub";
import { api, isHubError } from "../lib/api";

// ------------------------------------------------------------------ tab context

export interface TabApi {
  tabId: string;
  /** Navigate inside this tab (keeps a back history). */
  nav(view: View): void;
  open(view: View, mode?: OpenMode): void;
  back(): void;
  canBack: boolean;
  visible: boolean;
}

export const TabCtx = createContext<TabApi | null>(null);

export function useTab(): TabApi {
  const t = useContext(TabCtx);
  if (!t) throw new Error("useTab outside a tab");
  return t;
}

/** Click = navigate in this tab · Ctrl/⌘ = split · middle / Shift = new background tab. */
export function useOpener() {
  const tab = useTab();
  return {
    click: (view: View) => (e: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; button?: number }) => {
      if (e.ctrlKey || e.metaKey) tab.open(view, "split");
      else if (e.shiftKey || e.button === 1) tab.open(view, "background");
      else tab.nav(view);
    },
    aux: (view: View) => (e: React.MouseEvent) => {
      if (e.button === 1) {
        e.preventDefault();
        tab.open(view, "background");
      }
    },
    menu: (view: View, title: string) => (e: React.MouseEvent) => {
      e.preventDefault();
      const items: MenuItem[] = openItems(view, tab.nav);
      if (view.kind === "record") items.push({ divider: true }, { label: "Edit", icon: "edit", run: () => tab.nav(view) }, { label: "Move to bin", icon: "trash", danger: true, run: () => void binRecord(view.path, title) });
      useHub.getState().showMenu(e.clientX, e.clientY, items, title);
    },
  };
}

/** Move a record file to the bin, with Undo on the toast. */
export async function binRecord(path: string, title: string) {
  const { reload, toast } = useHub.getState();
  try {
    const trash = await api.deletePath(path);
    await reload(...collectionsFor([path]));
    toast(`Moved “${title}” to the bin`, "ok", { label: "Undo", run: () => void api.restoreTrash(trash).then(() => reload(...collectionsFor([path]))) });
  } catch (e) {
    toast(errText(e), "bad");
  }
}

export function openItems(view: View, nav: (v: View) => void) {
  const { open } = useHub.getState();
  return [
    { label: "Open", icon: "arrow" as IconName, kbd: "Click", run: () => nav(view) },
    { label: "Open in new tab", icon: "plus" as IconName, kbd: "Middle", run: () => open(view, "background") },
    { label: "Open in split view", icon: "split" as IconName, kbd: "Ctrl+Click", run: () => open(view, "split") },
  ];
}

// ------------------------------------------------------------------ primitives

export function errText(e: unknown): string {
  return isHubError(e) ? e.message : e instanceof Error ? e.message : String(e);
}

export function Btn({
  children, icon, primary, ghost, small, onClick, disabled, title, type = "button", style, className = "",
}: {
  children?: ReactNode; icon?: IconName; primary?: boolean; ghost?: boolean; small?: boolean; onClick?: (e: React.MouseEvent) => void;
  disabled?: boolean; title?: string; type?: "button" | "submit"; style?: CSSProperties; className?: string;
}) {
  return (
    <button
      type={type}
      className={`btn ${primary ? "primary" : ""} ${ghost ? "ghost" : ""} ${small ? "small" : ""} ${className}`}
      onClick={onClick}
      disabled={disabled}
      title={title}
      style={style}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function IconBtn({ icon, label, onClick, style, badge }: { icon: IconName; label: string; onClick?: (e: React.MouseEvent) => void; style?: CSSProperties; badge?: boolean }) {
  return (
    <button className="iconbtn" aria-label={label} title={label} onClick={onClick} style={{ position: "relative", ...style }}>
      <Icon name={icon} />
      {badge && <span className="badge-dot" />}
    </button>
  );
}

export function Chip({ children, tone, icon, onClick, title, style }: { children: ReactNode; tone?: "ok" | "warn" | "bad" | "info" | "acc"; icon?: IconName; onClick?: () => void; title?: string; style?: CSSProperties }) {
  const cls = `chip ${tone ?? ""} ${onClick ? "clickable" : ""}`;
  if (onClick)
    return (
      <button type="button" className={cls} onClick={onClick} title={title} style={style}>
        {icon && <Icon name={icon} />}
        {children}
      </button>
    );
  return (
    <span className={cls} title={title} style={style}>
      {icon && <Icon name={icon} />}
      {children}
    </span>
  );
}

export function Bar({ value, color, style, i = 0 }: { value: number; color?: string; style?: CSSProperties; i?: number }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="bar" style={style} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${v}%`, background: color, ["--i" as string]: i }} />
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? "" : "off"}`} onClick={() => onChange(!on)} />;
}

export function Card({ title, children, style, className = "", actions }: { title?: ReactNode; children?: ReactNode; style?: CSSProperties; className?: string; actions?: ReactNode }) {
  return (
    <div className={`card ${className}`} style={style}>
      {(title || actions) && (
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
          {title ? <h3 style={{ margin: 0 }}>{title}</h3> : <span />}
          {actions}
        </div>
      )}
      {children}
    </div>
  );
}

export function PageHead({ crumbs, title, sub, children }: { crumbs?: ReactNode[]; title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  const tab = useContext(TabCtx);
  return (
    <div className="pagehead">
      <div style={{ minWidth: 0 }}>
        {crumbs && (
          <div className="crumb row" style={{ gap: 6 }}>
            {tab?.canBack && (
              <button className="backbtn" aria-label="Back" title="Back" onClick={tab.back}>
                <Icon name="back" />
              </button>
            )}
            {crumbs.map((c, i) => (
              <span key={i}>
                {i > 0 && " / "}
                {i < crumbs.length - 1 ? <b>{c}</b> : c}
              </span>
            ))}
          </div>
        )}
        <h1 className="h1">{title}</h1>
        {sub && <div className="muted">{sub}</div>}
      </div>
      {children && <div className="row wrap" style={{ justifyContent: "flex-end" }}>{children}</div>}
    </div>
  );
}

export function Stars({ value, onChange, size = 13 }: { value: number; onChange?: (v: number) => void; size?: number }) {
  if (!onChange)
    return (
      <span className="stars" style={{ fontSize: size }} aria-label={`Confidence ${value} of 5`}>
        {"★".repeat(value)}
        <i>{"★".repeat(5 - value)}</i>
      </span>
    );
  return (
    <span className="stars edit" style={{ fontSize: size }} role="radiogroup" aria-label="Confidence">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" aria-label={`${n} star${n > 1 ? "s" : ""}`} className={n <= value ? "on" : ""} onClick={() => onChange(n === value ? 0 : n)}>
          ★
        </button>
      ))}
    </span>
  );
}

export function Empty({ icon = "plus", title, text, action }: { icon?: IconName; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-ic">
        <Icon name={icon} />
      </div>
      <div style={{ fontWeight: 600, fontSize: 16 }}>{title}</div>
      {text && <div className="muted small" style={{ maxWidth: 420 }}>{text}</div>}
      {action}
    </div>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-label="Loading" />;
}

export function Loading() {
  return (
    <div className="loading">
      <Spinner size={22} />
    </div>
  );
}

// ------------------------------------------------------------------ modal + forms

export function Modal({ title, children, onClose, width = 480, footer }: { title: ReactNode; children: ReactNode; onClose: () => void; width?: number; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // focus the first field once when the dialog opens (not on every re-render,
  // which would pull the cursor back to the first field while typing)
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", k);
    const first = ref.current?.querySelector<HTMLElement>("input, textarea, select, button.primary");
    first?.focus();
    return () => window.removeEventListener("keydown", k);
  }, []);
  return (
    <div className="overlay modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ width }} ref={ref} role="dialog" aria-modal="true">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 14 }}>
          <h3 style={{ margin: 0, fontSize: 17 }}>{title}</h3>
          <IconBtn icon="x" label="Close" onClick={onClose} />
        </div>
        {children}
        {footer && <div className="row" style={{ justifyContent: "flex-end", marginTop: 18 }}>{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="fieldwrap">
      <span className="small muted">{label}</span>
      {children}
      {hint && <span className="tiny muted">{hint}</span>}
    </label>
  );
}

/** Text input that commits on blur / Enter (for frontmatter fields). */
export function InlineInput({ value, onCommit, placeholder, label, type = "text", style, className = "field" }: { value: string; onCommit: (v: string) => void; placeholder?: string; label: string; type?: string; style?: CSSProperties; className?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <input
      className={className}
      aria-label={label}
      type={type}
      value={v}
      placeholder={placeholder}
      style={style}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== value && onCommit(v)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") setV(value);
      }}
    />
  );
}

/** Staggered blur-in for children (prototype "rise" motion). */
export function rise(i: number): CSSProperties {
  return { ["--i" as string]: Math.min(i, 14) };
}

export function useNow(intervalMs = 1000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/** Round profile picture: the user's photo, or their initials. */
export function Avatar({ name, size, className = "av", style }: { name: string; size?: number; className?: string; style?: CSSProperties }) {
  const photo = useHub((s) => s.photo);
  const st: CSSProperties = { ...(size ? { width: size, height: size, fontSize: Math.round(size * 0.36) } : {}), ...style };
  if (photo) return <div className={`${className} hasphoto`} style={{ ...st, backgroundImage: `url("${photo}")`, backgroundSize: "cover", backgroundPosition: "center", backgroundRepeat: "no-repeat" }} role="img" aria-label={name} title={name} />;
  return <div className={className} style={st} title={name}>{name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("")}</div>;
}
