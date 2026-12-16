# SAP Learning Hub: Requirements Specification

Version 1.0 · 2026-12-13 · Owner: Shiva Arul (SAP MM consultant)

This document is the single source of truth for building the SAP Learning Hub. It is written to be handed to Claude Code (or any developer) to start development. Read sections 1 to 5 before writing code; build in the order of section 16.

Readable companion page: SAP Learning Hub blueprint (Claude Doc).

---

## Contents

1. Product summary
2. Non-negotiable principles
3. Tech stack decision
4. Repositories and release flow
5. Data repo: folder structure and file format
6. App shell: lock screen, launchpad, navigation, tabs
7. Settings: appearance, profile, sync, security
8. Local folder and two-way sync
9. Module specs (user stories and acceptance criteria)
10. Search
11. Dashboard and live tiles
12. File templates (frontmatter schemas)
13. UI specs and reference images
14. Non-functional requirements
15. Out of scope
16. Milestones and definition of done
17. Open questions

---

## 1. Product summary

A personal knowledge base and study cockpit for an SAP MM consultant preparing for certification (C_TS452, SAP Certified Associate, S/4HANA Sourcing and Procurement) and client work.

- Windows desktop app (installed from a `.exe`).
- All content is plain Markdown files with YAML frontmatter, stored in a **local folder** that stays in **two-way sync with a private GitHub repo**.
- The app is disposable: if it breaks or is replaced, the files on disk and on GitHub are complete and readable.
- No AI features of any kind.

Modules (12): Goals, Exam goals, Study material (Topic > Chapter > Docs), Exam syllabus tree, SAP Notes, Links, Daily journal, Interview prep (Q&A bank + simulator), Books, Tasks and calendar (Work / Study), Dashboard, Search.

---

## 2. Non-negotiable principles

| # | Principle | What it means for the code |
|---|---|---|
| P1 | Git is the source of truth | Every piece of user data is a file in the data repo. No hidden database. Caches (search index, thumbnails) are rebuildable and live outside the repo (app data dir). |
| P2 | Local first | Every save writes to the local folder immediately. Network is never in the save path. |
| P3 | Near real-time backup | Changes are committed and pushed within ~5 s after editing stops (debounced). |
| P4 | No AI layer | No LLM calls, embeddings or AI APIs. Search, dashboards and quizzes use plain rules. |
| P5 | Human-readable files | Markdown + YAML frontmatter, sensible file names, one record per file. Files must be editable in Notepad, Obsidian or on GitHub.com without breaking the app. |
| P6 | Never lose work | Conflicts produce copies, never overwrites. Deletions go to a recoverable state (Git history + in-app Trash view). |
| P7 | The study chapter flow is the most important feature | Creating a chapter must instantly open a document named after it, autosave and sync. Prioritise its quality above all other modules. |

---

## 3. Tech stack decision

| Layer | Choice | Why |
|---|---|---|
| Desktop shell | **Tauri 2** (Rust backend, WebView2 front end) | Small `.exe` (single-digit MB vs ~100 MB for Electron), native file system access, official updater and GitHub Actions build. Electron is an acceptable fallback if a blocker appears. |
| Front end | React 18 + TypeScript + Vite | Mainstream, well-supported. |
| Styling | Tailwind CSS with CSS variables for themes | Light / dark / accent themes via variables. |
| State | Zustand (global store shared by all tabs) | Simple; one store means all open tabs update live. |
| Markdown editor | TipTap (ProseMirror) with Markdown round-trip (e.g. `tiptap-markdown`) | WYSIWYG editing that saves as clean Markdown. Must round-trip frontmatter untouched. |
| Drawing / handwritten notes | Excalidraw (embedded component) | Pen / stylus support; saves `.excalidraw` JSON + exported `.png`/`.svg` embedded in the chapter. |
| Git | Rust `git2` crate (libgit2) in the Tauri backend; system `git` CLI as optional fallback | Commit, pull (fetch + merge), push, status, history, without requiring Git to be installed. |
| File watching | Rust `notify` crate | Detects edits made outside the app (Notepad, Obsidian, Explorer). |
| Frontmatter parsing | `gray-matter` (front end) / `serde_yaml` (backend) | Standard. |
| Search | MiniSearch (client-side full-text index) | Fast, offline, no AI. Index persisted in app data dir and rebuilt incrementally. |
| Charts | Recharts | Dashboard charts. |
| Calendar | FullCalendar (MIT standard plugins: daygrid, timegrid, interaction) | Month / week / day views with drag and drop. |
| Kanban | dnd-kit | Task boards and tile drag-reordering. |
| Export | `docx` npm package for Word; WebView print-to-PDF for PDF | Chapter export to `.docx` and `.pdf`. |
| Secrets | Windows Credential Manager via Tauri `keyring`/stronghold plugin; GitHub token encrypted with a key derived from the PIN (Argon2id) | PIN genuinely protects repo access. |
| GitHub auth | Fine-grained Personal Access Token (repo contents read/write on the data repo only) entered on first run. OAuth device flow is a later nice-to-have. | Simplest secure option for a single-user app. |
| Updater | `tauri-plugin-updater` reading the latest GitHub Release of the app repo | In-app "Update available". |
| Build / release | GitHub Actions + `tauri-apps/tauri-action` producing NSIS `.exe` installer | Automatic `.exe` on every version tag. |
| Tests | Vitest + React Testing Library (front end); `cargo test` (backend); Playwright for a few end-to-end flows | |

