// Right-click menu and toasts (glass, spring-in).
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useHub } from "../store/hub";
import { Icon } from "./icons";

export function ContextMenu() {
  const menu = useHub((s) => s.menu);
  const hide = useHub((s) => s.hideMenu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos({ x: Math.min(menu.x, innerWidth - r.width - 8), y: Math.min(menu.y, innerHeight - r.height - 8) });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof MouseEvent && ref.current?.contains(e.target as Node)) return;
      hide();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && hide();
    window.addEventListener("mousedown", close);
    window.addEventListener("blur", hide);
    window.addEventListener("keydown", key);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("blur", hide);
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", hide);
    };
  }, [menu, hide]);

  if (!menu) return null;
  return (
    <div className="ctx" ref={ref} style={{ left: pos.x || menu.x, top: pos.y || menu.y }} role="menu" onContextMenu={(e) => e.preventDefault()}>
      {menu.title && <div className="ctxh">{menu.title}</div>}
      {menu.items.map((it, i) => {
        if (it.divider) return <hr key={i} />;
        if (it.render) return <div key={i}>{it.render()}</div>;
        if (it.heading) return <div key={i} className="ctxl">{it.label}</div>;
        return (
          <button
            key={i}
            role="menuitem"
            className={it.danger ? "danger" : ""}
            disabled={!it.run}
            onClick={() => {
              hide();
              it.run?.();
            }}
          >
            {it.icon && <Icon name={it.icon} />}
            {it.label}
            {it.kbd && <kbd>{it.kbd}</kbd>}
          </button>
        );
      })}
    </div>
  );
}

export function Toasts() {
  const toasts = useHub((s) => s.toasts);
  const drop = useHub((s) => s.dropToast);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast2 ${t.tone ?? ""}`}>
          {t.tone === "ok" && <Icon name="check" />}
          {t.tone === "bad" && <Icon name="warn" />}
          <span>{t.text}</span>
          {t.action && (
            <button
              onClick={() => {
                t.action!.run();
                drop(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
