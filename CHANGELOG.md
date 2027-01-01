# Changelog

## Unreleased

- Eight built-in themes: Light, Dark, High Contrast, Argon, Bromine, Iodine, Krypton and Sodium. They are shown as cards. **System** follows Windows, and is the theme on first start.
- A custom theme file starts from a built-in theme (`extends`), lists only the colors that differ, and can also set the colors of the SQL editor.
- A new or changed theme file appears while **Settings > General** is open, and a file with a mistake is listed with the reason. The themes folder has a schema for code editors.
- A custom theme can be deleted from its card, with a right-click or the Delete key. This deletes its file.
- Buttons change color under the pointer.
- Tabs are flat, with a line under the open one.
- In the editor, `AND`, `OR`, `IN` and other word operators have the color of keywords.
- In High Contrast, the line above the toolbar of a Prod tab is red, as in the other themes.
- Run uses the selected text, or the statement at the cursor. A tab can have several statements, and the results show which one ran. A semicolon after a statement is no longer a problem.
- Ask AI asks about that statement only, and not about the full tab.
- Create Report checks the name of the personal folder before it writes, so it cannot write outside its own folder.
- Create Report asks the user to sign in again when BI Publisher answers with a login page. Before, this could look like a success.
- Create Report sends nothing more after Cancel, also while it waits for BI Publisher to delete an old file.
- With SSO, two queries at the same time no longer get each other's error message.
- Signing out, or removing an environment, while the sign-in window is open no longer brings the session back.
- With SSO, a tenant address with its own port works.
- A frame inside a login page that goes to an address that is not allowed is stopped, and the sign-in goes on.
- The diagnostic log leaves out more: a user name in an address or a catalog path, and a session code in a path.
- The data model and the report have a new version, `SQLSight_DM_v2` and `SQLSight_Report_v2`. After an error, the data model closes what it opened in the database. The output of the report cannot be made public.
- Create Report shows a warning about access when the location is Custom.
- A user name with a colon is refused, because Basic Auth cannot send it.
- A report path with `..`, an empty part or a backslash is refused with each sign-in method.
- The browser engine is newer: Electron 45.8.3.
- SQL Sight is built from fewer packages: 45 that it did not use are gone.

## 0.5.1

- Browser sign-in (SSO) now runs queries. SQL Sight opens the report at its own address with the browser sign-in, because the service it used before accepts only a user name and password.
  - If the sign-in has ended, SQL Sight asks the user to sign in when a query runs, and then runs the query.
- SQL Sight can create its data model and report in BI Publisher, which removes a manual step from the setup. They go in a folder named SQL Sight, in My Folders or under Shared Folders/Custom. SQL Sight asks first, and overwrites only its own two objects.
- The new data model passes on Oracle errors, also with SSO.
- Queries can have up to 200,000 bytes (before: 23,900). This needs a report that SQL Sight created, or the new data model.
- Three sign-in methods are now supported.
  - Basic Auth
  - Browser sign-in (SSO)
  - Basic Auth (legacy)
- The page for environments has a clearer layout, and messages are wider.

## 0.5.0

The first release.

**Connect**

- Environments for Dev, Test and Prod, each with its own sign-in: user name and password, or browser sign-in (SSO).
- One BI Publisher report runs all queries. A guide tells how to make it.
- Prod is always marked in red, and exports from Prod have the word in their name.

**Write and run**

- An SQL editor with tabs, autocomplete, Format, bind variables, and Find, Replace and Mark.
- Paste as IN List and Expand * to columns.
- `SELECT` only. A row limit and a timeout for each run.
- A page with the tables, views and columns of the tenant.

**Results**

- A grid with sort, filter, copy and a single-row view.
- Export to CSV and XLSX, with protection against formulas.

**Your work**

- Unsaved text is saved all the time and comes back after a restart.
- When you close SQL Sight, it asks about files with changes.
- Query history for each tab. It is deleted when the tab closes.
- Ask AI opens the assistant of your choice in your browser. You see the question first.

**The app**

- Four themes, your own themes, and an interface size up to 200%.
- Full use with the keyboard.
- **Help > User Guide** and **Help > BI Publisher Setup** open the guides on GitHub in the default browser.
- A setup program and a portable zip.
