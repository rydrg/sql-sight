# Set up BI Publisher

SQL Sight does not connect to the database directly. It sends each query to a single report in Oracle BI Publisher, and the report runs it. This setup is completed once for each tenant.

The setup consists of two objects:

| Object | Name | What it does |
|---|---|---|
| Data model | `SQLSight_DM_v2` | Receives the query as parameters and runs it. |
| Report | `SQLSight_Report_v2` | Gives SQL Sight an address to call. It has no layout. |

There are three ways to get them:

| Situation | What to do |
|---|---|
| The report does not exist yet | [Let SQL Sight create it](#let-sql-sight-create-the-report). This takes about a minute. |
| The report exists already | Enter its path in [step 7](#step-7-connect-sql-sight). |
| SQL Sight cannot create it, or the tenant needs a different data source | Create it by hand, with [steps 1 to 4](#step-1-create-a-folder). This takes about 15 minutes. |

## Prerequisites

**Important:** The report runs any `SELECT` statement that it receives. Anyone who can run the report can read everything that its data source can read, including outside SQL Sight. Access should be agreed in advance with the person responsible for the security of the tenant.

The setup requires:

- An account that can create data models and reports in BI Publisher. This is usually the BI Author role.
- An Oracle Fusion account with the necessary roles for each SQL Sight user. To sign in with a user name and password, the account must have a password in Oracle Fusion itself. An account that can sign in only through an organization's login page must use **Browser sign-in (SSO)**.

> [!IMPORTANT]
> When setting up SQL Sight at a tenant, let the application create the objects there, or create them by hand. Do not share exported `.catalog` files. An export can contain the tenant address, the name of the user who created it and, for a data model, sample rows of data.

## Let SQL Sight create the report

1. In SQL Sight, open **Settings > Environments** and select **+ Add**. Complete the form, and leave **Proxy report path** empty. For the sign-in method, choose **Basic Auth** or **Browser sign-in (SSO)**. **Basic Auth (legacy)** cannot create the report. The option for **Basic Auth (legacy)** will be removed in future releases.
2. Select **Create Report…**, and choose a location:

   | Location | Folder | Who can use it |
   |---|---|---|
   | My Folders | `/~<user name>/SQL Sight` | Only this user |
   | Custom | `/Custom/SQL Sight` | Every user with access to the folder |

   ![The question before SQL Sight creates the report](images/create-report.png)

3. Select **Create**. With SSO, the sign-in window opens first if it is necessary.
4. A message shows where the report is, and the path appears in the form. Select **Save** to keep the path.
5. For a report under Custom, complete [step 5](#step-5-give-access).

**What SQL Sight writes:** the folder `SQL Sight`, the data model and the report. It then runs the report once with `SELECT 1`, to make sure that it works. It changes nothing else in the catalog.

**If the two objects are there already,** SQL Sight overwrites them. This can take up to a minute on slower networks.

**A report from an earlier version** (`SQLSight_Report_v1`) keeps working. To use the current one, select **Create Report…** again and save the new path. The old data model and report can then be deleted in BI Publisher, if no other user needs them.

**If it does not work,** the message gives the reason. The [troubleshooting table](#troubleshooting) lists the solutions.

## Step 1: Create a folder

Steps 1 to 4 are only for a report that is created by hand. Button names can vary slightly between Oracle Fusion releases.

1. Sign in to Oracle Fusion. Go to **Tools > Reports and Analytics**, then select **Browse Catalog**.
2. Open **Shared Folders > Custom**.
3. Create a folder named `SQL Sight`.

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
   checked  refcursor;
   var clob;
   short_query varchar2(32000);
   full_length number;
   mode1 varchar2(10);
   ctx number;
   found clob;
   PROCEDURE add_part(piece IN varchar2) IS
   BEGIN
   IF piece IS NOT NULL THEN
   var := var || utl_raw.cast_to_varchar2(utl_encode.base64_decode(utl_raw.cast_to_raw(piece)));
   END IF;
   END;
   BEGIN
   short_query := :query1;
   full_length := to_number(:length1);
   add_part(:part1);
   add_part(:part2);
   add_part(:part3);
   add_part(:part4);
   add_part(:part5);
   add_part(:part6);
   add_part(:part7);
   add_part(:part8);
   add_part(:part9);
   mode1 := :explain1;
   IF full_length IS NULL THEN
   var := NULL;
   add_part(short_query);
   ELSIF var IS NULL OR dbms_lob.getlength(var) <> full_length THEN
   var := 'select ''SQL Sight: The query did not arrive complete, so it did not run. Try again.'' as SQLSIGHT_ERROR from dual';
   END IF;
   BEGIN
   OPEN checked FOR var;
   IF mode1 = '1' THEN
   ctx := dbms_xmlgen.newcontext(checked);
   found := dbms_xmlgen.getxml(ctx);
   dbms_xmlgen.closecontext(ctx);
   ctx := NULL;
   END IF;
   IF checked%ISOPEN THEN
   CLOSE checked;
   END IF;
   EXCEPTION WHEN OTHERS THEN
   var := 'select ' || chr(39) || replace(substrb(sqlerrm, 1, 1500), chr(39), chr(39) || chr(39)) || chr(39) || ' as SQLSIGHT_ERROR from dual';
   BEGIN
   IF ctx IS NOT NULL THEN
   dbms_xmlgen.closecontext(ctx);
   END IF;
   EXCEPTION WHEN OTHERS THEN
   NULL;
   END;
   BEGIN
   IF checked%ISOPEN THEN
   CLOSE checked;
   END IF;
   EXCEPTION WHEN OTHERS THEN
   NULL;
   END;
   END;
   OPEN :xdo_cursor FOR var;
   END;
   ```

6. Select **OK**. If BI Publisher asks to create parameters, create only `query1`, `explain1`, `length1`, and `part1` to `part9`. `xdo_cursor` is the output of the block and is not a parameter.

**What the block does:** SQL Sight sends the query as base64 text, so that special characters arrive unchanged. The block converts the text back into SQL and opens it as a query. `OPEN ... FOR` accepts only a query, so the database refuses `INSERT`, `UPDATE`, `DELETE`, and similar statements.

**Errors:** BI Publisher hides Oracle errors from a browser sign-in. The block therefore opens the query once before the real run, and returns an error as a row that SQL Sight shows as a message. With `explain1` set to `1`, it also reads the rows first, to find an error in them. After an error, the block closes what it opened.

**Long queries:** a query above 24 KB comes in pieces, in `part1` to `part9`. The block puts them together and compares the length with `length1`. If they differ, the query does not run.

## Step 3: Set the parameters

1. Select **Parameters**. Add `query1` if it is not listed.
2. Set these values:

   | Field | Value |
   |---|---|
   | Name | `query1` |
   | Data Type | String |
   | Default Value | `U0VMRUNUIDEgRlJPTSBkdWFs` |
   | Parameter Type | Text |

   The default value is `SELECT 1 FROM dual` in base64. A user who opens the report manually therefore sees no employee data.

3. Add the other parameters in the same way, all String and Text: `explain1` with the default value `0`, then `length1` and `part1` to `part9` with no default value.

4. Save the data model as `SQLSight_DM_v2` in **Shared Folders > Custom > SQL Sight**.

Do not save sample data with the data model.

## Step 4: Create the report

1. Select **Create > Report**, and choose the data model `SQLSight_DM_v2`.
2. Do not create a layout, because SQL Sight reads the XML data. If the wizard creates a layout, delete it.
3. Open **Properties** (Report Properties) and set these values:

   | Tab | Property | Value | Why |
   |---|---|---|---|
   | General | Run Report Online | On | SQL Sight requires it. |
   | General | Auto Run | **Off** | The report must not run when a user opens it. |
   | Caching | Enable Data Caching | **Off** | Each run must return current data. |
   | Caching | Document Caching | **Off** | A cache can show one user's results to another user. |

4. Save the report as `SQLSight_Report_v2` in the same folder.

> [!WARNING]
> Auto Run and Document Caching are on by default in a new report. Both must be turned off.

## Step 5: Give access

This step is also necessary when SQL Sight created the report under Custom. A report in My Folders does not need it.

Access should be limited to SQL Sight users. A dedicated role for these users is recommended.

1. In the catalog, select the `SQL Sight` folder, then **More > Permissions**.
2. Give the role these permissions:

   | Object | Permissions |
   |---|---|
   | `SQLSight_Report_v2` | Read, Run Report Online |
   | `SQLSight_DM_v2` | Read, and access to the data |

3. Remove all users and roles that do not need the report.

## Step 6: Check the report

Open `SQLSight_Report_v2` in BI Publisher and confirm that:

- [ ] The report does not run automatically.
- [ ] Running the report with the default value returns XML with one row that contains the number 1, and no employee data.
- [ ] A user without the role cannot open the report.

The page may show an empty box for `xdo_cursor`. This is expected.

## Step 7: Connect SQL Sight

Skip this step if SQL Sight created the report and the path is saved.

1. In SQL Sight, open **Settings > Environments** and select **+ Add**.
2. Complete the form:

   | Field | Value |
   |---|---|
   | Name | A recognizable name, for example `HR Dev` |
   | Environment Type | Dev or Prod |
   | Tenant | The address of the tenant, for example `https://your-tenant.example.com` |
   | Sign-in method | Basic Auth, Browser sign-in (SSO), or Basic Auth (legacy) |
   | Proxy report path | `/Custom/SQL Sight/SQLSight_Report_v2.xdo` |

   Start the path at `/Custom`. Do not include `/Shared Folders`.

   **A report in My Folders:** start the path with `/~` and the user name. For example, `/My Folders/SQL Sight/SQLSight_Report_v2.xdo` becomes `/~first.last/SQL Sight/SQLSight_Report_v2.xdo`. Other users cannot use a report in this folder, so each user needs their own copy.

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
| BI Publisher could not run this query, and did not say why | Check the names of the tables and columns. The sign-in still works. To see the Oracle error, use a report that SQL Sight created, or update the data model as in step 2. |
| BI Publisher did not accept the report | Check that the user may create data models there. If so, create a folder named `SQL Sight` there and try again. Or create the objects by hand. |
| SQL Sight could not replace the data model or the report | Delete the object that the message names in BI Publisher, and try again. |
| BI Publisher has not finished deleting the old object | Wait a minute, and try again. |
| BI Publisher did not accept this sign-in | Choose **Basic Auth (legacy)** for this environment. |
| BI Publisher returned an error. Check the report path and the proxy report setup | Check the path in step 7. Then check the block, the type of SQL, and the parameters in steps 2 and 3. |
| Cannot connect to BI Publisher | Check the tenant address. Check the network, the VPN, and any corporate proxy. |
| `ORA-00942` (table or view does not exist) | Check the name. If it is correct, the data source cannot read that table. Use a different data source, or contact the administrator. |
| BI Publisher sent a result that SQL Sight cannot read | Check the properties in step 2. |

## Other data sources

The data source determines which tables a query can read. To use more than one data source, create a data model and a report for each, and add each report to SQL Sight as a separate environment. Do not use the **Oracle BI EE** data source. It expects a different type of SQL.

## Limits

- A query is limited to 200,000 bytes of text. A report from an earlier version takes about 24 KB: SQL Sight then shows a message, and never runs a part of a query. Create the report again to run longer ones.
- BI Publisher does not return column types. SQL Sight receives text, and infers numbers and dates from the values.
- A tenant can have its own time and size limits. SQL Sight cannot change them.

## More information

- [Create datasets using SQL queries](https://docs.oracle.com/en/cloud/saas/otbi/otbi-pub-design/create-datasets-using-sql-queries.html) (Oracle)
- [Configure report properties](https://docs.oracle.com/en/middleware/bi/analytics-server/design-publish/configure-report-properties.html) (Oracle)
