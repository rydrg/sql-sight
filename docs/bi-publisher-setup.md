# Set up BI Publisher

SQL Sight does not connect to the database directly. It sends each query to a single report in Oracle BI Publisher, and the report runs it. This setup is completed once for each tenant (Dev, Test, or Prod).

The setup consists of two objects, both created manually:

| Object | Name in this guide | What it does |
|---|---|---|
| Data model | `SQLSight_DM` | Receives the query as one parameter and runs it. |
| Report | `SQLSight_Report` | Gives SQL Sight an address to call. It has no layout. |

The setup takes about 15 minutes. Button names can vary slightly between Oracle Fusion releases.

## Prerequisites

**Read this first.** The report runs any `SELECT` statement that it receives. Anyone who can run the report can read everything that its data source can read, including outside SQL Sight. Access should be agreed in advance with the person responsible for the security of the tenant.

The setup requires:

- An account that can create data models and reports in BI Publisher.
- The name of the data source. For HCM tables this is usually `ApplicationDB_FSCM` or `ApplicationDB_HCM`. The setup was tested with `ApplicationDB_FSCM`.
- One account for each SQL Sight user. To sign in with a user name and password, the account must have a password in Oracle Fusion itself. An account that can sign in only through an organization's login page does not work with that method.

> [!IMPORTANT]
> Create the objects manually, as described below. Do not share exported `.catalog` files. An export contains the tenant address and the names of the users who created it, and a data model can contain a sample of real rows.

## Step 1: Create a folder

1. Sign in to Oracle Fusion. Go to **Tools > Reports and Analytics**, then select **Browse Catalog**.
2. Open **Shared Folders > Custom**.
3. Create a folder named `SQLSight`.

## Step 2: Create the data model

1. Select **Create > Data Model**.
2. On the **Properties** page, set these values:

   | Property | Value |
   |---|---|
   | Default Data Source | `ApplicationDB_FSCM`, or the chosen data source |
   | Include Parameter Tags | On |
   | Include Empty Tags for Null Elements | Off |
   | Include Group List Tag | Off |
   | XML Tag Display | Upper case |

3. Select **Data Sets**, then **New Data Set > SQL Query**.
4. Complete the dialog:

   | Field | Value |
   |---|---|
   | Name | `RESULT_DATA` |
   | Data Source | The same data source as in step 2 |
   | Type of SQL | **Procedure Call** |

5. Copy this block into **SQL Query** without changing it:

   ```sql
   DECLARE
   type refcursor is REF CURSOR;
   xdo_cursor  refcursor;
   var varchar2(32000);
   BEGIN
   var := utl_raw.cast_to_varchar2(utl_encode.base64_decode(utl_raw.cast_to_raw(:query1)));
   OPEN :xdo_cursor FOR var;
   END;
   ```

6. Select **OK**. If BI Publisher asks to create parameters, create only `query1`. `xdo_cursor` is the output of the block and is not a parameter.

**What the block does:** SQL Sight sends the query as base64 text, so that special characters arrive unchanged. The block converts the text back into SQL and opens it as a query. `OPEN ... FOR` accepts only a query, so the database refuses `INSERT`, `UPDATE`, `DELETE`, and similar statements.

## Step 3: Set the parameter

1. Select **Parameters**. Add `query1` if it is not listed.
2. Set these values:

   | Field | Value |
   |---|---|
   | Name | `query1` |
   | Data Type | String |
   | Default Value | `U0VMRUNUIDEgRlJPTSBkdWFs` |
   | Parameter Type | Text |

   The default value is `SELECT 1 FROM dual` in base64. A user who opens the report manually therefore sees no employee data.

3. Save the data model as `SQLSight_DM` in **Shared Folders > Custom > SQLSight**.

Do not save sample data with the data model.

## Step 4: Create the report

1. Select **Create > Report**, and choose the data model `SQLSight_DM`.
2. Do not create a layout, because SQL Sight reads the XML data. If the wizard creates a layout, delete it.
3. Open **Properties** (Report Properties) and set these values:

   | Tab | Property | Value | Why |
   |---|---|---|---|
   | General | Run Report Online | On | SQL Sight requires it. |
   | General | Auto Run | **Off** | The report must not run when a user opens it. |
   | Caching | Enable Data Caching | **Off** | Each run must return current data. |
   | Caching | Document Caching | **Off** | A cache can show one user's results to another user. |

