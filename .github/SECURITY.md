# Security

## Reporting a security issue

Security issues should not be reported in a public issue. Use **Report a vulnerability** on the Security tab of this repository instead. Only the maintainers can read these reports.

A report should include:

- The SQL Sight version (**Help > About…**).
- The steps taken, and the result.
- What an attacker could do with the issue.

Reports must not contain tenant addresses, user names, passwords, or real query results. Use fabricated data instead.

## Supported versions

Only the latest release receives security fixes. SQL Sight never updates itself. To look for a new version, select **Check for updates** in the About box.

## How SQL Sight protects data

- It runs only `SELECT` statements.
- It writes to the tenant in one case only: when a user selects **Create Report…**. It then adds or overwrites its own data model and report, in a folder named `SQL Sight`.
- It stores passwords only in Windows Credential Manager, and keeps SSO sign-ins only in memory.
- It writes results to disk only when a user exports them.
- It connects only to the configured tenant, over HTTPS, with two exceptions. During browser sign-in (SSO), the sign-in window also opens the organization's own login service. **Check for updates** contacts GitHub, only when a user selects it.
- It sends no usage data and no crash reports.
- It checks its own code file (`resources\app.asar`) at each start.

[How SQL Sight is built](../docs/architecture.md#security-design) contains the details.

## What users must protect

- **The BI Publisher report.** It accepts any `SELECT` statement from anyone with permission to run it, including outside SQL Sight. Access should be restricted accordingly, especially for a report under **Custom**, which other users can find. See [step 5 of the setup](../docs/bi-publisher-setup.md#step-5-give-access).
- **The Windows account.** Other programs that run under the same account can read the passwords in Credential Manager.
- **Exported files.** They can contain personal data, and SQL Sight does not encrypt them.
- **Query text.** Autosave and history keep the text of queries on the computer. The text can contain a real name or number.
- **The download.** The program is not code-signed. Its SHA-256 checksum should be compared with the value on the Releases page: `Get-FileHash <file>`. The check of the code file at each start does not protect against someone who can replace the entire program.
