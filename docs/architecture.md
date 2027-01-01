# How SQL Sight is built

This page is for contributors who change the code. The project rules are in [AGENTS.md](../AGENTS.md).

## Overview

SQL Sight is an Electron app in TypeScript. It has three layers, and the dependencies point inward.

```mermaid
flowchart LR
  ui["src/ui<br>The window: React, Monaco"] -- "typed messages (IPC)" --> shell["src/shell<br>The privileged side: Electron, files, network"]
  shell --> core["src/core<br>Pure logic, no framework"]
  ui --> core
  shell -- "HTTPS" --> bip["BI Publisher report<br>in the tenant"]
```

| Layer | Contains | Must not |
|---|---|---|
| `src/core` | SQL tokenizer and validator, binds, row limit, BI Publisher client, XML parser, exporters, history rules, message contracts | Import Electron, React or Node adapters |
| `src/shell` | Windows Credential Manager, files, HTTPS, sign-in window, dialogs, locks, worker threads | Trust anything that the window sends |
| `src/ui` | Editor, tabs, grid, dialogs, settings | Use files, the network or passwords directly |

ESLint checks these borders.

## What happens when a query runs

1. **Window:** sends the text of the query, the ID of the environment, and the bind values. It does not send an address or a user name.
2. **Shell:** checks the message against an exact shape, and refuses unknown fields.
3. **Core:** puts the bind values in as checked literals. Then the validator reads the SQL with a tokenizer. It accepts one `SELECT` or `WITH`.
4. **Core:** adds `FETCH FIRST n+1 ROWS ONLY` on a new line. The extra row shows that the result was cut.
5. **Shell:** sends the request to the report, with the timeout. **Stop** cancels it.
6. **Worker thread:** reads the XML and makes the rows, so that the window continues to answer.
7. **Shell:** keeps the result in memory for an export and gives the rows to the window.

## The BI Publisher report

One report runs all queries. [Set up BI Publisher](bi-publisher-setup.md) explains how to create it.

| Item | Value |
|---|---|
| Basic Auth | `POST /xmlpserver/services/ExternalReportWSSService`: SOAP 1.2, operation `runReport`, with HTTP Basic only |
| Basic Auth (legacy) | `POST /xmlpserver/services/PublicReportService_v11`: SOAP 1.1, operation `runReport`, with HTTP Basic, and `userID` and `password` in the body |
| SSO | `POST /xmlpserver/<report path>`: a form with `_xpt=1`, `_xmode=4`, `_xf=xml` and the parameter, with the cookies of the sign-in window |
| Parameter | `query1`: the full query, as base64 with no line breaks |
| Longer queries | Above 24,000 bytes: in pieces, in `part1` to `part9`, with the length in `length1`. `query1` then holds a query that only returns a message, so a report without these parameters never runs a cut query. |
| Largest query | 200,000 bytes |
| Answer | XML: `ROWSET`, then one `ROW` for each row. In a SOAP message it is base64. |

SSO does not use the SOAP service, because that service checks a user name and password in every message and ignores the signed-in session (`src/core/bip/reportAddress.ts`). The query goes in the body of the request, not in the address, so that it stays out of access logs. Redirects are not followed, and the query is never sent again:

| Redirect to | Meaning |
|---|---|
| Another server, or a login page | The sign-in has ended. |
| `/xmlpserver/deny.jsp` | No access to the report, or no such report. |
| `/xmlpserver/viewer/oom.jsp` | The query failed, for example because of a wrong table name. The sign-in still works. SQL Sight reads this page with a `GET`, to find the `ORA-` line. |

**Creating the report** (`src/core/bip/publish.ts`): only when the user asks. SQL Sight uploads the data model and the report (`reportFiles.ts`) to a folder named `SQL Sight`, over the old ones, and runs the report once. Basic Auth uses `CatalogService`: `createFolder`, then `uploadObject`. That service does not overwrite, so an old object is deleted first (`deleteObject`, only for these two paths). SSO uses the address of BI Publisher's own catalog page (`/xmlpserver/servlet/res`), which Oracle does not document.

