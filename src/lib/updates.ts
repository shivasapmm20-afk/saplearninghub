// Settings > About: "Check for updates" / "Update now" (spec 4).
// Updates are signed; the app refuses any installer whose signature doesn't
// match the public key built into tauri.conf.json.
import { getVersion } from "@tauri-apps/api/app";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

export interface UpdateInfo {
  current: string;
  available: boolean;
  version?: string;
  notes?: string;
  date?: string;
  /** Keep it to call installUpdate later. */
  update?: Update;
}

export async function checkForUpdate(): Promise<UpdateInfo> {
  const current = await getVersion();
  const update = await check();
  if (!update) return { current, available: false };
  return { current, available: true, version: update.version, notes: update.body, date: update.date, update };
}

/** Download, verify signature, install (Windows passive installer) and restart. */
export async function installUpdate(update: Update, onProgress?: (pct: number) => void): Promise<void> {
  let total = 0;
  let got = 0;
  await update.downloadAndInstall((ev) => {
    if (ev.event === "Started") total = ev.data.contentLength ?? 0;
    if (ev.event === "Progress") {
      got += ev.data.chunkLength;
      if (total > 0) onProgress?.(Math.round((got / total) * 100));
    }
    if (ev.event === "Finished") onProgress?.(100);
  });
  await relaunch();
}
