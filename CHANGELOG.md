# Changelog

## Unreleased

- Browser sign-in (SSO) now runs queries. SQL Sight opens the report at its own address with the browser sign-in, because the service it used before accepts only a user name and password.
  - SQL Sight can create its data model and report in BI Publisher, in a folder named SQL Sight, in My Folders or under Custom. It asks first, and overwrites only its own two objects.
  - The new data model passes on Oracle errors, also with SSO.
  - With SSO, in case of timeouts, SQL Sight checks the access when running the query and prompts the user to sign-in if required. 
- Queries can have up to 200,000 bytes (before: 23,900). This needs a report that SQL Sight created, or the new data model.
- Three sign-in methods are now supported.
  - Basic Auth,
  - Browser sign-in (SSO) and
  - Basic Auth (legacy) - Intended to support users on 0.5.0 version of the release. If there are any existing environments with a user name and password use the legacy one.
- The page for environments has a clearer layout, and messages are wider.
- The application now supports auto-deploying the helper report, removing a key manual step from the application setup process. The report can be located in both, My Folders/ or under Shared Folders/Custom/.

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
