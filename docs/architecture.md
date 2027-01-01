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

### Sign-in methods

| Method | Request |
|---|---|
| Basic Auth | `POST /xmlpserver/services/ExternalReportWSSService`: SOAP 1.2, operation `runReport`, with HTTP Basic only |
| Basic Auth (legacy) | `POST /xmlpserver/services/PublicReportService_v11`: SOAP 1.1, operation `runReport`, with HTTP Basic, and `userID` and `password` in the body |
| SSO | `POST /xmlpserver/<report path>`: a form with `_xpt=1`, `_xmode=4`, `_xf=xml` and the parameter, with the cookies of the sign-in window |

Basic Auth (legacy) stays until the newer service is tested on more tenants. An environment without a stored method uses this one.

### The request and the answer

| Item | Value |
|---|---|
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

### The data model

SQL Sight has one data model, `DATA_MODEL_BLOCK` in `src/core/bip/reportFiles.ts`. The setup guide has the same block, and a unit test compares them. The block:

1. Puts the query together from `query1`, or from `part1` to `part9`. If the length is not equal to `length1`, it runs a query that returns a message instead.
2. Opens the query once as a check. If Oracle refuses it, the block returns the error as one row with the column `SQLSIGHT_ERROR`. SQL Sight shows that row as an error. Without this, a browser sign-in gets only a general error page.
3. Opens the query, unchanged, as the result.

After an error, the block closes the cursor and the XML context that it opened, because BI Publisher uses the same database connection again.

Some errors start only while rows are read, for example `ORA-01722`. With SSO, if a query fails without a reason, SQL Sight runs it once more with `explain1=1`. The block then reads the rows first, to find the error. This costs a second run, so it happens only after a failure.

BI Publisher fills the parameters by position. Each one must therefore appear in the block exactly once.

### Creating the report

`src/core/bip/publish.ts` does this, and only when the user selects **Create Report…**. It is the only time that SQL Sight writes to the tenant.

```mermaid
flowchart TD
  start["The user selects a location"] --> how{"Sign-in method"}
  how -- "Basic Auth" --> folder["createFolder"]
  folder --> add["uploadObject:<br>data model, then report"]
  add -- "already exists" --> del["deleteObject, then<br>uploadObject again"]
  how -- "SSO" --> page["Read the catalog page:<br>upload code and My Folders path"]
  page --> put["Upload with overwrite:<br>data model, then report"]
  add --> test["Run SELECT 1 with the report"]
  del --> test
  put --> test
  test --> form["The path goes into the form.<br>Save keeps it."]
```

| | Basic Auth | SSO |
|---|---|---|
| Address | `/xmlpserver/services/v2/CatalogService` | `/xmlpserver/servlet/catalog` and `/xmlpserver/servlet/res` |
| Documented by Oracle | Yes | No. It is what BI Publisher's own catalog page uses, so a new release can change it. |
| The folder | `createFolder`. An error is ignored here, because the folder can exist. The upload shows if it is good. | The upload makes it |
| An object that exists | Deleted, then added | Overwritten |

- **Only two paths are ever written or deleted:** the data model and the report in the `SQL Sight` folder. The window sends only "My Folders" or "Custom". The shell makes the path.
- **A delete can take effect late.** BI Publisher can accept it and then still say that the object exists. SQL Sight waits and tries the upload again, for about 20 seconds.
- **The WSDL is right about names.** The field of `deleteObject` is `objectAbsolutePath`. Oracle's guide has a different name, and the service refuses it.
- **Status 200 is not always success.** The SSO upload can answer 200 with an `<error>` inside. That is one reason for the test run at the end.
- **The upload code of the catalog page** protects BI Publisher against forged requests. It is never logged. The user name in a My Folders path is hidden in the log.

A change to the data model or the report needs a new version in their names (`_v2` now), so that an update does not change a report that other users have.

### Facts that the parser depends on

- The first element in `ROWSET` can be a copy of the parameter (`QUERY1`). The parser skips it.
- Two columns can have the same name. The parser reads columns by position, not by name.
- There are no column types. Dates come as ISO text with a time offset.
- An empty date comes as the text `null`. The parser treats it as empty only in a column of dates.
- With no rows, there are also no column names.
- A database error comes as a SOAP fault with HTTP 500. With SSO, it comes as the `SQLSIGHT_ERROR` row. If the report does not return that row, SQL Sight looks for the error in the web page that comes instead of the data. It shows only the text from `ORA-` on.

The row limit must not be added with a subquery around the user's SQL. That approach fails with `ORA-00918` when two columns have the same name.

## Security design

**The window has few rights.** It runs with context isolation and a sandbox, with no Node access and a strict content security policy. It names environments and results by ID, and the shell looks up the rest. The shell answers only the page of the app in the top frame.

**`SELECT` only.** Two things protect the data: the validator in the app, and the report, which can only open a query. Neither one stops a `SELECT` that calls a function with side effects. The rights of the database account are the last limit.

