# SQL Sight

[![Latest Release](https://img.shields.io/github/v/release/rydrg/sql-sight)](https://github.com/rydrg/sql-sight/releases)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Platform: Windows](https://img.shields.io/badge/Platform-Windows_10%2F11-0078D6.svg)](#getting-started)

A free, open-source Windows application that runs SQL on Oracle Fusion Cloud.

Often, running a query against the BI Publisher data model requires users to spin up a new data model, or update an existing data model. SQL Sight mitigates this by sending a query to a single BI Publisher data model that's configured once for each tenant. SQL Sight can create that data model itself. Users write a query, press **F5**, and view the results in a grid.

![SQL Sight with a query and its result](docs/images/main-window.png)

<sub>Screenshots contain fabricated data. Additionally, this application was built using AI. Please review the code accordingly.</sub>

## What it does

- **Runs `SELECT` only.** SQL Sight refuses every statement that can modify data before sending anything to the tenant.
- **Sets up BI Publisher.** SQL Sight can add its data model and report to a tenant, in My Folders or under Custom.
- **Signs in with a password or the browser.** Basic Auth and browser sign-in (SSO) are supported.
- **Shows Oracle errors.** A query that fails shows the `ORA-` error, with both sign-in methods.
- **Works with multiple tenants.** Each tab maintains its own environment (Dev or Prod). Prod environments are always marked in red.
- **Assists with query writing.** Includes tabs, autocomplete, Format, bind variables, Find and Replace, Paste as IN List, and Expand `*` to columns.
- **Displays tables and columns.** Users can search the tables and views of a tenant and preview them with a single click.
- **Displays and exports results.** Results can be sorted, filtered, copied, and exported to CSV or XLSX.
- **Has themes.** Eight built-in themes, a System theme that follows Windows, and custom themes from a small JSON file.
- **Preserves unsaved text.** Unsaved tabs are restored automatically after a restart or crash.
- **Keeps data private.** Query results are never saved to disk, passwords are stored exclusively in Windows Credential Manager, and no usage data is transmitted.

## Getting started

**Requirements:** Windows 10 or 11 (64-bit), an Oracle Fusion account, and the BI Publisher proxy report. SQL Sight can create the report for a user who has permission to create data models (usually the BI Author role).

### 1. Download

Download one of the following files from the [Releases page](https://github.com/rydrg/sql-sight/releases):

| File | When to use |
|---|---|
| `SQLSight-<version>-setup.exe` | For a standard installation with a Start menu entry. Requires no administrator rights. |
| `SQLSight-<version>-win-x64.zip` | For running from a folder without installation. Settings and data stay in the `data` folder next to `SQLSight.exe` (portable mode). |

SQL Sight is not code-signed, so Windows may display a warning on first launch. To verify the download, compare its checksum against the value in the `SHA256SUMS` file on the Releases page:

```powershell
Get-FileHash .\SQLSight-<version>-setup.exe
```

If the checksum matches, select **More info**, then **Run anyway**. If an organization blocks unsigned programs, contact the IT department.

### 2. Add a tenant

Open **Settings > Environments**, select **+ Add**, and complete the form.

### 3. Connect the BI Publisher report

- **If the tenant has no report yet:** select **Create Report…**, choose a location, and select **Create**. Then select **Save**.
- **If the report exists:** enter its path, and select **Save and test connection**.

The [Set up BI Publisher](docs/bi-publisher-setup.md) guide explains the permissions, and how to create the report by hand.

### 4. Run a query

Select an environment above the editor, enter a query, and press **F5**.

The [user guide](docs/user-guide.md) covers all additional features.

## Privacy and safety

- SQL Sight sends queries only to the configured tenant. During browser sign-in (SSO), the sign-in window also opens the organization's own login service. When a user selects **Check for updates**, SQL Sight asks GitHub for the list of releases. This never occurs automatically.
- SQL Sight does not change data in the tenant. It adds its own data model and report to BI Publisher only when a user selects **Create Report…**.
- Results are written to disk only when explicitly exported by the user.
- **Ask AI** opens the default browser with the query, the last error code, and relevant column names. It never includes row results. Users can review and edit the prompt before submitting it.
- The BI Publisher report accepts any `SELECT` statement from anyone with permission to run it, including outside SQL Sight. Access to the report should be restricted accordingly.

See [SECURITY.md](.github/SECURITY.md) for additional details and instructions on reporting security issues.

## Known limits

- Users are encouraged to test browser sign-in (SSO) and share feedback in [Issues](https://github.com/rydrg/sql-sight/issues).
- Creating the folder and report with SSO depends on how Oracle implements its catalog page. A future Oracle release could break it.
- SQL Sight does not support corporate proxies that require separate proxy authentication credentials.
- A result set is limited to approximately 64 MB of report data. For larger results, select fewer columns or rows.
- When a query returns zero rows, SQL Sight cannot display column names because BI Publisher does not return them.
- SQL Sight runs one statement at a time: the selected text, or the statement at the cursor.
- Windows only.

## Building from source

Building requires Windows, [Node.js](https://nodejs.org) 26 (LTS), and npm.

```powershell
npm ci
npm run package
```

The packaged application is output to the `release` folder. To build the installer as well, install [Inno Setup 6](https://jrsoftware.org/isinfo.php) and run `npm run installer`.

Before modifying code, review [How SQL Sight is built](docs/architecture.md) and [AGENTS.md](AGENTS.md), which document the project rules and all build commands.

## Feedback and contributing

To report a bug or request a feature, open an issue on the [Issues page](https://github.com/rydrg/sql-sight/issues).

Pull requests are welcome. Contributors should review [docs/architecture.md](docs/architecture.md) and [AGENTS.md](AGENTS.md) before making changes.

## License and attribution

SQL Sight is free to use, modify, and share under the [Apache License 2.0](LICENSE).

**Attribution is required.** If a fork, modified version, or copy of SQL Sight is distributed, the license requires the distributor to:

- Include a copy of the [LICENSE](LICENSE).
- Retain the copyright and attribution notices, and include the text of the [NOTICE](NOTICE) file naming this project as the source.
- Clearly state which files were changed.

A link back to this project in the README of any fork is also appreciated.

The packaged application includes the licenses of all third-party software in `THIRD-PARTY-NOTICES.txt`.

## Disclaimer

SQL Sight is provided **"as is"**, without warranties of any kind, and is used at the user's own risk. To the extent permitted by law, the author and contributors are not liable for any damage, loss of data, or other issue arising from its use. Sections 7 and 8 of the [license](LICENSE) contain the full terms.

Users are responsible for having authorization to use SQL Sight with an Oracle Fusion tenant and for protecting any data that is read or exported.

SQL Sight is an independent project. It is not made or approved by Oracle. Oracle and Fusion are trademarks of Oracle and its affiliates.