# Changelog

## Unreleased

- Browser sign-in (SSO) now runs queries. SQL Sight opens the report at its own address with the browser sign-in, because the service it used before accepts only a user name and password.
- SQL Sight can create its data model and report in BI Publisher, in a folder named SQL Sight, in My Folders or under Custom. It asks first, and overwrites only its own two objects.
- The new data model passes on Oracle errors, also with SSO.
- Queries can have up to 200,000 bytes (before: 23,900). This needs a report that SQL Sight created, or the new data model.
- An Oracle error is shown without the Java text before it.
- Three sign-in methods: Basic Auth, Browser sign-in (SSO) and Basic Auth (legacy). Existing environments with a user name and password use the legacy one.
- A report in My Folders works. Start its path with `/~` and the user name. SQL Sight keeps that name out of the diagnostic log.
- With SSO, SQL Sight asks the user to sign in only when a query runs and it is necessary, and then runs the query. The sign-in button in the toolbar is gone.
- With SSO, a wrong query, a report without access and an ended sign-in have different messages.
- When a query fails or stops, only its message is shown. The rows of the query before it no longer stay on the screen.
- Closing the sign-in window early keeps a sign-in that still works.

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
