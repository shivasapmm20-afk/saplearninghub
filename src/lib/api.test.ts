import { api, chipText, highlightParts, isHubError, setTransport } from "./api";
import type { SyncStatus } from "./types";

describe("api client", () => {
  it("sends camelCase args to the right command", async () => {
    const calls: [string, unknown][] = [];
    setTransport(async <R,>(cmd: string, args?: Record<string, unknown>) => {
      calls.push([cmd, args]);
      return undefined as R;
    });
    await api.studyCreateChapter("Procurement", "Account Determination");
    await api.studyListChapters("03-study/Procurement");
    await api.saveBody("04-sap-notes/1.md", "text", "abc");
    await api.search("OBYC", { kinds: ["note"] });
    await api.conflictResolve("a (conflict 2026-12-13 1853).md", { choice: "keep_mine" });
    expect(calls).toEqual([
      ["study_create_chapter", { topic: "Procurement", title: "Account Determination", open: true }],
      ["study_list_chapters", { topicDir: "03-study/Procurement" }],
      ["save_body", { path: "04-sap-notes/1.md", body: "text", hash: "abc" }],
      ["search", { query: "OBYC", filters: { exclude_kinds: ["journal"], kinds: ["note"] }, offset: 0, limit: 50 }],
      ["conflict_resolve", { copy: "a (conflict 2026-12-13 1853).md", resolution: { choice: "keep_mine" } }],
    ]);
  });

  it("recognises backend errors", async () => {
    setTransport(async () => {
      throw { kind: "locked_out", message: "Too many attempts. Try again in 30 s", seconds: 30 };
    });
    await expect(api.unlock("0000")).rejects.toSatisfy((e: unknown) => isHubError(e) && e.seconds === 30);
  });
});

describe("helpers", () => {
  it("splits highlights", () => {
    expect(highlightParts("…OBYC maps BSX", [[1, 5], [11, 14]])).toEqual([
      { text: "…", hit: false },
      { text: "OBYC", hit: true },
      { text: " maps ", hit: false },
      { text: "BSX", hit: true },
    ]);
  });

  it("chip text", () => {
    const base: SyncStatus = {
      state: "waiting", message: "", detail: null, error_kind: "no_internet", last_synced_at: null,
      last_attempt_at: null, pending_changes: 3, conflicts: [], pulled: 0, pushed: 0,
    };
    expect(chipText(base)).toBe("3 waiting");
    expect(chipText({ ...base, state: "conflict", conflicts: ["a"] })).toBe("1 conflict");
  });
});