---

## 4. Repositories and release flow

Two private repos. The app must never write app code into the data repo, and app updates must never touch user data.

| Repo | Contents | Who writes |
|---|---|---|
| `sap-learning-hub-app` | App source, this spec in `docs/`, GitHub Actions workflows, installers on the **Releases** page | Developer / Claude Code |
| `sap-learning-hub` | User data only (section 5) | The app (via sync) and the user |

### Release flow (acceptance criteria)

- [ ] Pushing a tag `vX.Y.Z` to the app repo triggers a workflow on `windows-latest` that builds the app and publishes a GitHub Release named `SAP Learning Hub vX.Y.Z` with `SAP-Learning-Hub_X.Y.Z_x64-setup.exe` attached, plus the updater manifest (`latest.json`) and signature.
- [ ] Release notes are generated from commits since the previous tag.
- [ ] Older releases remain available for rollback.
- [ ] On launch (and from Settings > About), the app checks the latest release; if newer, Settings shows "Update available vX.Y.Z" with **Update now** (download, verify signature, install, restart).
- [ ] A CI workflow runs lint, type check and tests on every push and pull request.

### New machine setup (acceptance criteria)

1. Download the latest `.exe` from Releases and install.
2. First-run wizard: set name (default "Shiva Arul"), set PIN, paste GitHub token, choose data repo (default `sap-learning-hub`), choose local folder (default `D:\SAP-Learning-Hub`, fall back to `%USERPROFILE%\SAP-Learning-Hub`).
3. App clones the data repo into the folder (or initialises the folder structure if the repo is empty) and opens the launchpad.

---

## 5. Data repo: folder structure and file format

```
sap-learning-hub/
  00-dashboard/
    dashboard.md                 # optional pinned notes for the dashboard
  01-goals/
    lead-s4-procurement-rollout.md
  02-exams/
    c-ts452/
      exam.md                    # exam goal
      syllabus/
        01-source-to-pay.md      # one file per topic area
        02-special-procurement.md
        ...
  03-study/
    procurement/                 # TOPIC folder
      _topic.md
      account-determination/     # CHAPTER folder
        Account Determination.md # chapter document, named after the chapter
        obyc-transaction-keys.md # additional DOCs in the chapter
        attachments/
          gr-posting-flow.png
          sketch-2026-12-13.excalidraw
          sketch-2026-12-13.png
  04-sap-notes/
    1234567.md                   # file name = SAP Note number
  05-links/
    2026-12-13-help-sap-obyc.md  # one file per link
  06-journal/
    2026/
      2026-12-13.md
  07-interview/
    _schedule.md
    questions/
      mm-config/
        gr-account-determination.md
    sessions/
      2026-12-13-2000.md
  08-books/
    procurement/
      inventory-management/
        materials-management-s4hana.md   # book card; file itself in cloud drive or attachments
  09-tasks/
    work/
      2026-12-15-vendor-eval-config.md
    study/
      2026-12-14-write-obyc-chapter.md
  _settings/
    profile.md
    appearance.md
    launchpad.md
    sync.md
    layouts.md
    wallpapers/                  # max 5 images
  _templates/
    goal.md exam.md topic.md chapter.md doc.md syllabus.md sap-note.md
    link.md journal.md question.md quiz-schedule.md book.md task.md
  _trash/                        # soft-deleted files (30-day retention, then removed)
  .gitattributes                 # LFS rules if enabled later
  .gitignore
  README.md                      # explains the structure for humans
```

### File rules

- UTF-8, LF line endings in Markdown (`.gitattributes`: `*.md text eol=lf`).
- Every record file starts with YAML frontmatter containing at least `type`, `id` (ULID), `created`, `updated`, `tags` (may be empty).
- File names: kebab-case slugs, except chapter documents (`<Chapter Name>.md`, human title) and SAP Notes (`<note number>.md`). Illegal Windows characters `<>:"/\|?*` are stripped.
- Links between records use wiki links `[[file-name]]` (without `.md`) or relative Markdown links. The app resolves both.
- Unknown frontmatter fields must be preserved on save (round-trip safety).
- Files over 50 MB are refused with a message suggesting a cloud-drive link. Files 20 to 50 MB trigger a warning. (GitHub hard limit is 100 MB per file.)
- `.gitignore` excludes `.obsidian/workspace*`, `*.tmp`, `~$*` (Office lock files), `Thumbs.db`, `desktop.ini`.