**Oracle errors:** the data model returns an error as one row with the column `SQLSIGHT_ERROR`. With SSO, if a query fails without a reason, SQL Sight runs it once more with `explain1=1`.

Facts that the parser depends on:

- The first element in `ROWSET` can be a copy of the parameter (`QUERY1`). The parser skips it.
- Two columns can have the same name. The parser reads columns by position, not by name.
- There are no column types. Dates come as ISO text with a time offset.
- An empty date comes as the text `null`. The parser treats it as empty only in a column of dates.
- With no rows, there are also no column names.
- A database error comes as a SOAP fault with HTTP 500. With SSO, SQL Sight looks for it in the web page that comes instead of the data. It shows the `ORA-` line only.

The row limit must not be added with a subquery around the user's SQL. That approach fails with `ORA-00918` when two columns have the same name.

## Security design

**The window has few rights.** It runs with context isolation and a sandbox, with no Node access and a strict content security policy. It names environments and results by ID, and the shell looks up the rest. The shell answers only the page of the app in the top frame.

**`SELECT` only.** Two things protect the data: the validator in the app, and the report, which can only open a query. Neither one stops a `SELECT` that calls a function with side effects. The rights of the database account are the last limit.

**Data stays off the disk.**

| Data | Where it is |
|---|---|
| Results | Memory only. An export writes a file. |
| Passwords | Windows Credential Manager, by environment ID |
| SSO cookies | Memory only, in a separate browser session for each environment |
| Query text | `autosave` and `history.db`. Deleted history is also overwritten in the file. |
| Table and column names | `metadata` |
| Diagnostic log | Only when it is on. No queries, rows, passwords or tokens. |

**The network** is HTTPS with certificate checks always on. Traffic goes to the tenant only. The one exception is the update check, which starts with a click and reads GitHub's public list of releases.

**The program file:** the app is in `app.asar`, which the program checks at each start. The Electron fuses for `RunAsNode`, `NODE_OPTIONS` and inspect are off.

## Text is never lost

- Unsaved text goes to `autosave` one second after an edit. The original file changes only on Save.
- Each JSON file is written to a temporary file, synced, then renamed. `session.json` has up to 5 older copies.
- When the window closes, the shell waits until all text is saved (`src/shell/closeGuard.ts`). If a save fails, the user decides.
- Beside each copy of a file's edits is the date and size of the original. If the file has changed since then, the user decides.

## Folders

| Folder | Contains |
|---|---|
| `src/core`, `src/shell`, `src/ui` | The app |
| `tests/core`, `tests/shell`, `tests/ui`, `tests/scripts` | Unit tests |
| `tests/app` | Tests that drive the real window with a fake report server on this computer |
| `scripts` | Build, package, icon and license notices |
| `scripts/installer` | The setup program (Inno Setup) and its pictures |
| `scripts/licenses` | License texts that some npm packages do not include |
| `docs` | The guides and their pictures |

## Main dependencies

| Package | Used for |
|---|---|
| Electron | The window and the packaging |
| React, Fluent UI | Screens, dialogs and menus |
| Monaco Editor | The SQL editor |
| `@tanstack/react-virtual` | A fast grid for large results |
| `saxes` | The XML parser. It refuses DTDs. |
| `sql-formatter` | Format. SQL Sight then checks that no word of the query changed. |
| `fflate` | The zip container of XLSX files |
| `@napi-rs/keyring` | Windows Credential Manager |

The history uses the SQLite that is built into Node.

## Release

1. Set the version in `package.json` and `package-lock.json`, and update `CHANGELOG.md`.
2. Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run test:app`.
3. Run `npm run package`, then `npm run installer`. The files are in `release/`.
4. Start the packaged app once to confirm that it works.
5. Create a GitHub release with the zip, the setup program and the `SHA256SUMS` file.

The setup program also works without windows: `/VERYSILENT`, `/DIR="<folder>"` and `/MODE=portable`. The uninstaller keeps the data, unless it gets `/DELETEDATA`. `/DATADIR="<folder>"` names a different data folder.
