import React from "react";
import ReactDOM from "react-dom/client";
import { Harness } from "./harness/Harness";

// The real shell (lock screen, launchpad, modules) comes after the design mockups
// are signed off. Until then this bare harness exercises the backend.
ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Harness />
  </React.StrictMode>,
);
