# AGENTS.md: SQL Sight

SQL Sight is an open-source, portable, Windows-first desktop app that runs read-only SQL against Oracle Fusion through a BI Publisher (BIP) proxy report. This file holds the always-on rules for coding agents and people who change the code. `docs/architecture.md` explains the design.

## Project status

- Current version: 0.5.1. Browser sign-in (SSO) and Basic Auth are each tested on one tenant. Not yet tested: a screen reader.
- License: Apache License 2.0 (`LICENSE`).
- Product code lives under `src/` (`src/core`, `src/shell`, `src/ui`) with tests under `tests/`.
- Build only what the current task asks for.

## Scope

**Ask AI** opens the AI assistant or search engine the user chose in Settings (Claude by default) in their own browser, with the query, error and column names only. It stores no keys and the app sends nothing to the provider itself.

**Update check:** the About box has a Check for updates button that asks GitHub's public release list (one fixed address in `src/core/updates/updates.ts`) when the person clicks, and only then. It sends nothing about the person, the computer or any tenant (no cookies, no credentials), and keeps nothing. If a newer release exists, the person is offered a link that opens the release page in their own browser; the shell picks the address and only addresses under the project's releases are opened. The app never checks on its own, never downloads or installs anything, and never nags. Installing a new version is the person's own step, and it must leave their data folder and settings untouched. The diagnostic log records `update.check` with the outcome only.

**Create Report:** the one action that writes to a tenant. Only when the person selects it and confirms, SQL Sight adds or overwrites its own data model and report (`SQLSight_DM_v2`, `SQLSight_Report_v2`) in a folder named `SQL Sight`, in My Folders or under `/Custom`. It never writes or deletes another path. The window sends only the location; the shell makes the path. `docs/architecture.md` explains the steps. A change to either object needs a new version in its name, and the block in `docs/bi-publisher-setup.md` must stay the same as the one in `src/core/bip/reportFiles.ts` (a test checks this).

**Help guides:** Help > User Guide and Help > BI Publisher Setup open the guides on GitHub (`main` branch) in the person's own browser. The window names a guide by ID, and the shell looks up the fixed address in `src/core/guides.ts`. The app itself requests nothing. Do not rename or move the two files: installed copies link to them.

**Never build:** shared-credentials mode, telemetry, analytics, crash beacons, background or automatic update checks, silent or automatic downloads and installs (a phone-home updater), or export to Autonomous Database. The update check above is the one allowed exception, and only as written.

## Architecture

- Three layers: `core/` (pure logic: SQL validator, bind parser, BIP client, result parser, exporters, path resolver, file store, history repository), `ui/` (Monaco, grid, sidebar and tab state, dialogs) and `shell/` (credential store bridge, SSO window, file dialogs, locks, window lifecycle). Dependencies point inward: `core/` imports no framework.
- The shell is Electron. Keep these ports behind interfaces so it can be swapped: credential store, file store, BIP client, SSO session, clock.
- The window never sends a tenant URL, user name, password or a path to write to when it runs or exports a query. It names environments and results by ID; the shell looks up the rest and opens the dialogs. Only the environment form sends an address, a user name and a password, to save them. Every IPC request is checked against an exact shape (unknown fields are refused), and only the app page in the top frame is trusted. Unexpected errors reach the window as a generic message.
- `ui/` talks to the shell only through typed IPC. Define each contract once, in `src/core/ipc/contracts.ts`.
- Explicit state machines: connection (disconnected, authenticating, ready, expired) and tab (clean, dirty, external_modified, external_deleted).
- Every BIP call and connection test is cancellable and enforces the timeout.
- The grid virtualizes rows and columns. Large payloads are parsed, and exports built, off the UI thread.
- Failures are typed results, not thrown strings.

## Security and HCM data hygiene

