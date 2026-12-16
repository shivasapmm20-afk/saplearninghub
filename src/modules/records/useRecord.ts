// Load one record, edit its fields and body with autosave, follow external changes.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import type { Frontmatter } from "../../lib/types";
import { collectionsFor, useHub } from "../../store/hub";
import { errText } from "../../app/ui";

export type SaveState = "saved" | "saving" | "dirty" | "error";

export function useRecord(path: string) {
  const [doc, setDoc] = useState<{ fm: Frontmatter; body: string; hash: string } | null>(null);
  const [missing, setMissing] = useState(false);
  const [save, setSave] = useState<SaveState>("saved");
  const pendingBody = useRef<string | null>(null);
  const hash = useRef<string>("");
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const fsTick = useHub((s) => s.fsTick);
  const patchRecord = useHub((s) => s.patchRecord);
  const toast = useHub((s) => s.toast);

  const load = useCallback(async () => {
    try {
      const d = await api.readFile(path);
      hash.current = d.hash;
      setDoc({ fm: d.frontmatter, body: d.body, hash: d.hash });
      setMissing(false);
    } catch {
      setMissing(true);
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  // a pull or an outside edit: reload unless we're mid-typing (then conflict rules apply on save)
  useEffect(() => {
    if (fsTick && pendingBody.current === null) void load();
  }, [fsTick, load]);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const body = pendingBody.current;
    if (body === null) return;
    pendingBody.current = null;
    setSave("saving");
    try {
      const r = await api.saveBody(path, body, hash.current);
      hash.current = r.hash;
      setSave(pendingBody.current === null ? "saved" : "dirty");
      if (r.conflict_copy) toast(`This file changed elsewhere. Your text is safe in ${r.conflict_copy.split("/").pop()}`, "info");
      patchRecord(path, {}, body, r.hash);
    } catch (e) {
      pendingBody.current = pendingBody.current ?? body;
      setSave("error");
      toast(`Couldn't save: ${errText(e)}`, "bad");
    }
  }, [path, patchRecord, toast]);

  useEffect(() => () => void flush(), [flush]);

  const setBody = (body: string) => {
    pendingBody.current = body;
    setDoc((d) => (d ? { ...d, body } : d));
    setSave("dirty");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 700);
  };

  const setFields = async (fields: Frontmatter) => {
    await flush();
    const patch = { ...fields, updated: new Date().toISOString().slice(0, 19) };
    setDoc((d) => (d ? { ...d, fm: { ...d.fm, ...patch } } : d));
    setSave("saving");
    try {
      const r = await api.setFields(path, patch);
      hash.current = r.hash;
      setSave("saved");
      patchRecord(path, patch, undefined, r.hash);
      const cs = collectionsFor([path]);
      if (cs.includes("exams") || cs.includes("study")) void useHub.getState().reload(...cs);
    } catch (e) {
      setSave("error");
      toast(`Couldn't save: ${errText(e)}`, "bad");
    }
  };

  return { doc, missing, save, setBody, setFields, flush, reload: load };
}
