# CLAUDE.md: SAP Learning Hub app

Windows desktop app (Tauri 2 + React + TypeScript) for a personal SAP MM learning hub. The full spec is `docs/REQUIREMENTS.md`, with reference images in `docs/images/`. Read it before starting any task, and re-read the section for the module you are working on.

## Non-negotiables
- No AI features of any kind (no LLM or embedding calls).
- All user data is Markdown + YAML frontmatter in the **data repo** (`sap-learning-hub`), cloned to a local folder. This repo (`sap-learning-hub-app`) holds app code only. Never write user data here.
- Local first: saves go to disk immediately; Git sync runs in the background (debounced commit + push, pull every 60 s).
- Never lose work: atomic writes, conflict copies, no force-push, no history rewrite.
- Preserve unknown frontmatter fields on every save.
- The study chapter flow (spec 9.1) is the top priority: creating a chapter creates `<Chapter Name>.docx` and opens it in Word.
- The lock screen always shows "Welcome, <display_name>" (default "Shiva Arul").

## Stack
Tauri 2 (Rust: git2, notify, keyring/stronghold, argon2) · React 18 · TypeScript (strict) · Vite · Tailwind with CSS-variable themes · Zustand · TipTap with Markdown round-trip · Excalidraw · MiniSearch · Recharts · FullCalendar · dnd-kit · docx · Vitest, RTL, Playwright · cargo test.

## Layout (target)
```
crates/hub-core/      Rust backend core: fs, frontmatter, study, records, git sync, watcher, secrets, settings, search
src-tauri/            Tauri shell: commands, events, updater
src/
  app/                shell: lock screen, launchpad (metro | sidenav), tabs, top bar, settings
  modules/<name>/     study, syllabus, exams, goals, sap-notes, links, journal, interview, books, tasks, dashboard
  lib/                frontmatter, wiki links, search index, spaced repetition, progress maths
  store/              Zustand store shared by all tabs
docs/                 REQUIREMENTS.md, images/
.github/workflows/    ci.yml (lint, typecheck, test), release.yml (tag vX.Y.Z -> tauri-action -> .exe on Releases)
```

## Commands
- Dev: `npm run tauri dev`
- Test: `npm test` and `cargo test -p hub-core`
- Lint / types: `npm run lint` and `npm run typecheck`
- Release: `npm run release -- X.Y.Z`, then `git push && git push --tags` (builds the .exe into the public `sap-learning-hub-releases` repo)

## Agreed changes to the spec
- Study chapters are Word files: Topic + Chapter title -> `03-study/<Topic>/<Chapter>/<Chapter>.docx`, opened in MS Word. No chapter metadata, no in-app editor for chapters.
- Search is a full knowledge-base search in Rust (`crates/hub-core/src/search.rs`) with facets and drill-down, covering .docx text. Not MiniSearch.
- Backend logic lives in `crates/hub-core` (pure Rust, unit-tested); `src-tauri` only wires commands and events.

## Working rules
- Build in milestone order (spec section 16). Start with M1.
- Each feature must meet its acceptance criteria in the spec. Add unit tests for sync, frontmatter round-trip, spaced repetition and progress maths.
- Test sync against a throwaway private test repo, never the real data repo.
- Keep commits small and use the conventional prefixes `feat:`, `fix:`, `chore:` and `docs:`.
- Reference images are style guides only. Don't copy their logos, brand names or photos.