---

## 6. App shell

### 6.1 Lock screen  (reference: `images/ref-3-lock-screen.png`)

![Lock screen reference](images/ref-3-lock-screen.png)

User stories
- As Shiva, I see a lock screen every time the app opens or wakes from auto-lock, so my material is private.
- As Shiva, I see my own wallpapers rotating while I type my PIN.

Spec
- Full-screen wallpaper. Large clock (HH:mm, 24 h by default, configurable) and date (e.g. "Saturday, 13 December") centred in the upper third.
- **Always** show the greeting directly under the clock: **"Welcome, Shiva Arul"** (text from `_settings/profile.md` `display_name`, default "Shiva Arul"). Shown on every lock, never hidden.
- PIN / password field below; Enter submits. Show/hide toggle. Caps Lock indicator.
- Wallpaper carousel: up to **5** user images from `_settings/wallpapers/`, cross-fade every N seconds (default 8, setting 3 to 60). If none set, use a built-in default gradient.
- Wrong PIN: shake animation, "Incorrect PIN". After 5 failures, 30-second cool-down (doubles each further failure, max 5 min).
- Auto-lock after idle time (default 15 min, setting: Off / 5 / 15 / 30 / 60 min) and on Windows session lock. Manual lock: `Ctrl+L` and a lock icon in the top bar.
- Forgot PIN: reset requires re-entering the GitHub token (which proves ownership) then setting a new PIN.

Acceptance criteria
- [ ] App never shows any user content before a correct PIN.
- [ ] Greeting "Welcome, Shiva Arul" visible on every lock screen render.
- [ ] Adding a 6th wallpaper is blocked with a message "Maximum 5 wallpapers".
- [ ] Carousel keeps rotating while the PIN is being typed.
- [ ] Sync continues in the background while locked.

### 6.2 Launchpad: two layouts, one toggle

Settings > Appearance > **Home layout**: `Metro tiles` | `Side navigation`. Switches instantly, persisted in `_settings/appearance.md`.

#### A. Metro tiles (reference: `images/ref-1-launchpad-metro.png`)

![Metro launchpad reference](images/ref-1-launchpad-metro.png)

- Full-screen grid of flat colour tiles in the Windows 8 "Metro" style. Title "Start" top left; name + photo top right.
- Tile sizes: small (1x1), medium (2x2), wide (4x2). Default layout: Study (wide), Dashboard (wide), Exam C_TS452 (medium), SAP Notes (medium), Tasks (medium), Journal (medium), Interview prep (medium), Syllabus (medium), Links (small), Books (small), Goals (small), Search (small), Settings (small).
- **Live tiles** show data and refresh when underlying files change:

| Tile | Live content example |
|---|---|
| Study | "3 chapters in revision · last edited: Account Determination" |
| Exam | "C_TS452 · 41 days · 62% syllabus" |
| SAP Notes | "42 notes · 2 this week" |
| Tasks | "5 due today (3 Work, 2 Study)" |
| Journal | "12-day streak · 9.5 h this week" |
| Interview prep | "8 questions due · next quiz 20:00" |
| Syllabus | Progress ring % |
| Links / Books / Goals | Counts + latest item |

- Drag to reorder, right-click to resize or change colour, saved to `_settings/launchpad.md`.
- Click opens the module in a new tab (6.3). Ctrl+click opens it in a split pane.

#### B. Side navigation (reference: `images/ref-4-profile-dashboard.png`)

- Fixed left sidebar: logo, module list with icons, sync chip, lock, settings, profile at the bottom.
- Default page: Dashboard (section 11). Clicking a module opens it in a tab.

Acceptance criteria
- [ ] Toggling the layout does not close open tabs or lose unsaved state.
- [ ] Tile order and sizes survive restart and sync to another machine.

### 6.3 Tabs and split view

- Top tab bar like a browser. Each module, record or chapter opens as a tab. Middle-click or `Ctrl+W` closes; `Ctrl+Tab` cycles; tabs can be dragged to reorder.
- Split view: drag a tab to the left/right/bottom edge to split (max 3 panes visible). Each pane can hold different tabs (e.g. chapter | syllabus area | SAP Note).
- All tabs share one store: an edit in one tab (e.g. tick a syllabus objective) is reflected immediately in every other tab and tile.
- The same file open in two tabs edits one buffer (no divergence).
- Saved layouts in `_settings/layouts.md`. Ship two defaults: **Chapter study** (chapter | syllabus | SAP Notes) and **Interview prep** (quiz | search).
- Restore open tabs on next unlock.

### 6.4 Top bar (all screens)

Home button · tab bar · global search (`Ctrl+K`) · **sync status chip** (8.4) · notifications bell (quiz reminders, due tasks) · lock · settings · avatar.

---

## 7. Settings

