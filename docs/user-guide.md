# User guide

This guide is for users who write queries with SQL Sight. The [README](../README.md) covers installation, and [Set up BI Publisher](bi-publisher-setup.md) covers the BI Publisher report.

**In this guide**

- [The window](#the-window)
- [Environments](#environments)
- [Write a query](#write-a-query)
- [Run a query](#run-a-query)
- [Work with results](#work-with-results)
- [Tables and views](#tables-and-views)
- [Tabs, files and autosave](#tabs-files-and-autosave)
- [Query history](#query-history)
- [Ask AI](#ask-ai)
- [Settings](#settings)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Data location](#data-location)
- [Update or remove SQL Sight](#update-or-remove-sql-sight)
- [Troubleshooting](#troubleshooting)

All screenshots show fabricated data.

## The window

![The main window](images/main-window.png)

| Area | Purpose |
|---|---|
| Menus (top) | All commands. |
| Side bar (far left) | Three icons: Code, Tables and Views, and Settings (at the bottom). |
| Side panel | Open documents, tables, pinned folders and recent files. The arrow at the top hides it. |
| Toolbars | The most common commands. **View > Toolbar** hides the upper toolbar. |
| Editor | The query. |
| Results and History | The result of the last run, and the past queries of the current tab. |
| Status bar (bottom) | The environment, the autosave state, and the cursor position. |

To resize an area, drag the line at its edge.

**Help > User Guide** and **Help > BI Publisher Setup** open the guides on GitHub in the default browser.

## Environments

An environment is one tenant with one sign-in. Each tab has its own environment, so Dev and Prod can be open at the same time.

![The form for an environment](images/settings-environment.png)

**Add an environment:** open **Settings > Environments** and select **+ Add**. Complete the form, then select **Save and test connection**. A message at the bottom right shows whether the connection works. The [BI Publisher guide](bi-publisher-setup.md#step-7-connect-sql-sight) explains each field.

**If the tenant has no report yet,** select **Create Report…** beside the report path. SQL Sight adds its data model and report to My Folders or to Custom, and fills in the path. Select **Save** to keep it. See [Let SQL Sight create the report](bi-publisher-setup.md#let-sql-sight-create-the-report).

**Sign-in methods:**

- **Basic Auth** and **Basic Auth (legacy).** Both use a user name and password. They call different BI Publisher services. Use **Basic Auth** for a new environment. **Basic Auth (legacy)** is for a tenant that refuses it, and will be removed in a later version. It cannot create the report. SQL Sight stores the password in Windows Credential Manager. If the server in the tenant address changes, SQL Sight deletes the saved password, so that it is never sent to a different server.
- **Browser sign-in (SSO).** SQL Sight asks the user to sign in when a query runs and there is no sign-in, or when the sign-in has ended. Select **Sign in and run**: the organization's login page opens in a separate window, and then the query runs. SQL Sight never opens this window without asking. The sign-in is kept in memory only, so users must sign in again after a restart.

**Duplicate or delete an environment:** right-click it in the list. **Delete all environments…** also deletes all passwords that SQL Sight saved, including those of other copies on the same computer.

### Prod is always marked

![A tab on a Prod environment](images/prod-tab.png)

On a Prod tab, the badge, the line above the toolbar, and the Run button are red, and the button reads **Run on PROD**. SQL Sight does not ask for confirmation before a run, because it runs only `SELECT` statements.

## Write a query

SQL Sight runs `SELECT` statements, including those that start with `WITH`. A tab can have several statements, with a semicolon after each one. SQL Sight runs [one at a time](#run-a-query).

| Task | How |
|---|---|
| Complete a table or column name | Start typing, and a list opens. After an alias and a dot, the list shows the columns of that table. The [names must be downloaded](#get-the-names) first. |
| Format the query | Select **Format** (Shift+Alt+F). When text is selected, only that text is formatted. The rules are in **Settings > Editor**. |
| Create an `IN` list | Copy the values, for example a column in Excel, then select **Paste as IN List**. SQL Sight adds the quotes and removes repeated values. |
| Replace `*` with the column names | Select **Expand \***. |
| Change the text size | Press Ctrl++ or Ctrl+-. |

### Find, replace and mark

![The card for Find, Replace and Mark](images/find-replace-mark.png)

Press Ctrl+F, Ctrl+H or Ctrl+M. All three share one movable card. F3 goes to the next match, even when the card is closed. **Mark** highlights all matches in a color that remains after the card is closed.

### Bind variables

A bind variable, written as `:name`, stands for a value that changes. When the query runs, SQL Sight asks for each value.

![The window that asks for bind values](images/bind-values.png)

Choose the type of each value: Text, Number, Date (`YYYY-MM-DD`), Timestamp (`YYYY-MM-DD HH:MM:SS`) or NULL. SQL Sight checks each value and adds the quotes, so quotes must not be typed in the query or in the field.

## Run a query

Press **F5** or **Ctrl+Enter**. SQL Sight runs one statement:

| In the editor | What runs |
|---|---|
| Nothing is selected | The statement at the cursor. Between two statements, it is the one above. |
| Text is selected | Exactly the selected text. If it has several statements, only the first one. |

When a tab has more than one statement, the results show which one ran, for example **Statement 2 of 3**.

A statement ends at a semicolon. Without semicolons, a new `SELECT` or `WITH` also starts a new statement, unless it belongs to the query before it, as after `UNION`. A blank line does not end a statement.

**Stop** ends the wait, although the database may continue for a short time.

**Row limit and timeout.** Both apply to every run. The defaults are 50 rows and 60 seconds.

- For the next run only: select **Row Limit** or **Timeout** above the editor.
- For all runs: change them in **Settings > Editor**. The maximum values are 1,000,000 rows and 3,600 seconds.

SQL Sight displays a notice when the row limit cuts the result.

**Long queries.** A query can have up to 200,000 bytes. Above 24 KB, this needs a report that [can take long queries](bi-publisher-setup.md#limits).

**Errors.** When the database refuses a query, SQL Sight shows the Oracle error, for example `ORA-00942: table or view does not exist`.

## Work with results

| Task | How |
|---|---|
| Sort | Select a column name. |
| Filter | Type in **Filter rows**. The filter applies to the rows already returned, and does not run the query again. |
| View one row with all its columns | Select **Single-row view**. |
| Copy a cell | Select it and press Ctrl+C. |
| Copy all visible rows | Select **Copy**. The rows can be pasted into Excel. |
| Change the width of a column | Drag the edge of its name, or press Alt+Left and Alt+Right. |

The label beside **Results** shows the environment that the rows came from.

### Export

Select **Export CSV** or **Export XLSX**. When a filter is active, these buttons export only the visible rows, and a separate button exports all rows.

- The file name includes the environment type and the date, for example `active_workers_PROD_20270115.csv`.
- XLSX keeps numbers as numbers and dates as dates.
- An XLSX file from Prod has an extra sheet that states where the data came from.
- SQL Sight neutralizes values that Excel could interpret as formulas, so that they cannot run.

> [!CAUTION]
> An exported file can contain personal data. SQL Sight does not protect or delete exported files. Users should store them securely and delete them when they are no longer needed.

## Tables and views

Open this page with the second icon in the side bar, or with **Query > Browse Tables / Views…**.

### Get the names

This step is completed once for each environment. SQL Sight then uses the names for the lists and for autocomplete.

![The page that gets the names](images/tables-update.png)

1. Select **Update Names**, and choose the environment at the top right.
2. Select **Update** for one application, or **Update all**. The update can take several minutes, and work can continue in the meantime.

The prefixes determine which names are downloaded. To include custom tables, add their prefix to the list and select **Save prefixes**. SQL Sight downloads only names, never rows.

### Browse

![The page with tables and their columns](images/tables-browse.png)

Select a table to view its columns, types, and primary key.

- **Preview data** opens a new tab and runs `SELECT *` with the current row limit.
- **Copy SELECT** copies a query with all columns.

In the side panel, select a table to insert its name into the query. Double-click the table for a `SELECT *` query, or right-click it for all commands.

## Tabs, files and autosave

**SQL Sight saves text continuously** in its own folder. An opened file changes only when the user selects **Save**.

| Event | What happens |
|---|---|
| SQL Sight closes with Untitled tabs open | The tabs are restored at the next start. |
| SQL Sight closes while an opened file has unsaved changes | SQL Sight asks what to do, as shown below. |
| A tab with unsaved changes is closed | SQL Sight offers Save, Don't save, or Cancel. **Don't save** deletes the changes. |
| SQL Sight or Windows stops unexpectedly | The text is restored. Up to the last second of typing can be lost. |
| Another program changes an open file | A message offers a choice: reload the file, or keep the version in SQL Sight. |

![The question when a file has changes](images/save-question.png)

With **Exit without saving**, the file does not change, and the unsaved changes are restored at the next start.

A dot beside a tab name indicates changes that are not saved to a file.

SQL Sight opens `.sql` and `.txt` files in UTF-8 or UTF-16, up to 5 MB. For quick access to its files, a folder can be pinned with **Pin a folder** in the side panel.

## Query history

![The history of a tab](images/history.png)

The **History** tab shows the past queries of the current tab. Select one to open it in a new tab.

When a tab is closed, SQL Sight deletes its history. The history contains the query text, the environment, the time, and the number of rows. It never contains results. The limits can be changed, or history turned off, in **Settings > General**.

## Ask AI

**Ask AI** creates a question from the selected text, or from the statement at the cursor, and opens an AI assistant in the default browser.

![The question before it is sent](images/ask-ai.png)

- **The question contains:** the query, the last error code, and the column names of the tables in the query.
- **SQL Sight never adds:** results, passwords, tenant addresses, user names, or environment names.

Users should review the question before continuing, because the query itself can contain a real name or number, and the question remains in the browser history. If the question is too long for a web address, SQL Sight copies it to the clipboard so that it can be pasted into the assistant.

The assistant is selected in **Settings > Ask AI**. SQL Sight does not store AI keys.

![The settings for Ask AI](images/settings-ask-ai.png)

## Settings

Open the settings with the icon at the bottom left, or with **File > Settings**. Select **Save changes** to apply any changes.

| Page | Contents |
|---|---|
| General | Theme, size of the interface, the environment of a new tab, and query history |
| Environments | Tenants and sign-in methods |
| Data and Diagnostics | File locations, and the switch for the diagnostic log |
| Editor | Font, Tab key, row limit, timeout, and the rules for Format |
| Ask AI | The assistant that opens |

### Theme and size

![General settings](images/settings-general.png)

Select a theme card to see it at once, then select **Save changes** to keep it. Without saving, the previous theme returns when the page is closed.

| Theme | Look |
|---|---|
| System | Light or Dark, the same as Windows. This is the theme on first start. |
| Light, Dark | The standard looks |
| High Contrast | Black, with yellow buttons and cyan links |
| Argon, Bromine, Iodine | Light themes in indigo, plum and teal |
| Krypton, Sodium | Dark themes in green and amber |

The DEV, TEST and PROD badges and the red of Prod are the same in every light theme and in every dark theme. No theme can change them.

**Interface size** enlarges the whole interface, up to 200%. When space is limited, some commands move to a **More** menu.

![The Dark theme](images/dark-theme.png)

### Custom themes

A custom theme is a small JSON file. It starts from a built-in theme and lists only the colors that differ.

1. Select **Open Themes Folder**.
2. Copy `example.json` and name the copy after its `id`, for example `midnight.json`.
3. Change `id`, `name`, `extends` and the colors.
4. Save the file. While **Settings > General** is open, the theme appears at once, under **Custom Themes**. If the theme is already chosen, each change to the file shows at once.

```json
{
  "$schema": "./theme.schema.json",
  "schemaVersion": 2,
  "id": "midnight",
  "name": "Midnight",
  "extends": "dark",
  "colors": { "accent": "#7AA2F7" },
  "editor": { "background": "#1A1B26", "keyword": "#BB9AF7" }
}
```

To delete a custom theme, right-click its card and select **Delete…**, or choose the card and press **Delete**. SQL Sight asks first, then deletes the file. This cannot be undone. If the theme was in use, SQL Sight goes back to System.

`example.json` names every color. A code editor that reads `theme.schema.json` can suggest the names and mark mistakes. A file with a mistake is listed on the page with the reason. If a theme has colors that are difficult to read, the page names them.

### Editor

![Editor settings](images/settings-editor.png)

**Tab key adds** sets what the Tab key inserts: a tab character, or 2, 3 or 4 spaces.

## Keyboard shortcuts

SQL Sight can be used entirely with the keyboard. In the editor, the Tab key inserts a tab or spaces. To leave the editor, press **F6**.

### Editor

| Keys | What they do |
|---|---|
| F5 or Ctrl+Enter | Run the selected text, or the statement at the cursor |
| Shift+Alt+F | Format the query or the selection (in the editor) |
| Ctrl+F | Find |
| Ctrl+H | Replace |
| Ctrl+M | Mark |
| F3 and Shift+F3 | Go to the next or previous match |
| Ctrl++ and Ctrl+- | Make the text of the editor larger or smaller |

### Results

| Keys | What they do |
|---|---|
| Arrow keys | Go to a different cell. From the first row, Up goes to the column names |
| Enter | On a column name: sort by that column |
| Page Up and Page Down | Move one page of rows |
| Home and End | Go to the first or last column. With Ctrl: also the first or last row |
| Ctrl+C | Copy the cell |
| Alt+Left and Alt+Right | Make the column narrower or wider |
| Shift+Tab | Go to the filter, Copy and Export buttons |

### Window management

| Keys | What they do |
|---|---|
| F6 | Go to the next area: side panel, query toolbar, editor, results, status bar |
| Shift+F6 | Go to the previous area |
| Tab | In the editor: indent. In all other areas: go to the next control |
| Arrow keys | Go to the next tab or list item. In the list of tables, Right shows the columns |
| Shift+F10 | Open the menu of a table or an environment |
| Alt | Go to the menus. Then type the underlined letter of a menu, and of a command |
| Alt+F, Alt+E, Alt+V, Alt+Q, Alt+H | Open the File, Edit, View, Query or Help menu |
| Escape | Close a menu, a dialog or Find |
| Ctrl+N | New tab |
| Ctrl+O | Open a file |
| Ctrl+S | Save |
| Ctrl+Shift+S | Save as |
| Ctrl+Alt+S | Save all |
| Ctrl+Tab and Ctrl+Shift+Tab | Go to the next or previous tab |
| Ctrl+W | Close the tab |
| Ctrl+Shift+W | Close all tabs |
| Ctrl+Shift+Page Up and Page Down | Move the tab to the left or right |

## Data location

**Settings > Data and Diagnostics** shows each folder.

![Data and Diagnostics](images/settings-data.png)

SQL Sight uses the first of these locations that it finds:

1. The folder in the `--data-dir` option, when SQL Sight is started with that option.
2. The folder in the `SQLSIGHT_DATA_DIR` environment variable.
3. A folder named `data` next to `SQLSight.exe`. This is **portable mode**.
4. `%LOCALAPPDATA%\SQLSight`.

The `README.txt` in the data folder explains each file. To back up the data, close SQL Sight and copy the folder. The folder does not contain passwords.

## Update or remove SQL Sight

**Check for a new version:** select **Help > About…**, then **Check for updates**. SQL Sight only reports whether a new version exists. Users download and install it themselves.

**Update:**

- *Setup program:* run the new setup program. Settings and text are kept.
- *Zip:* extract the new version to a new folder. Close SQL Sight. Then replace the `data` folder in the new folder with the `data` folder from the previous version.

**Remove:**

- *Setup program:* use **Installed apps** in Windows. The uninstaller asks whether to delete the data. By default, the data is kept.
- *Zip:* first use **Settings > Environments > Delete all environments…**, which deletes the saved passwords. Then delete the folder.

## Troubleshooting

| Problem | Solution |
|---|---|
| Windows shows a warning at the first start | SQL Sight is not code-signed. See [Download](../README.md#1-download). |
| The connection test fails | See the table in [Set up BI Publisher](bi-publisher-setup.md#troubleshooting). |
| "Only SELECT statements…", with **Selected text** above the message | Only a part of the query is selected. Select the full statement, or clear the selection, and run again. |
| "Only SELECT statements are allowed" | SQL Sight does not run PL/SQL or statements that change data. |
| The query stops at the timeout | Simplify the query, or increase **Timeout** above the editor. |
| The result is too large | Select fewer columns or lower the row limit. |
| Autocomplete shows no tables | [Get the names](#get-the-names) for the environment. |
| "SQL Sight removed its copy of this result" | Run the query again, then export. SQL Sight keeps results in memory only up to a limit. |
| Any other problem | Turn on the diagnostic log in **Settings > Data and Diagnostics**, and repeat the steps. Review the log before sharing it, because it contains the tenant address. |
