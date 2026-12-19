// Mac mode app icons. Each module gets its own drawn icon in the style of a
// modern desktop app icon: a continuous-corner squircle, a soft vertical
// gradient, a real object with light and shade, a fine edge and a drop shadow.
// Everything is our own artwork (no third-party logos).
import { useId, type ReactNode } from "react";
import type { ModuleId } from "./modules";

// Continuous-corner squircle on a 100 x 100 grid, inset for the drop shadow.
const SQ = "M50 5C83 5 95 17 95 50S83 95 50 95 5 83 5 50 17 5 50 5Z";

type G = (id: (n: string) => string) => { bg: [string, string]; defs?: ReactNode; art: ReactNode; edge?: string };

const lin = (id: string, stops: [string, number, number?][], x2 = 0, y2 = 1) => (
  <linearGradient id={id} x1="0" y1="0" x2={x2} y2={y2}>
    {stops.map(([c, o, p], i) => <stop key={i} offset={p ?? i / (stops.length - 1)} stopColor={c} stopOpacity={o} />)}
  </linearGradient>
);

function gearPath(cx: number, cy: number, ro: number, ri: number, n: number) {
  const w = Math.PI / n;
  const pt = (a: number, r: number) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  let d = "";
  for (let i = 0; i < n; i++) {
    const a = i * 2 * w;
    d += `${i ? "L" : "M"}${pt(a - 0.62 * w, ri)}L${pt(a - 0.38 * w, ro)}L${pt(a + 0.38 * w, ro)}L${pt(a + 0.62 * w, ri)}`;
    d += `A${ri} ${ri} 0 0 1 ${pt(a + 1.38 * w, ri)}`;
  }
  return d + "Z";
}

