# SAP Learning Hub (app)

Windows desktop app for a personal SAP MM learning hub. Tauri 2 (Rust) + React/TypeScript.
User data never lives here: it is Markdown/Word files in the separate private data repo
`sap-learning-hub`, cloned to a local folder and kept in two-way sync.
Full spec: [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md).

## Install (Windows)

1. Download `SAP-Learning-Hub_<version>_x64-setup.exe` from the latest release in
   **sap-learning-hub-releases**.
2. Run it. It installs for your user only (no admin prompt) and adds a Start menu entry.
3. First run: name, PIN, GitHub token (fine-grained, Contents read/write on `sap-learning-hub`),
   repo `owner/sap-learning-hub`, local folder (default `D:\SAP-Learning-Hub`).

Updates: the app checks on launch and in **Settings > About**. **Update now** downloads the new
installer, verifies its signature, installs it quietly and restarts. Your files are untouched.

## What is built so far

The backend is complete. The screens are a bare harness until the design mockups are signed off.

| Area | Where |
|---|---|
| Data folder, atomic writes, trash, frontmatter that round-trips byte for byte | `crates/hub-core/src/{vault,frontmatter}.rs` |
| First-run seed (folders, templates, settings, C_TS452 syllabus) | `seed.rs`, `templates/`, `seed/` |
| Study: Topic + Chapter title creates `03-study/<Topic>/<Chapter>/<Chapter>.docx` and opens it in Word | `study.rs`, `docx.rs` |
| SAP Notes (duplicate block), links (duplicate warning), journal, tasks, questions, goals, exams, books | `records.rs` |
| Git sync: commit 5 s after edits, pull every 60 s, offline queue with back-off, conflict copies, never force-push | `sync/` |
| Sync panel status + last 20 attempts, kept across restarts | `sync/status.rs` |
| Watcher for Word / Notepad / Explorer edits (skips `~$` lock and Word temp files) | `watcher.rs` |
| PIN (Argon2id) with 5-try cool-down; GitHub token encrypted with a PIN-derived key | `secrets.rs` |
| Settings in `_settings/*.md`, wallpapers (max 5) | `settings.rs` |
| Knowledge-base search across every module incl. Word text: facets, drill-down, highlights, all CPU cores | `search.rs` |
| 41 Tauri commands + events | `src-tauri/src/commands.rs` |
| Typed client for the screens | `src/lib/api.ts`, `src/lib/types.ts`, `src/lib/updates.ts` |

Deliberate changes from the written spec, agreed in the project thread:
- Study chapters are Word files (the master copy), not Markdown edited in-app. No chapter metadata.
- Search runs in Rust (not MiniSearch in the WebView), so it covers `.docx` text and uses all cores.
  The index is rebuilt in memory at unlock and updated on every change.

## Develop

```bash
npm ci
npm run tauri dev                     # app with hot reload
cargo test -p hub-core                # backend tests (uses all cores)
npm test && npm run lint && npm run typecheck
```

Linux needs `libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev` to compile the app crate.

## Release

```bash
npm run release -- 0.2.0              # bumps versions, commits, tags v0.2.0
git push && git push --tags
```

`.github/workflows/release.yml` then builds the NSIS installer on `windows-latest`, signs the update,
and publishes `SAP-Learning-Hub_0.2.0_x64-setup.exe` + `latest.json` to the public
`sap-learning-hub-releases` repo, with notes from the commits since the previous tag.
Older releases stay there for rollback.

One-time setup in this repo's **Settings > Secrets and variables > Actions**:

| Secret | Value |
|---|---|
| `RELEASES_TOKEN` | Token that can write to `sap-learning-hub-releases` (fine-grained Contents: Read and write, or classic `public_repo`) |
| `TAURI_SIGNING_PRIVATE_KEY` | Updater signing key. Its public half is in `src-tauri/tauri.conf.json`. Keep a backup: without it, installed apps can't accept updates. |

The releases repo must be public and have at least one commit (create it with a README).

Dry run (no release published): **Actions > release > Run workflow**. It builds and signs the
installer, checks `RELEASES_TOKEN` can publish, and attaches the `.exe` to the run as an artifact.