**One action writes to the tenant:** [Create Report](#creating-the-report), after a question that names the environment, the tenant and the folder.

**Data stays off the disk.**

| Data | Where it is |
|---|---|
| Results | Memory only. An export writes a file. |
| Passwords | Windows Credential Manager, by environment ID |
| SSO cookies | Memory only, in a separate browser session for each environment |
| Query text | `autosave` and `history.db`. Deleted history is also overwritten in the file. |
| Table and column names | `metadata` |
| Diagnostic log | Only when it is on. No queries, rows, passwords or tokens. |

**The network** is HTTPS with certificate checks always on. Plain HTTP to this computer is possible only in the unit tests. Queries and results go to the tenant only. There are two exceptions for other traffic:

- **The organization's login service.** During a browser sign-in (SSO), the tenant sends the user to it. The sign-in window then opens the pages of that service.
- **The update check.** It starts with a click, and reads GitHub's public list of releases.

**The program file:** the app is in `app.asar`, which the program checks at each start. The Electron fuses for `RunAsNode`, `NODE_OPTIONS` and inspect are off.

## Text is never lost

- Unsaved text goes to `autosave` one second after an edit. The original file changes only on Save.
- Each JSON file is written to a temporary file, synced, then renamed. `session.json` has up to 5 older copies.
- When the window closes, the shell waits until all text is saved (`src/shell/closeGuard.ts`). If a save fails, the user decides.
- Beside each copy of a file's edits is the date and size of the original. If the file has changed since then, the user decides.

## Themes

| File | What it does |
|---|---|
| `src/core/themes/theme.ts` | The built-in themes, the names of all colors, and the rules for a theme that extends another |
| `src/core/themes/themeFile.ts` | Reads and checks a theme file. It also makes `example.json` and `theme.schema.json` from the same names. |
| `src/shell/themeStore.ts` | Lists and deletes the files in `config\themes` |
| `src/ui/logic/themeCss.ts`, `fluentTheme.ts`, `editorTheme.ts` | Turn one theme into CSS variables, a Fluent theme and a Monaco theme |

- **A theme file holds data only:** an ID, a name, a built-in theme to start from, and hex colors. An unknown field or a bad color refuses the whole file, and the window shows the reason.
- **The window names a theme by ID,** never by path. The shell deletes only a theme that its own list accepts, so never the example, the schema or a file with a mistake.
- **The folder is watched only while Settings > General is open.** The message about a change carries no data; the window then asks for the list again.
- **Some colors are fixed for each base** (light, dark, high contrast): the DEV, TEST and PROD badges, the Prod red and the edge of fields. A theme cannot hide that a tab is on Prod.
- **Contrast is tested.** Unit tests check the color pairs of each built-in theme (4.5:1 for text, 3:1 for shapes), and axe checks each one in the running app. A custom theme with weak colors is allowed, with a warning.

To add a built-in theme, add it to `BUILT_IN_THEMES`, to the list in `tests/app/axe.test.ts`, and to the table in the user guide.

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
| React, Fluent UI | Screens, dialogs and menus. Only the Fluent packages that the window imports are installed, not `@fluentui/react-components`. |
| Monaco Editor | The SQL editor |
| `@tanstack/react-virtual` | A fast grid for large results |
| `saxes` | The XML parser. It refuses DTDs. |
| `sql-formatter` | Format. SQL Sight then checks that no word of the query changed. |
| `fflate` | The zip container of XLSX files |
| `@napi-rs/keyring` | Windows Credential Manager |

The history uses the SQLite that is built into Node.

`overrides` in `package.json` selects the versions of two indirect packages: `dompurify` (used by Monaco) and `glob` (used by `@electron/asar`, only to package the app). Remove an override when the package that needs it asks for that version itself.

## Tests

| Command | What runs |
|---|---|
| `npm test` | All unit tests |
| `npm run test:app` | All tests of the running app. Windows only; app windows open. |
| `npm run test:group` | Nothing: it lists the groups |
| `npm run test:group -- editor` | The tests of one or more groups, and always `common`. Add `--unit` to leave out the app tests. |

`tests/groups.json` puts each test file in one group, and a unit test fails when a file is missing from it. `connections` also runs `query`. `common` tests the code that all groups use, so after a change to that code, run everything. Also run everything before a merge or a release: a change in one area can break another.

## Release

1. Set the version in `package.json` and `package-lock.json`, and update `CHANGELOG.md`.
2. Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run test:app`.
3. Run `npm run package`, then `npm run installer`. The files are in `release/`.
4. Start the packaged app once to confirm that it works.
5. Create a GitHub release with the zip, the setup program and the `SHA256SUMS` file.

The setup program also works without windows: `/VERYSILENT`, `/DIR="<folder>"` and `/MODE=portable`. The uninstaller keeps the data, unless it gets `/DELETEDATA`. `/DATADIR="<folder>"` names a different data folder.
