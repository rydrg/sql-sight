/**
 * The data model and the report that SQL Sight creates in BI Publisher, as the zip files that
 * BI Publisher accepts as an upload (.xdmz and .xdoz).
 *
 * The data model passes the query on unchanged. A query around the person's own would fail when two
 * columns have the same name. Instead, it opens the query once before the real run: an error there
 * comes back as one row with one column, because BI Publisher hides Oracle errors from a browser sign-in.
 * An error that starts only while rows are read is found with `explain1`, which also reads the rows first.
 *
 * After an error, the block closes what it opened, because BI Publisher uses the same database connection again.
 * The error text is kept first, so that a problem with closing cannot replace it.
 *
 * A long query comes in pieces. It runs only when its length is right, so a cut query never runs.
 */

import { strToU8, zipSync } from "fflate";
import { encodeUtf8Base64 } from "../util/base64";
import { escapeXml, EXPLAIN_PARAMETER, LENGTH_PARAMETER, PART_PARAMETERS, SQL_PARAMETER } from "./request";

/** A new version gets a new name, so a report that other people use is never changed under them. */
export const DATA_MODEL_NAME = "SQLSight_DM_v2";
export const REPORT_NAME = "SQLSight_Report_v2";
/** The column that holds an Oracle error instead of data. */
export const ERROR_COLUMN = "SQLSIGHT_ERROR";
export const DATA_SOURCE = "ApplicationDB_FSCM";

/** Each bind is named once: BI Publisher replaces them by position. docs/bi-publisher-setup.md has the same text. */
export const DATA_MODEL_BLOCK = `DECLARE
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
short_query := :${SQL_PARAMETER};
full_length := to_number(:${LENGTH_PARAMETER});
${PART_PARAMETERS.map((name) => `add_part(:${name});`).join("\n")}
mode1 := :${EXPLAIN_PARAMETER};
IF full_length IS NULL THEN
var := NULL;
add_part(short_query);
ELSIF var IS NULL OR dbms_lob.getlength(var) <> full_length THEN
var := 'select ''SQL Sight: The query did not arrive complete, so it did not run. Try again.'' as ${ERROR_COLUMN} from dual';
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
var := 'select ' || chr(39) || replace(substrb(sqlerrm, 1, 1500), chr(39), chr(39) || chr(39)) || chr(39) || ' as ${ERROR_COLUMN} from dual';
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
END;`;

const HEAD = "<?xml version='1.0' encoding='utf-8'?>\n";
// "wwww" is how BI Publisher itself writes this address.
const XSD = "http://wwww.w3.org/2001/XMLSchema";
const BIP = "http://xmlns.oracle.com/oxp/xmlp";
const property = ([name, value]: readonly [string, string]): string => `<property name="${name}" value="${value}"/>`;

function dataModelXml(): string {
  const properties = (
    [
      ["include_parameters", "true"],
      ["include_null_Element", "false"],
      ["include_rowsettag", "false"],
      ["exclude_tags_for_lob", "false"],
      ["EXCLUDE_LINE_FEED_AND_CARRIAGE_RETURN_FOR_LOB", "false"],
      ["enable_sqlid_logging", "true"],
      ["xml_tag_case", "upper"],
      ["generate_output_format", "xml"],
      ["optimize_query_executions", "false"],
      ["enable_xml_chunks", ""],
      ["sql_monitor_report_generated", "false"],
    ] as const
  ).map(property);
  const parameter = (name: string, value: string): string =>
    `<parameter name="${name}" defaultValue="${value}" dataType="xsd:string" rowPlacement="1"><input label="${name}"/></parameter>`;
  return (
    `${HEAD}<dataModel xmlns="${BIP}" version="2.0" xmlns:xdm="${BIP}" xmlns:xsd="${XSD}" defaultDataSourceRef="${DATA_SOURCE}">` +
    `<dataProperties>${properties.join("")}</dataProperties>` +
    `<dataSets><dataSet name="RESULT_DATA" type="simple"><sql nsQuery="true" sp="true" xmlRowTagName="" bindMultiValueAsCommaSepStr="false"><![CDATA[${DATA_MODEL_BLOCK}]]></sql></dataSet></dataSets>` +
    '<output rootName="DATA_DS" uniqueRowName="false"><nodeList name="RESULT_DATA"/></output><eventTriggers/><lexicals/>' +
    // The default query returns no data of any person, for anyone who opens the report by hand.
    `<parameters>${parameter(SQL_PARAMETER, encodeUtf8Base64("SELECT 1 FROM dual"))}${parameter(EXPLAIN_PARAMETER, "0")}${[LENGTH_PARAMETER, ...PART_PARAMETERS].map((name) => parameter(name, "")).join("")}</parameters>` +
    "<valueSets/><bursting/><metadata/><validations><validation>S</validation></validations>" +
    '<display><layouts><layout name="RESULT_DATA" left="283px" top="406px"/><layout name="DATA_DS" left="0px" top="34px"/></layouts><groupLinks/></display></dataModel>'
  );
}

function reportXml(dataModelPath: string): string {
  const properties = (
    [
      ["showControls", "true"],
      ["online", "true"],
      ["openLinkInNewWindow", "true"],
      // Off: opening the report must not run it, and nobody may get the cached rows of another person.
      ["autoRun", "false"],
      ["cacheDocument", "false"],
      ["showReportLinks", "true"],
      ["asynchronousRun", "false"],
      ["priority", "normal"],
      ["sendOutputAsUrl", "insLevel"],
      ["cacheDuration", "30"],
      ["controledByExtApp", "false"],
      ["ignoreEmailDomainRestrictions", "false"],
      ["saveXMLForRepublishing", "false"],
      // On: nobody can make the rows of a run public.
      ["disableMakeOutputPublic", "true"],
    ] as const
  ).map(property);
  return (
    `${HEAD}<report xmlns="${BIP}" xmlns:xsd="${XSD}" version="2.0" dataModel="true" useBipParameters="true" cachePerUser="false" cacheSmartRefresh="false" cacheUserRefresh="false">` +
    `<dataModel url="${escapeXml(dataModelPath)}"/><description/>${properties.join("")}` +
    '<parameters paramPerLine="3" style="parameterLocation:in-horizontal;promptLocation:side;"/><templates/></report>'
  );
}

/** The data model as an .xdmz file. */
export function dataModelFile(): Uint8Array<ArrayBuffer> {
  return new Uint8Array(zipSync({ "_datamodel.xdm": strToU8(dataModelXml()), "sample.xml": strToU8("<ROWSET><ROW><TEST>1</TEST></ROW></ROWSET>") }));
}

/** The report as an .xdoz file. It names the data model by its path in the catalog. */
export function reportFile(dataModelPath: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(zipSync({ "_report.xdo": strToU8(reportXml(dataModelPath)) }));
}