- Result rows are never written to disk by the app. Only a user-started export writes rows. This covers history.db, session.json, autosave, cache and logs.
- The metadata cache (`metadata\<environment id>.tables.json` and `.columns.json`) holds table, view and column names only, never data. `src/core/metadata/commonColumns.ts` ships the column names of common Oracle Fusion tables and views (standard objects only), built with `npm run seed:columns` from a synced Dev tenant; review its diff before committing.
- history.db keeps query text, environment ID, the ID of the tab that ran the query, timestamp, row count and duration only. A tab's entries are deleted, and overwritten in the file, when the tab closes.
- Passwords live only in Windows Credential Manager, keyed by environment ID. Never in environments.json, logs or fixtures. A saved password is deleted when the server of its environment changes. SSO cookies and tokens stay in memory.
- Logs omit passwords, Authorization headers, cookies, tokens, queries and result rows. The diagnostic log records each export as `export.end` (environment ID and type, format, row count, whether filtered, size, outcome) or `export.cancelled`, never the rows, the file name or its folder. There is no separate audit log.
- The Ask AI handoff carries the query, the last error code and column names only, never results, tenant addresses, user names, passwords or environment names. The person sees the question first. The shell builds the question and opens only https addresses; the window never supplies an address.
- Network traffic goes only to the configured tenant URL, with two exceptions: the update check above, and the organization's login service, which the sign-in window opens during SSO. TLS validation is always on.
- Synthetic data only in fixtures, tests, screenshots and AI sessions. Never paste real HCM results, tenant URLs, usernames or credentials into any prompt or file.
- Never commit a BI Publisher `.catalog` export. It contains the tenant address and user names, and can contain real rows. `docs/bi-publisher-setup.md` describes the objects instead.

## SQL and execution guardrails

- SELECT-only enforcement uses a real SQL tokenizer, never regular expressions. Reject DML, DDL, PL/SQL blocks, stacked statements and writes hidden in comments or CTEs.
- A run sends one statement: the selected text, or the statement at the cursor. `src/core/sql/statements.ts` picks it in the window and leaves out the semicolon after it. The validator in the shell still rejects every semicolon, so two statements can never go together.
- Bind values are put into the SQL only as checked, typed literals (`src/core/binds/`), because the BIP report takes only the full query (in one parameter, or in pieces when it is long). Never put raw text from the person into SQL or XML.
- The row limit and timeout are always enforced, and a truncation notice is always shown.
- **No confirmation is asked before running a query on any environment, Prod included**, because queries are SELECT-only. Do not add a Prod run-confirmation gate.
- Prod is made visible instead: a distinct badge with text (not color alone), a red Run button and a red toolbar edge on Prod tabs.
- **Exports from Prod are flagged:** the default file name carries the environment type and date (for example `active_workers_PROD_20270115.csv`), XLSX files get an Export info sheet, and the app shows a notice after the export. CSV files get no extra rows.
- Environment Type (Dev or Prod) is required with no default. Test is kept only for environments that were saved with it.

## Parsing, export and shell hardening

- XML parsers disable external entities and DTDs. The SQL goes into the SOAP message as base64, and every other value is escaped.
- CSV export neutralizes formula injection (leading `=`, `+`, `-`, `@`, tab and carriage return). XLSX keeps numeric types and never evaluates cells. A column whose every filled value is in the BI Publisher date format is written as Excel dates (inferred from the values, since results carry no column types; the time offset is not applied). CSV starts with a byte-order mark unless the request turns it off, so Excel reads non-ASCII text correctly.
- Strict CSP with no remote scripts and no `eval`.
- Electron: context isolation on, sandbox on, no node integration, a minimal typed preload, and validation of the sender of every IPC message.
- Treat the browser SSO window as remote content: its own session, no bridge APIs, navigation limited to https pages reached from the tenant (the tenant redirects to the identity provider), no new windows, and cookies never persisted.
- Canonicalize and validate every path before reading or writing. Validate every IPC argument on the privileged side.

## Local storage and crash safety

- Data directory order: `--data-dir` flag, `SQLSIGHT_DATA_DIR` variable, portable marker (a `data` folder beside the exe), then `%LOCALAPPDATA%\SQLSight`. Never the roaming APPDATA folder. The browser engine keeps its files in `browser` inside the data folder; `main.ts` sets this before Electron is ready.
- Writes to the same file run one at a time. Retry file operations a few times when Windows reports a short-lived lock (EPERM, EBUSY, EACCES); throw other errors at once.
- Write JSON to a temp file in the same folder, sync, then rename. Every JSON file carries `schemaVersion` and is validated on load. Keep 3 to 5 session.json backups.
- Untitled tabs autosave to `autosave\untitled` and edits to saved files to `autosave\edits`. The original file changes only on Save.
- The window closes only after its text is saved, or when the person accepts the loss. Closing asks about opened files that have changes; Untitled tabs come back without a question. Close the window through the shell, never with `window.close()`.
- Open files are watched, and external changes are flagged, never silently overwritten.
- Custom themes are JSON files in `config\themes`: an ID, a name, a built-in theme to extend, and hex colors only, never CSS. The app deletes one only after a question, by ID, and only when its own list accepts the file. The DEV, TEST and PROD colors are not part of a theme.
- history.db runs in WAL mode with parameterized queries, a retention limit, a clear action and an off switch.

