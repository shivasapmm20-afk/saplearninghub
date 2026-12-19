import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/proto.css";
import "./styles/app.css";
import "./styles/mac.css";
import { inTauri, setTransport } from "./lib/api";

async function boot() {
  if (!inTauri()) {
    // Plain browser (design preview / e2e tests): use the in-memory backend.
    const m = await import("./lib/mock");
    setTransport(m.mockInvoke, m.mockListen);
    const q = new URLSearchParams(location.search);
    localStorage.removeItem("hub.tabs.v1");
    m.previewSetup({ unlocked: q.has("unlocked"), theme: q.get("theme") ?? undefined, layout: q.get("layout") ?? undefined, accent: q.get("accent") ? `#${q.get("accent")}` : undefined });
    const open = q.get("open");
    if (open) {
      const { useHub, moduleView } = await import("./store/hub");
      for (const m2 of open.split(",")) useHub.getState().open(moduleView(m2 as never), "tab");
      if (q.has("split")) useHub.getState().splitWith(useHub.getState().tabs[0].id);
    }
  }
  const { App } = await import("./app/App");
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
void boot();