| Section | Settings |
|---|---|
| Profile | Display name (default "Shiva Arul"), photo, role ("SAP MM Consultant"), target exam, exam date |
| Appearance | Home layout toggle (Metro tiles / Side navigation); Theme: Light / Dark / Follow system; Accent colour presets (Teal, Purple, Orange, SAP Blue, Green, Pink) + custom hex picker; "Tiles keep own colours" toggle; font size (S/M/L); density (Compact/Comfortable); clock 12/24 h |
| Lock screen | Change PIN; auto-lock timer; wallpaper manager (upload, reorder, remove, max 5); carousel interval |
| Sync | **Sync panel** (8.4): Sync now, status, history; auto-sync on/off; push delay (default 5 s); pull interval (default 60 s); local folder path (change = move or re-clone) |
| GitHub | Data repo name; token (replace / test connection) |
| Interview prep | Quiz schedule editor (writes `07-interview/_schedule.md`); reminder on/off |
| Books | Default cloud drive link base (Google Drive / OneDrive) |
| About | App version, **Check for updates / Update now**, links to Releases and this spec |

All settings except secrets are stored as files in `_settings/` so they sync between machines. Secrets (token, PIN hash) stay on the device only.

---

## 8. Local folder and two-way sync

### 8.1 Model

- The local folder is a normal Git working copy of the data repo.
- The app writes to disk first (P2); a background sync engine in the Rust backend handles Git.

### 8.2 Sync cycle

1. **Save:** editor autosaves to disk 1 s after the last keystroke (and on tab close / blur / lock).
2. **Commit:** 5 s after the last file change (debounced, configurable), stage changed files and commit. Message format: `<module>: <action> <title>` e.g. `study: edit Account Determination`, `sap-note: add 1234567`. Batch multiple files into one commit.
3. **Push** after commit. If push is rejected (remote ahead), go to step 4 then push again.
4. **Pull:** every 60 s, on app start, on unlock and before push: fetch, then merge. Fast-forward when possible.
5. **External edits:** file watcher picks up changes made outside the app (Notepad, Word, Obsidian, Explorer) and runs the same commit cycle. Ignore files in `.gitignore`.
6. **Offline:** commits accumulate locally; status shows "Offline, N changes waiting". Retry with backoff (5 s, 15 s, 60 s, then every 2 min) and immediately when connectivity returns.

### 8.3 Conflict rules (never lose work)

- If both local and remote changed the same Markdown file and Git's 3-way merge succeeds cleanly, accept the merge.
- If the merge conflicts: keep the **remote** version at the original path, save the **local** version as `<name> (conflict YYYY-MM-DD HHmm).md` next to it, commit both, push, and show a Conflict state.
- Binary files (images, PDFs): same rule, local copy renamed with the conflict suffix.
- Conflict resolver UI: side-by-side diff, buttons **Keep mine**, **Keep theirs**, **Keep both**, or edit a merged result. Resolving deletes the conflict copy and commits.
- Never force-push. Never rewrite history.

### 8.4 Sync panel and status (Settings > Sync, and the top-bar chip)

**Sync now** button with the status displayed directly beside it. The status persists until the next sync completes.

| State | Icon / colour | Text example | Actions |
|---|---|---|---|
| Syncing | Spinner, blue | "Syncing... pulling 2, pushing 5 files" | Button disabled |
| Synced | Tick, green | "Last synced 18:53 today · all files up to date" | Sync now |
| Failed | Cross, red | "Sync failed at 18:53: no internet connection" (plain-language error; details expandable) | **Retry** |
| Waiting | Dot, amber | "Offline · 3 changes waiting to upload" | Sync now |
| Conflict | Warning, orange | "1 file needs your choice" | **Open resolver** |

- Sync history below the button: last 20 attempts with time, result, files pulled/pushed, error text.
- The top-bar chip shows the same state (icon + short text); clicking opens the panel.
- Error messages mapped to plain language: no internet, token expired/invalid, repo not found, file too large, disk full, merge conflict.

Acceptance criteria
- [ ] Typing in a chapter, waiting 10 s: change visible on GitHub.com.
- [ ] Editing a file on GitHub.com: change appears in the open tab within 60 s (or immediately after Sync now) without losing the cursor position if the file is not being edited; if it is being edited, conflict rules apply.
- [ ] Editing a file in Notepad while the app runs: app shows the new content and syncs it.
- [ ] Pulling the network cable, making 3 edits, reconnecting: all 3 pushed automatically; status goes Waiting > Syncing > Synced.
- [ ] Simulated conflicting edit produces a conflict copy and the Conflict state; no content lost.
- [ ] Sync now while already syncing does nothing (button disabled).
- [ ] Status and "last synced" time survive restart.

---

## 9. Module specs

Each module: list view, detail view, create/edit, delete (to `_trash/`), and links to related records. All forms write frontmatter; all free text goes in the Markdown body.

### 9.1 Study material (Topic > Chapter > Docs)  — **highest priority**

Reference theme: `images/ref-2-knowledge-base.png` (help-centre layout).

![Knowledge base theme reference](images/ref-2-knowledge-base.png)