## Interface text

- Short sentences and plain words, one word for one thing. Say what happens and what to do.
- Title Case for headers, menus and toolbar commands. Sentence case for field labels, dialog questions and dialog buttons.
- Every command works with the keyboard and has a name for a screen reader.

## Working rules for AI-assisted coding

- Check lockfiles and existing code before importing. Never invent package names, versions or BIP XML tags.
- Verify every new dependency on its registry page (existence, maintainer, age, size, OSI-approved license) and state the reason for adding it. Use exact versions and commit lockfiles.
- Original code only. Never copy from commercial or closed-source tools.
- Keep tasks small: one concern per session and per PR. Plan before editing anything non-trivial.
- TypeScript strict mode with no `any`.
- Do not edit this file, `CLAUDE.md` or anything under `.claude/` unless the task is about them. Do not add hidden or zero-width Unicode characters to any file.
- Mark AI-assisted commits with an `Assisted-by: <AI Tool Name>` trailer.

## Verification commands

Run these from the repository root (Node 26 LTS, npm). State which you could not run.

- Typecheck: `npm run typecheck`
- Lint: `npm run lint` (typed ESLint; core/ may not import a framework, ui/ or shell/; no `any`)
- Test: `npm test`
- Test the running app: `npm run test:app` (Windows; app windows open)
- Test one area: `npm run test:group -- <group>` runs the unit and app tests of that group and of `common` (`--unit` leaves out the app tests; no name lists the groups). Use it while you work. Run `npm test` and `npm run test:app` before a merge or a release, and after a change to code that all groups share: the files that `common` tests, `handlers.ts`, `main.ts`, `App.tsx` or the test helpers. Put each new test file in one group in `tests/groups.json`; `npm test` fails when one is missing.
- Build the shell: `npm run build:shell` (bundles the main process and preload into `dist/`)
- Package: `npm run package` builds the folder and zip in `release/` (or `RELEASE_DIR`). The app is in `app.asar`, which the exe checks at each start. The fuses turn off RunAsNode, NODE_OPTIONS and inspect; keep them off. `scripts/notices.mjs` makes `THIRD-PARTY-NOTICES.txt` and stops the build when a license is missing. Build tools for this: `@electron/asar`, `@electron/fuses` and `resedit` (all MIT). An override selects `glob` 15 for `@electron/asar`; remove it when asar asks for that version itself.
- Installer: `npm run installer` builds `release/SQLSight-<version>-setup.exe` from the packaged folder and `scripts/installer/SQLSight.iss` with Inno Setup 6 (a build tool outside npm: jrsoftware.org, Inno Setup License, free for any use; install with `winget install JRSoftware.InnoSetup`). Install mode keeps data in `%LOCALAPPDATA%\SQLSight` and never creates a `data` folder; Portable mode creates one beside the program. Updating never overwrites data. The uninstaller asks before deleting data (default: keep), and runs `SQLSight.exe --forget-saved-passwords` to remove Credential Manager entries. When that fails (exit code 1), it keeps the data folder, because the list of environments is necessary to find the passwords.
- Icon: `node scripts/make-icon.mjs` redraws `src/ui/assets/icon.ico` and `src/ui/assets/logo.png`; `npm run package` puts the icon and version details on the exe (`scripts/harden.mjs`).

TypeScript is pinned to 6.0.x because typescript-eslint does not yet support 7.x; revisit when it does.

## Mandatory unit tests

1. The SELECT-only validator: comments, strings, CTEs, stacked statements, PL/SQL, write keywords and the semicolon message.
2. Data directory precedence.
3. The atomic writer and session backup recovery.
4. The BIP XML parser: malformed XML, empty results, truncation flags and XXE payloads.
5. The CSV and XLSX exporters: numeric types, delimiters and formula injection.

Every validator also gets negative tests that prove it fails safely.

## Definition of done (per PR)

- [ ] Typecheck, lint and tests pass; new behavior has tests, including negative cases.
- [ ] No new dependency, or its need, license and size are stated.
- [ ] No secrets, tenant URLs or real data in code, fixtures, screenshots, logs or prompts.
- [ ] Inputs validated at the boundary; paths canonicalized; XML and SQL built without string concatenation.
- [ ] Logs and errors contain no PII, credentials or result rows.
- [ ] Security-relevant changes reviewed by a human.
- [ ] The guides, screenshots and changelog updated where behavior changed.