4. Save the report as `SQLSight_Report` in the same folder.

> [!WARNING]
> Auto Run and Document Caching are on by default in a new report. Both must be turned off.

## Step 5: Give access

Access should be limited to SQL Sight users. A dedicated role for these users is recommended.

1. In the catalog, select the `SQLSight` folder, then **More > Permissions**.
2. Give the role these permissions:

   | Object | Permissions |
   |---|---|
   | `SQLSight_Report` | Read, Run Report Online |
   | `SQLSight_DM` | Read, and access to the data |

3. Remove all users and roles that do not need the report.

## Step 6: Check the report

Open `SQLSight_Report` in BI Publisher and confirm that:

- [ ] The report does not run automatically.
- [ ] Running the report with the default value returns XML with one row that contains the number 1, and no employee data.
- [ ] A user without the role cannot open the report.

The page may show an empty box for `xdo_cursor`. This is expected.

## Step 7: Connect SQL Sight

1. In SQL Sight, open **Settings > Environments** and select **+ Add**.
2. Complete the form:

   | Field | Value |
   |---|---|
   | Name | A recognizable name, for example `HR Dev` |
   | Type | Dev, Test or Prod |
   | Tenant address | The address of the tenant, for example `https://your-tenant.example.com` |
   | Sign-in method | User name and password, or browser sign-in (SSO) |
   | Proxy report path | `/Custom/SQLSight/SQLSight_Report.xdo` |

   Start the path at `/Custom`. Do not include `/Shared Folders`.

   **A report in My Folders:** start the path with `/~` and the user name. For example, `/My Folders/SQLSight/SQLSight_Report.xdo` becomes `/~first.last/SQLSight/SQLSight_Report.xdo`. Other users cannot use a report in this folder, so each user needs their own copy.

3. Select **Save and test connection**. A short message shows whether the connection works.

![The form for an environment in SQL Sight](images/settings-environment.png)

4. Open a new tab, choose the environment, and run this query:

   ```sql
   select 1 as test from dual
   ```

## Troubleshooting

| Message | Solution |
|---|---|
| BI Publisher rejected the user name or password | Check both values. Confirm that the account has a password in Oracle Fusion itself. |
| This account cannot run the proxy report | Check the path in step 7. BI Publisher gives the same answer when the report does not exist. Then complete step 5 for this user, for both the report **and** the data model. |
| Your browser sign-in has ended | Run the query again, and select **Sign in and run**. |
| BI Publisher could not run this query, and did not say why | Check the names of the tables and columns. The sign-in still works. |
| BI Publisher returned an error. Check the report path and the proxy report setup | Check the path in step 7. Then check the block, the type of SQL, and the parameter in steps 2 and 3. |
| Cannot connect to BI Publisher | Check the tenant address. Check the network, the VPN, and any corporate proxy. |
| `ORA-00942` (table or view does not exist) | Check the name. If it is correct, the data source cannot read that table. Use a different data source, or contact the administrator. |
| BI Publisher sent a result that SQL Sight cannot read | Check the properties in step 2. |

## Other data sources

The data source determines which tables a query can read. To use more than one data source, create a data model and a report for each, and add each report to SQL Sight as a separate environment.

Do not use the **Oracle BI EE** data source. It expects a different type of SQL.

## Limits

- A query is limited to about 24 KB of text.
- BI Publisher does not return column types. SQL Sight receives text, and infers numbers and dates from the values.
- A tenant can have its own time and size limits. SQL Sight cannot change them.

## More information

- [Create datasets using SQL queries](https://docs.oracle.com/en/cloud/saas/otbi/otbi-pub-design/create-datasets-using-sql-queries.html) (Oracle)
- [Configure report properties](https://docs.oracle.com/en/middleware/bi/analytics-server/design-publish/configure-report-properties.html) (Oracle)