User stories
- As Shiva, when I create a Topic, the app creates its folder and `_topic.md`.
- As Shiva, when I create a Chapter inside a Topic, the app creates the chapter folder **and a document named exactly after the chapter** (`<Chapter Name>.md`) from the chapter template, and **opens it in a tab, cursor in the body, ready to type**.
- As Shiva, I never press Save: everything autosaves and syncs.
- As Shiva, I can paste screenshots, drag in images/PDFs/files, and draw handwritten notes with a pen; they are stored in the chapter's `attachments/` folder and embedded where I put them.
- As Shiva, I can add more docs to a chapter, and drill down Topic > Chapter > Docs.
- As Shiva, I can export a chapter to Word (`.docx`) or PDF.

Screens
- **Study home:** search hero ("What do you want to find?"), topic cards with chapter counts and progress, popular tags, recently edited.
- **Topic page:** chapter list/cards with status chips (Not started / Reading / Done / Revise) and order (drag to reorder, updates `order`).
- **Chapter page:** left table of contents (headings), wide editor column, right panel: linked syllabus objectives, linked SAP Notes, attachments, other docs in the chapter, backlinks.
- **Editor toolbar:** headings, bold/italic, lists, checklist, table, code block, quote, link, wiki link (`[[` autocomplete), image, attachment, **Draw** (opens Excalidraw), callout (Note / Tip / Warning), export.

Acceptance criteria
- [ ] Create chapter "Account Determination" under Procurement > file `03-study/procurement/account-determination/Account Determination.md` exists, opened in a new tab, within 1 s.
- [ ] Frontmatter round-trips unchanged after editing the body.
- [ ] Pasting an image creates `attachments/<chapter-slug>-YYYYMMDD-HHmmss.png` and inserts `![](attachments/...)`.
- [ ] Drawing saves `.excalidraw` + `.png` and embeds the PNG; clicking it reopens the drawing for editing.
- [ ] Renaming a chapter renames its folder and document and updates wiki links pointing to it.
- [ ] Export produces a `.docx` with headings, lists, tables and images preserved.
- [ ] Works fully offline.

### 9.2 Goals

- Fields: title, status (active/paused/done), target_date, why, linked exams, linked topics.
- Goal page shows linked exam readiness and topic progress.
- AC: [ ] create/edit/archive; [ ] progress computed from linked syllabus items.

### 9.3 Exam goals

- Fields: code, name, exam_date, passing_score, status, attempts (date, score, result).
- Exam page: countdown, syllabus progress (by weight), confidence heatmap by area, attempts history.
- AC: [ ] readiness % = Σ(area weight midpoint × area completion) / Σ weights; [ ] countdown tile on launchpad.

### 9.4 Exam syllabus tree