const ICONS: Partial<Record<ModuleId | "launchpad", G>> = {
  study: (id) => ({
    bg: ["#3fd3cc", "#0b7f8e"],
    defs: lin(id("pg"), [["#ffffff", 1], ["#e3eef0", 1]]),
    art: (
      <>
        <path d="M17 36Q33 30 49 36V78Q33 72 17 78Z M51 36Q67 30 83 36V78Q67 72 51 78Z" fill="#06505a" opacity=".35" transform="translate(0 3)" />
        <path d="M17 33Q33 27 49 33V75Q33 69 17 75Z" fill={`url(#${id("pg")})`} />
        <path d="M51 33Q67 27 83 33V75Q67 69 51 75Z" fill={`url(#${id("pg")})`} />
        <path d="M49 33V75M51 33V75" stroke="#b9cdd1" strokeWidth="1" />
        <g stroke="#a9bfc4" strokeWidth="1.6" strokeLinecap="round">
          <path d="M23 43Q32 40 43 43M23 51Q32 48 43 51M23 59Q32 56 43 59M57 43Q66 40 77 43M57 51Q66 48 70 49" />
        </g>
        <path d="M70 29V52L73.5 48 77 52V28Z" fill="#ff453a" />
      </>
    ),
  }),
  exams: (id) => ({
    bg: ["#a27bff", "#5523c7"],
    defs: <>{lin(id("pp"), [["#ffffff", 1], ["#ece9f5", 1]])}{lin(id("clip"), [["#f2f2f5", 1], ["#9a9aa6", 1]])}</>,
    art: (
      <>
        <rect x="25" y="21" width="50" height="64" rx="6" fill="#2b0f78" opacity=".35" transform="translate(0 3)" />
        <rect x="25" y="20" width="50" height="64" rx="6" fill={`url(#${id("pp")})`} />
        <rect x="39" y="14" width="22" height="11" rx="4" fill={`url(#${id("clip")})`} stroke="#7d7d89" strokeWidth=".6" />
        {[38, 52, 66].map((y, i) => (
          <g key={y}>
            <circle cx="36" cy={y} r="5" fill={i < 2 ? "#30c75e" : "none"} stroke={i < 2 ? "#23a64b" : "#b9b5c9"} strokeWidth="1.4" />
            {i < 2 && <path d={`M33.6 ${y}l1.8 1.9 3.2-3.6`} fill="none" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
            <rect x="45" y={y - 2} width={i === 1 ? 18 : 23} height="4" rx="2" fill="#cfcadb" />
          </g>
        ))}
      </>
    ),
  }),
  interview: (id) => ({
    bg: ["#ff7ab2", "#c7005f"],
    defs: lin(id("b"), [["#ffffff", 1], ["#f4e4ec", 1]]),
    art: (
      <>
        <path d="M44 22h26a15 15 0 0 1 0 30h-2l2 9-11-9H44a15 15 0 0 1 0-30Z" fill="#fff" opacity=".42" />
        <path d="M32 38h20a17 17 0 0 1 0 34H40l-14 10 3-11a17 17 0 0 1 3-33Z" fill="#7a0039" opacity=".28" transform="translate(0 3)" />
        <path d="M32 38h20a17 17 0 0 1 0 34H40l-14 10 3-11a17 17 0 0 1 3-33Z" fill={`url(#${id("b")})`} />
        <text x="42" y="64" textAnchor="middle" fontFamily="-apple-system,'Segoe UI',sans-serif" fontWeight="800" fontSize="25" fill="#e01a74">?</text>
      </>
    ),
  }),
  "sap-notes": (id) => ({
    bg: ["#ffffff", "#ececee"],
    defs: lin(id("y"), [["#ffe27a", 1], ["#f8b800", 1]]),
    edge: "rgba(0,0,0,.14)",
    art: (
      <>
        <clipPath id={id("c")}><path d={SQ} /></clipPath>
        <g clipPath={`url(#${id("c")})`}>
          <rect x="0" y="0" width="100" height="30" fill={`url(#${id("y")})`} />
          <rect x="0" y="30" width="100" height="2" fill="#000" opacity=".07" />
        </g>
        <g fill="#c7c7cc">{Array.from({ length: 12 }, (_, i) => <circle key={i} cx={17 + i * 6} cy="37" r=".9" />)}</g>
        <g stroke="#dedee3" strokeWidth="1.2">{[50, 61, 72, 83].map((y) => <path key={y} d={`M14 ${y}H86`} />)}</g>
        <g stroke="#8e8e93" strokeWidth="2.4" strokeLinecap="round"><path d="M18 46H58M18 57H48" /></g>
      </>
    ),
  }),
  dashboard: (id) => ({
    bg: ["#48484c", "#161618"],
    defs: (
      <>
        {lin(id("a"), [["#64d2ff", 1], ["#0a84ff", 1]])}
        {lin(id("b"), [["#7cf29b", 1], ["#28b84a", 1]])}
        {lin(id("c"), [["#ffe066", 1], ["#ff9f0a", 1]])}
        {lin(id("d"), [["#ff8ab0", 1], ["#ff2d55", 1]])}
      </>
    ),
    art: (
      <>
        <g stroke="#ffffff" strokeOpacity=".1" strokeWidth="1">{[32, 46, 60, 74].map((y) => <path key={y} d={`M18 ${y}H82`} />)}</g>
        {[[22, 52, "a"], [36, 38, "b"], [50, 58, "c"], [64, 28, "d"]].map(([x, y, c]) => (
          <rect key={c as string} x={x as number} y={y as number} width="11" height={78 - (y as number)} rx="3" fill={`url(#${id(c as string)})`} />
        ))}
        <path d="M22 46L38 34 52 50 72 22" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="72" cy="22" r="3.4" fill="#fff" />
      </>
    ),
  }),
  tasks: () => {
    const now = new Date();
    return {
      bg: ["#ffffff", "#ebebed"],
      edge: "rgba(0,0,0,.14)",
      art: (
        <>
          <text x="50" y="32" textAnchor="middle" fontFamily="-apple-system,'Segoe UI',sans-serif" fontWeight="600" fontSize="14" letterSpacing=".5" fill="#ff3b30">
            {now.toLocaleDateString("en-GB", { weekday: "short" }).toUpperCase()}
          </text>
          <text x="50" y="79" textAnchor="middle" fontFamily="-apple-system,'Segoe UI Light','Segoe UI',sans-serif" fontWeight="300" fontSize="50" fill="#1d1d1f">
            {now.getDate()}
          </text>
        </>
      ),
    };
  },
  journal: (id) => ({
    bg: ["#ffbf5e", "#ee6a12"],
    defs: <>{lin(id("p"), [["#fffdf8", 1], ["#f1e8da", 1]])}{lin(id("pen"), [["#ffd84d", 1], ["#f3a800", 1]], 1, 0)}</>,
    art: (
      <>
        <rect x="22" y="17" width="48" height="68" rx="5" fill="#7a3108" opacity=".3" transform="translate(0 3)" />
        <rect x="22" y="16" width="48" height="68" rx="5" fill={`url(#${id("p")})`} />
        <rect x="22" y="16" width="9" height="68" rx="4" fill="#9b4a17" />
        <g stroke="#e3d6c2" strokeWidth="1.3">{[32, 42, 52, 62, 72].map((y) => <path key={y} d={`M36 ${y}H64`} />)}</g>
        <path d="M58 16V34L61.5 30.5 65 34V16Z" fill="#ff453a" />
        <g transform="rotate(38 66 58)">
          <rect x="61" y="30" width="10" height="40" rx="1.5" fill={`url(#${id("pen")})`} />
          <rect x="61" y="24" width="10" height="7" rx="2.5" fill="#ff8fa3" />
          <rect x="61" y="30" width="10" height="3.5" fill="#b8b8c0" />
          <path d="M61 70h10l-5 11Z" fill="#f2d3a3" />
          <path d="M64.2 77.4h3.6L66 81Z" fill="#3a3a3c" />
        </g>
      </>
    ),
  }),
  links: (id) => ({
    bg: ["#6fd0ff", "#0a62d8"],
    defs: lin(id("m"), [["#ffffff", 1], ["#c9d6e6", 1]]),
    art: (
      <g transform="rotate(-42 50 50)" fill="none" strokeWidth="8.5">
        <g stroke="#03306b" strokeOpacity=".3" transform="translate(1.5 2.5)">
          <rect x="16" y="39" width="38" height="22" rx="11" />
          <rect x="46" y="39" width="38" height="22" rx="11" />
        </g>
        <rect x="16" y="39" width="38" height="22" rx="11" stroke={`url(#${id("m")})`} />
        <rect x="46" y="39" width="38" height="22" rx="11" stroke={`url(#${id("m")})`} />
      </g>
    ),
  }),
  books: (id) => ({
    bg: ["#ff9f45", "#e0501c"],
    defs: lin(id("w"), [["#a8683a", 1], ["#6f3f1d", 1]]),
    art: (
      <>
        {[[20, 30, 12, "#2f6fe4"], [33, 24, 10, "#fdfdfd"], [44, 34, 13, "#30b15c"]].map(([x, y, w, c]) => (
          <g key={x as number}>
            <rect x={x as number} y={y as number} width={w as number} height={76 - (y as number)} rx="2" fill={c as string} />
            <rect x={x as number} y={(y as number) + 6} width={w as number} height="3" fill="#000" opacity=".16" />
            <rect x={x as number} y={(y as number) + 36 - ((y as number) - 24) / 2} width={w as number} height="3" fill="#000" opacity=".16" />
          </g>
        ))}
        <g transform="rotate(16 66 76)">
          <rect x="60" y="28" width="12" height="48" rx="2" fill="#7d3cc7" />
          <rect x="60" y="34" width="12" height="3" fill="#000" opacity=".18" />
        </g>
        <rect x="14" y="76" width="72" height="7" rx="2" fill={`url(#${id("w")})`} />
      </>
    ),
  }),
  search: (id) => ({
    bg: ["#9a9aa0", "#3f3f44"],
    defs: (
      <>
        <radialGradient id={id("g")} cx=".38" cy=".34" r=".75">
          <stop offset="0" stopColor="#e6f6ff" />
          <stop offset=".55" stopColor="#8fd0ff" />
          <stop offset="1" stopColor="#2f86d6" />
        </radialGradient>
        {lin(id("r"), [["#ffffff", 1], ["#a8a8b0", 1]])}
      </>
    ),
    art: (
      <>
        <path d="M60 60L77 77" stroke="#000" strokeOpacity=".3" strokeWidth="13" strokeLinecap="round" transform="translate(0 2)" />
        <path d="M60 60L77 77" stroke="#1c1c1e" strokeWidth="12" strokeLinecap="round" />
        <path d="M61.5 59.5L75 73" stroke="#fff" strokeOpacity=".22" strokeWidth="3" strokeLinecap="round" />
        <circle cx="44" cy="44" r="21" fill={`url(#${id("g")})`} stroke={`url(#${id("r")})`} strokeWidth="6.5" />
        <ellipse cx="37" cy="35" rx="8" ry="4.5" fill="#fff" opacity=".6" transform="rotate(-30 37 35)" />
      </>
    ),
  }),
  settings: (id) => ({
    bg: ["#c7cad1", "#6d717b"],
    defs: (
      <>
        <radialGradient id={id("m")} cx=".4" cy=".3" r=".8">
          <stop offset="0" stopColor="#7d838d" />
          <stop offset="1" stopColor="#2b2f35" />
        </radialGradient>
        {lin(id("h"), [["#eef0f3", 1], ["#9aa0a8", 1]])}
      </>
    ),
    art: (
      <>
        <path d={gearPath(50, 52, 35, 28.5, 14)} fill="#000" opacity=".25" />
        <path d={gearPath(50, 50, 35, 28.5, 14)} fill={`url(#${id("m")})`} />
        <circle cx="50" cy="50" r="20" fill="none" stroke={`url(#${id("h")})`} strokeWidth="5" />
        <circle cx="50" cy="50" r="9" fill={`url(#${id("h")})`} />
        <circle cx="50" cy="50" r="4" fill="#3a3e45" />
      </>
    ),
  }),
  launchpad: () => ({
    bg: ["#d5d8de", "#868b95"],
    art: (
      <>
        {[0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => {
          const cols = ["#ff5f57", "#ffbd2e", "#28c840", "#0a84ff", "#bf5af2", "#ff9f0a", "#64d2ff", "#ff375f", "#30d158"];
          return <rect key={`${r}${c}`} x={24 + c * 18} y={24 + r * 18} width="14" height="14" rx="4" fill={cols[r * 3 + c]} />;
        }))}
      </>
    ),
  }),
};

export function MacIcon({ id }: { id: ModuleId | "launchpad" }) {
  const raw = useId().replace(/:/g, "");
  const k = (n: string) => `${raw}${n}`;
  const g = (ICONS[id] ?? ICONS.study)!(k);
  return (
    <svg className="mic" viewBox="0 0 100 100" aria-hidden>
      <defs>
        {lin(k("bg"), [[g.bg[0], 1], [g.bg[1], 1]])}
        {lin(k("sh"), [["#ffffff", 0.28], ["#ffffff", 0, 0.5]])}
        {lin(k("ed"), [["#ffffff", 0.5], ["#ffffff", 0, 0.35], ["#000000", 0.18, 1]])}
        {g.defs}
      </defs>
      <path d={SQ} fill={`url(#${k("bg")})`} />
      {g.art}
      <path d={SQ} fill={`url(#${k("sh")})`} style={{ mixBlendMode: "soft-light" }} />
      <path d={SQ} fill="none" stroke={g.edge ?? `url(#${k("ed")})`} strokeWidth=".8" />
    </svg>
  );
}
