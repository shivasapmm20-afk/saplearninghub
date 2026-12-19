// Colourful building blocks shared by the Exam, Tasks and Journal screens:
// glossy gradient KPI tiles (Metro palette) and stable per-name colours.
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { rise } from "./ui";

/** Gradient pairs from the Windows 8 palette used on the launchpad. */
export const GRADS: [string, string][] = [
  ["#00aba9", "#1ba1e2"],
  ["#7b2fd0", "#e3008c"],
  ["#f09609", "#d24726"],
  ["#339933", "#8cbf26"],
  ["#2d89ef", "#603cba"],
  ["#e3008c", "#ff6f61"],
  ["#1e7145", "#00aba9"],
  ["#d24726", "#9f00a7"],
];
export const SOLID = ["#00aba9", "#7b2fd0", "#f09609", "#339933", "#2d89ef", "#e3008c", "#d24726", "#1ba1e2", "#9f00a7", "#8cbf26"];

/** The same name always gets the same colour. */
export function colourFor(name: string): string {
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SOLID[h % SOLID.length];
}
export const grad = (i: number) => `linear-gradient(135deg,${GRADS[i % GRADS.length][0]},${GRADS[i % GRADS.length][1]})`;

export interface GTile { label: string; value: ReactNode; sub?: ReactNode; icon: IconName; g: number }

export function GradTiles({ tiles }: { tiles: GTile[] }) {
  return (
    <div className="gtiles" style={{ gridTemplateColumns: `repeat(${tiles.length},minmax(0,1fr))` }}>
      {tiles.map((t, i) => (
        <div key={t.label} className="gtile rise" style={{ background: grad(t.g), ...rise(i) }}>
          <div className="gt-l"><Icon name={t.icon} />{t.label}</div>
          <div className="gt-v">{t.value}</div>
          {t.sub && <div className="gt-s">{t.sub}</div>}
          <Icon name={t.icon} className="gt-bg" />
        </div>
      ))}
    </div>
  );
}