Seed data for C_TS452 (areas and weights from SAP's exam page: https://learning.sap.com/certifications/sap-certified-associate-sap-s-4hana-sourcing-and-procurement; exam: 3 hours, cut score 76%):

```
C_TS452
  01 Source to Pay Process (21-30%)
  02 Special Procurement Process (11-20%)
  03 Master Data (11-20%)
  04 Source Determination (11-20%)
  05 Configuration (11-20%)
  06 Contract Management (<=10%)
  07 Inventory Management (<=10%)
  08 Materials Requirement Planning (<=10%)
```

- One file per area; objectives are Markdown checkboxes, nestable, each with optional `#confidence/1-5` tag and wiki links to chapters.
- Tree view: expand/collapse, tick objectives, set confidence (1-5 stars), see linked chapters; filter "low confidence", "not started".
- AC: [ ] ticking in the tree edits the checkbox in the file; [ ] editing the file externally updates the tree; [ ] area and exam progress roll up.

### 9.5 SAP Notes collector

- Fields: note_no (unique, file name), title, component (e.g. MM-PUR, MM-IM, MM-IV-LIV), version, tcodes, found_in (where I found it), found_on, purpose, problem (problem it solves), solution, chapters, links, tags.
- Body sections: Purpose, Problem it solves, Solution / steps, My notes.
- List: table with filters by component, tag, tcode; sort by found_on.
- AC: [ ] duplicate note number blocked with link to existing; [ ] note page shows linked chapters and backlinks.

### 9.6 Links repository

- Fields: url, title, kind (help.sap.com, SAP Community blog, video, SAP for Me, other), topic, tags, why.
- Grouped view by topic and kind; open in default browser.
- AC: [ ] paste a URL into "Quick add" creates a link file (title editable); [ ] duplicate URL warning.

### 9.7 Daily journal

- One file per day `06-journal/YYYY/YYYY-MM-DD.md`; fields date, minutes, mood (1-5), studied (links).
- Body: What I studied, What clicked, What confused me, Tomorrow.
- "Today" button creates/opens today's entry. Time from task timers (9.10) is added to `minutes` automatically (editable).
- AC: [ ] streak = consecutive days with an entry and minutes > 0; [ ] calendar heatmap view.

### 9.8 Interview prep (question bank + simulator)

- Question file fields: question, topic, difficulty, asked_at, next_review, interval_days, ease, links; body: Model answer, Common follow-ups.
- Schedule file `_schedule.md`: sessions with days, time, timezone (default Asia/Kolkata), questions count, topics, mode (`review` | `mock-interview`).
- Simulator: shows one question, optional timer (default 2 min in mock mode), "Reveal answer", self-grade **Again / Hard / Good / Easy**. Spaced repetition (SM-2 style): Again > 1 day, ease −0.2; Hard > interval × 1.2, ease −0.15; Good > interval × ease; Easy > interval × ease × 1.3, ease +0.15; ease min 1.3.
- Session log saved to `sessions/YYYY-MM-DD-HHmm.md` (question, grade, time taken).
- Reminders: Windows toast notification at scheduled times while the app is running (Tauri notification plugin); option "start with Windows, minimised to tray" so reminders work.
- AC: [ ] due questions selected by `next_review <= today` filtered by session topics, shuffled; [ ] grading updates frontmatter; [ ] dashboard shows weakest topics (lowest average grade, last 30 days). No AI grading.

### 9.9 Books

- Classified folder tree like Google Drive: `08-books/<category>/<sub-category>/`. Create/rename/move categories.
- Book card fields: title, author, edition, sap_release, category, status (to-read/reading/done), file (cloud link or relative path), size_mb, tags.
- Files ≤ 20 MB may live in `attachments/` next to the card; larger files stay in Google Drive / OneDrive and the card links to them.
- Grid view with covers (first page thumbnail if PDF is local, else placeholder), list view, breadcrumbs.
- AC: [ ] open book opens local file in default viewer or the cloud link in the browser; [ ] study docs can link to a book and page (`[[book-slug]] p.123`).

### 9.10 Tasks and calendar  (reference: `images/ref-5-tasks-calendar.png`)

![Tasks and calendar reference](images/ref-5-tasks-calendar.png)

- Two sections: **Work** and **Study** (switch at the top; "All" view combines).
- Task fields: title, section (work/study), status (draft/in-progress/review/done), priority (low/med/high), due, start, end, minutes_spent, project (free text, e.g. client), links (chapters, syllabus items), tags.
- Views: Board (columns by status, drag to move), Calendar (month/week/day; tasks with start/end as time blocks, drag/resize to reschedule), List.
- Calendar also overlays exam dates, quiz sessions and journal days (toggleable).
- Timer: start/stop on a task; adds to `minutes_spent`; Study task time also adds to today's journal minutes.
- AC: [ ] completing a Study task linked to a syllabus objective offers to tick that objective; [ ] "Due today" feeds the Tasks tile.

### 9.11 Dashboard (see section 11)

---

## 10. Search

- Global search `Ctrl+K` from anywhere; also search hero on Study, SAP Notes and Books pages.
- Full-text over titles, bodies and frontmatter values of all Markdown files (MiniSearch, fuzzy + prefix, field boosts: title ×3, note_no/tcodes ×3, tags ×2).
- Filters: type (chapter, doc, note, link, journal, question, book, task, goal, syllabus), topic, tag, component, date range.
- Results show type icon, title, path breadcrumb, highlighted snippet; Enter opens in a new tab.
- Index stored in app data dir, updated incrementally on file change, full rebuild in Settings.
- AC: [ ] search "OBYC" finds chapters, notes and questions containing it in < 200 ms for 5,000 files; [ ] search by SAP Note number exact match ranks first.

---

## 11. Dashboard and live tiles  (reference: `images/ref-4-profile-dashboard.png`)

![Profile dashboard reference](images/ref-4-profile-dashboard.png)

- Profile card: photo, **Shiva Arul**, role "SAP MM Consultant", target exam + date.
- KPIs: study streak, hours this week, days to exam, syllabus %, questions due, tasks due today.
- Charts: study hours per day (this week, bar); syllabus progress over time (line, last 6 months); confidence by syllabus area (bar).
- Today strip: calendar day view with study blocks and work tasks.
- Table: chapters / syllabus areas with completion bars and status chips.
- Latest: SAP Notes, links, journal entries.
- All figures computed from files (no stored aggregates); recomputed on file change.

---

## 12. File templates (frontmatter schemas)

Ship these in `_templates/` of the data repo (the app seeds them on first run from the copies below). The app creates records from them, replacing `{{placeholders}}`.

### Chapter
```markdown
---
type: chapter
id: {{ulid}}
title: {{title}}
topic: {{topic-slug}}
order: {{order}}
status: not-started      # not-started | reading | done | revise
syllabus: []             # e.g. ["[[05-configuration]]"]
tags: []
created: {{now}}
updated: {{now}}
---
## Summary in my words

## Key transactions and tables

## Project gotchas

## Open questions
```

### SAP Note
```markdown
---
type: sap-note
id: {{ulid}}
note_no: {{note_no}}
title: ""
component: ""            # e.g. MM-IV-LIV
version: ""              # e.g. S/4HANA 2023
tcodes: []               # e.g. [MIRO, MR8M]
found_in: ""             # where I found it
found_on: {{today}}
chapters: []
tags: []
created: {{now}}
updated: {{now}}
---
## Purpose

## Problem it solves

## Solution / steps

## My notes
```

### Syllabus area
```markdown
---
type: syllabus
id: {{ulid}}
exam: C_TS452
area: Source to Pay Process
weight_pct: "21-30"
order: 1
tags: []
created: {{now}}
updated: {{now}}
---
- [x] Create and process PRs and POs (ME51N, ME21N)  #confidence/5  [[purchasing]]
- [ ] Goods receipt and reversal (MIGO, mvt 101/102)  #confidence/4
- [ ] Logistics invoice verification (MIRO)  #confidence/3
    - [ ] Tolerance keys and blocking reasons
    - [ ] GR/IR clearing (MR11)
- [ ] Release strategy for POs  #confidence/2
```

### Interview question
```markdown
---
type: question
id: {{ulid}}
question: "How does the system find the G/L account for a GR against a stock PO?"
topic: MM-config
difficulty: medium       # easy | medium | hard
asked_at: ""
next_review: {{today}}
interval_days: 0
ease: 2.5
links: ["[[account-determination]]"]
tags: []
created: {{now}}
updated: {{now}}
---
## Model answer
- Valuation area > valuation grouping code
- Valuation class from the material master accounting view
- Movement type > transaction keys BSX and WRX, account modifier
- OBYC maps chart of accounts + grouping code + modifier + valuation class to the G/L

## Common follow-ups
- What changes for a consumable PO with account assignment?
```

### Quiz schedule
```markdown
---
type: quiz-schedule
timezone: Asia/Kolkata
sessions:
  - days: [mon, wed, fri]
    time: "20:00"
    questions: 10
    topics: [MM-PUR, MM-config]
    mode: review
  - days: [sat]
    time: "10:00"
    questions: 25
    mode: mock-interview
---
```

### Journal
```markdown
---
type: journal
id: {{ulid}}
date: {{today}}
minutes: 0
mood: 3
studied: []
tags: []
created: {{now}}
updated: {{now}}
---
## What I studied

## What clicked

## What confused me

## Tomorrow
```

### Task
```markdown
---
type: task
id: {{ulid}}
title: {{title}}
section: study           # work | study
status: draft            # draft | in-progress | review | done
priority: med            # low | med | high
due: null
start: null              # ISO datetime for calendar block
end: null
minutes_spent: 0
project: ""
links: []
tags: []
created: {{now}}
updated: {{now}}
---
```

### Book
```markdown
---
type: book
id: {{ulid}}
title: ""
author: ""
edition: ""
sap_release: ""
category: procurement/inventory-management
status: to-read          # to-read | reading | done
file: ""                 # cloud link or attachments/<file>.pdf
size_mb: null
tags: []
created: {{now}}
updated: {{now}}
---
## Why I'm reading it

## Chapter notes
```

### Goal, exam, topic, doc, link
```markdown
---
type: goal
id: {{ulid}}
title: {{title}}
status: active           # active | paused | done
target_date: null
exams: []
topics: []
tags: []
created: {{now}}
updated: {{now}}
---
## Why it matters
```
```markdown
---
type: exam
id: {{ulid}}
code: C_TS452
name: SAP Certified Associate - SAP S/4HANA Sourcing and Procurement
exam_date: null
passing_score: 76
status: preparing        # preparing | booked | passed | retake
attempts: []             # - {date: 2027-03-01, score: 72, result: fail}
goal: null
tags: []
created: {{now}}
updated: {{now}}
---
```
```markdown
---
type: topic
id: {{ulid}}
title: {{title}}
order: {{order}}
status: active
tags: []
created: {{now}}
updated: {{now}}
---
```
```markdown
---
type: doc
id: {{ulid}}
title: {{title}}
chapter: {{chapter-slug}}
source: own              # own | book | course | help.sap.com
tags: []
created: {{now}}
updated: {{now}}
---
```
```markdown
---
type: link
id: {{ulid}}
url: {{url}}
title: {{title}}
kind: help.sap.com       # help.sap.com | community-blog | video | sap-for-me | other
topic: ""
why: ""
tags: []
created: {{now}}
updated: {{now}}
---
```

### Settings files
```markdown
---
type: settings-profile
display_name: Shiva Arul
role: SAP MM Consultant
photo: profile.jpg      # stored in _settings/
target_exam: C_TS452
---
```
```markdown
---
type: settings-appearance
home_layout: metro        # metro | sidenav
theme: system             # light | dark | system
accent: "#0FA3A3"
tiles_keep_colours: true
font_size: m
density: comfortable
clock_24h: true
---
```

---

## 13. UI specs and reference images

| # | Screen | Reference image | Key points |
|---|---|---|---|
| 1 | Launchpad (Metro) | `images/ref-1-launchpad-metro.png` | Flat colour tiles, mixed sizes, live tiles, "Start" title, avatar top right |
| 2 | Knowledge base pages (Study, Notes, Books) | `images/ref-2-knowledge-base.png` | Search hero, category cards, popular tags, article lists, doc page with left TOC |
| 3 | Lock screen | `images/ref-3-lock-screen.png` | Full-bleed wallpaper carousel (max 5), big clock + date, "Welcome, Shiva Arul", PIN field |
| 4 | Landing / dashboard (side-nav layout) | `images/ref-4-profile-dashboard.png` | Sidebar, profile card, charts, day calendar, progress table |
| 5 | Tasks and calendar | `images/ref-5-tasks-calendar.png` | Board columns, week calendar with time blocks, Work/Study sections, time tracker |

Images are style references only; do not copy brand names, logos or people's photos from them.

General UI rules
- Light and dark themes must both meet WCAG AA contrast. Accent colour applies to primary buttons, focus rings, active tab, charts' primary series, selected nav item.
- Keyboard shortcuts: `Ctrl+K` search, `Ctrl+N` new (context-aware), `Ctrl+L` lock, `Ctrl+W` close tab, `Ctrl+Tab` next tab, `Ctrl+S` force save + sync now, `Ctrl+\` split.
- Minimum window 1100×700; layout responsive up to 4K.
- Empty states with a clear "Create your first ..." action in every module.

---

## 14. Non-functional requirements

| Area | Requirement |
|---|---|
| Performance | Cold start to lock screen < 2 s; unlock to launchpad < 1 s; open chapter < 300 ms; typing latency < 16 ms; handles 10,000 files |
| Reliability | No data loss on crash: autosave ≤ 1 s; sync engine resumes after crash; atomic file writes (write temp + rename) |
| Security | PIN hashed with Argon2id; GitHub token encrypted at rest and only decrypted after unlock; token never logged; repos private |
| Offline | Everything except push/pull works offline |
| Portability | Data readable without the app (plain Markdown) |
| Logging | Rolling log file in app data dir (no content, no secrets); "Open logs folder" in Settings > About |
| Accessibility | Full keyboard navigation; focus visible; screen-reader labels on controls |
| Install size | Installer < 20 MB target |
| Platforms | Windows 10/11 x64 required. macOS/Linux not required but avoid Windows-only code where cheap |

---

## 15. Out of scope

- Any AI, LLM, embeddings, auto-summaries or AI grading.
- Multi-user collaboration, sharing, comments.
- Mobile apps (files remain reachable through GitHub.com or Obsidian mobile).
- Storing large PDFs in Git LFS (possible later; default is cloud-drive links).
- Public website.

---

## 16. Milestones and definition of done

### M1 · Shell + chapter writing (weeks 1-3)  — MVP
- Tauri app scaffold, CI, tag-to-release workflow producing the `.exe`, auto-updater.
- First-run wizard; local folder + data repo clone/init; seed folder structure and templates.
- Sync engine (8.1-8.3) + **Sync panel and status chip** (8.4).
- Lock screen with PIN, "Welcome, Shiva Arul", wallpaper carousel (max 5), auto-lock.
- Launchpad: Metro tiles + Side navigation + toggle; themes (light/dark/system) + accent colours.
- Tabs and split view.
- Study module (9.1) complete, including images/attachments; drawing and export may slip to M2.
- Global search (10).
- **Done when:** install from the Release `.exe`, unlock with PIN, create Procurement > Account Determination from a tile, write text with a pasted screenshot, see it on GitHub.com within 10 s, and open the same file from File Explorer.

### M2 · Exam and reference modules (weeks 4-6)
- Dashboard (11) with live tiles.
- Goals, Exam goals, Syllabus tree with C_TS452 seed (9.2-9.4).
- SAP Notes, Links, Journal (9.5-9.7).
- Drawing (Excalidraw) and Word/PDF export if not done in M1.
- Conflict resolver UI.

### M3 · Plan and practise (weeks 7-9)
- Tasks and calendar with Work/Study, board, timers (9.10).
- Interview prep simulator, schedule, reminders, tray mode (9.8).
- Books library (9.9).
- Saved tab layouts.

### M4 · Polish (optional)
- Weekly progress summary, offline indicator polish, performance tuning, OAuth device flow.

Definition of done for every feature
- Acceptance criteria ticked; unit tests for logic (sync, spaced repetition, progress maths, frontmatter round-trip); one Playwright happy-path test per module; no console errors; works in light and dark theme; works offline where applicable.

---

## 17. Open questions

1. Confirm target exam C_TS452 (S/4HANA, private edition) versus an S/4HANA Cloud Public Edition procurement exam.
2. Google Drive or OneDrive for large book files?
3. Default local folder drive: `D:\` or user profile?
4. Clock format: 12 h or 24 h?
