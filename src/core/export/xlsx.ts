/**
 * XLSX exporter. Pure logic: builds the file bytes. Writing the file is the
 * shell's job.
 *
 * The file is a zip of a few XML parts, written here with fflate for the zip
 * container only. Text is stored as plain strings and no formula element is ever
 * written, so no cell can be evaluated. A value becomes a number only when it is
 * a canonical number (no leading zeros, no trailing fraction zeros, at most 15
 * digits); everything else, including IDs like 00123, stays text.
 */

import { strToU8, zipSync } from "fflate";
import type { QueryResult } from "../bip/rowset";

export const MAX_XLSX_ROWS = 1_048_576;
export const MAX_XLSX_COLUMNS = 16_384;
export const MAX_XLSX_CELL_CHARS = 32_767;

export interface XlsxOptions {
  /** Sheet name for the data. Invalid characters are replaced; default "Results". */
  readonly sheetName?: string;
  /** When given, adds an "Export info" sheet with these label and value rows. */
  readonly info?: readonly (readonly [string, string])[];
}

export type XlsxError =
  | { readonly code: "too_many_rows"; readonly message: string }
  | { readonly code: "too_many_columns"; readonly message: string }
  | { readonly code: "cell_too_long"; readonly message: string };

export type XlsxResult =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly error: XlsxError };

type Cell = string | null;

const CANONICAL_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d*[1-9])?$/;
// XML 1.0 forbids most control characters, lone surrogates, U+FFFE and U+FFFF.
// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const INVALID_SHEET_CHARS = /[[\]:*?/\\]/g;

/** Anything that needs work: markup characters, XML-invalid control characters, or any surrogate (checked pairwise in the slow path). */
// eslint-disable-next-line no-control-regex
const NEEDS_ESCAPE = /[&<>"\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/;

export function escapeXmlText(text: string): string {
  // Most cells are plain text, so skip the replace passes when nothing needs changing.
  if (!NEEDS_ESCAPE.test(text)) return text;
  return text
    .replace(INVALID_XML, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** True when the text may be written as a numeric cell without changing what it shows. */
export function isCanonicalNumber(text: string): boolean {
  if (text === "-0" || !CANONICAL_NUMBER.test(text)) return false;
  return text.replace(/[-.]/g, "").length <= 15;
}

export function columnLetters(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function safeSheetName(name: string | undefined, fallback: string): string {
  const cleaned = (name ?? "").replace(INVALID_SHEET_CHARS, "_").replace(INVALID_XML, "").trim().replace(/^'+|'+$/g, "");
  const cut = Array.from(cleaned).slice(0, 31).join("");
  return cut === "" ? fallback : cut;
}

const DATE_STYLE = 2;
const DATETIME_STYLE = 3;
/** How Oracle dates arrive from BI Publisher: an ISO date and time, with an optional fraction and offset. */
const ISO_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(?:Z|[+-]\d{2}:\d{2})?$/;
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const DAY_MS = 86_400_000;

interface ExcelDate {
  /** Days since 1899-12-30, with the time as the fraction. */
  readonly serial: string;
  readonly hasTime: boolean;
}

/**
 * An Excel date for a value in the BI Publisher date format, or null when the text is not one or Excel
 * cannot show it (before 1900, or an impossible date). The time shown is the one written in the value;
 * its offset is not applied, so Excel shows what the report shows.
 */
export function excelDate(text: string): ExcelDate | null {
  const m = ISO_DATETIME.exec(text);
  if (m === null) return null;
  const [year, month, day, hour, minute, second] = [m[1], m[2], m[3], m[4], m[5], m[6]].map(Number) as [number, number, number, number, number, number];
  if (year < 1900 || hour > 23 || minute > 59 || second > 59) return null;
  const whole = Date.UTC(year, month - 1, day);
  const check = new Date(whole);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  const millis = Math.round(Number(`0.${m[7] ?? "0"}`) * 1000);
  const seconds = hour * 3600 + minute * 60 + second + millis / 1000;
  const days = Math.round((whole - EXCEL_EPOCH) / DAY_MS);
  const fraction = seconds === 0 ? "" : (seconds / 86_400).toFixed(10).replace(/0+$/, "").slice(1);
  return { serial: `${String(days)}${fraction === "." ? "" : fraction}`, hasTime: seconds !== 0 };
}

/**
 * The style of each column: DATE_STYLE or DATETIME_STYLE for a column whose every filled value is a date
 * Excel can show, else 0. A column of dates with times uses the date-and-time format throughout.
 */
export function dateColumnStyles(columnCount: number, rows: readonly (readonly Cell[])[]): number[] {
  const styles: number[] = Array.from({ length: columnCount }, () => 0);
  for (let c = 0; c < columnCount; c += 1) {
    let any = false;
    let withTime = false;
    let allDates = true;
    for (const row of rows) {
      const value = row[c];
      if (value === null || value === undefined || value === "") continue;
      const date = excelDate(value);
      if (date === null) {
        allDates = false;
        break;
      }
      any = true;
      if (date.hasTime) withTime = true;
    }
    if (allDates && any) styles[c] = withTime ? DATETIME_STYLE : DATE_STYLE;
  }
  return styles;
}

const MIN_COLUMN_WIDTH = 8.43;
const MAX_COLUMN_WIDTH = 60;

/** Column widths that fit the longest value (dates need room, or Excel shows ####), within a minimum and maximum. */
export function columnWidths(header: readonly string[], rows: readonly (readonly Cell[])[], columnStyles: readonly number[]): number[] {
  return header.map((name, c) => {
    const style = columnStyles[c] ?? 0;
    let longest = Array.from(name).length + 2;
    if (style === DATE_STYLE) longest = Math.max(longest, 10);
    else if (style === DATETIME_STYLE) longest = Math.max(longest, 19);
    else {
      for (const row of rows) {
        const value = row[c];
        if (value !== null && value !== undefined && value.length > longest) longest = Math.min(value.length, MAX_COLUMN_WIDTH);
      }
    }
    return Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, longest + 2));
  });
}

function textCell(ref: string, text: string, style: number): string {
  const s = style === 0 ? "" : ` s="${String(style)}"`;
  return `<c r="${ref}" t="inlineStr"${s}><is><t xml:space="preserve">${escapeXmlText(text)}</t></is></c>`;
}

function sheetXml(header: readonly string[], rows: readonly (readonly Cell[])[], freezeHeader: boolean, columnStyles: readonly number[] = []): string {
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
  ];
  if (freezeHeader) {
    parts.push(
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
    );
  }
  const widths = columnWidths(header, rows, columnStyles);
  parts.push(`<cols>${widths.map((w, c) => `<col min="${String(c + 1)}" max="${String(c + 1)}" width="${w.toFixed(2)}" customWidth="1"/>`).join("")}</cols>`);
  parts.push("<sheetData>");
  // Column letters are the same for every row, so work them out once.
  const letters = header.map((_, c) => columnLetters(c));
  parts.push(`<row r="1">${header.map((h, c) => textCell(`${letters[c] ?? ""}1`, h, 1)).join("")}</row>`);
  rows.forEach((row, i) => {
    const r = i + 2;
    const cells: string[] = [];
    row.forEach((value, c) => {
      if (value === null || value === "") return;
      const ref = `${letters[c] ?? columnLetters(c)}${String(r)}`;
      const dateStyle = columnStyles[c] ?? 0;
      const date = dateStyle === 0 ? null : excelDate(value);
      if (date !== null) cells.push(`<c r="${ref}" s="${String(dateStyle)}"><v>${date.serial}</v></c>`);
      else cells.push(isCanonicalNumber(value) ? `<c r="${ref}"><v>${value}</v></c>` : textCell(ref, value, 0));
    });
    parts.push(`<row r="${String(r)}">${cells.join("")}</row>`);
  });
  parts.push("</sheetData></worksheet>");
  return parts.join("");
}

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd\\ hh:mm:ss"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

export function toXlsx(result: QueryResult, options: XlsxOptions = {}): XlsxResult {
  if (result.columns.length > MAX_XLSX_COLUMNS) {
    return { ok: false, error: { code: "too_many_columns", message: `Excel allows at most ${String(MAX_XLSX_COLUMNS)} columns.` } };
  }
  if (result.rows.length + 1 > MAX_XLSX_ROWS) {
    return {
      ok: false,
      error: { code: "too_many_rows", message: `Excel allows at most ${String(MAX_XLSX_ROWS - 1)} data rows. Export to CSV instead.` },
    };
  }
  const tooLong = (v: Cell): boolean => v !== null && v.length > MAX_XLSX_CELL_CHARS;
  if (result.columns.some(tooLong) || result.rows.some((row) => row.some(tooLong))) {
    return {
      ok: false,
      error: { code: "cell_too_long", message: `A value is longer than Excel's limit of ${String(MAX_XLSX_CELL_CHARS)} characters. Export to CSV instead.` },
    };
  }

  const dataName = safeSheetName(options.sheetName, "Results");
  const infoName = dataName.toLowerCase() === "export info" ? "Export info 2" : "Export info";
  const info = options.info;
  const sheets = [{ name: dataName, xml: sheetXml(result.columns, result.rows, true, dateColumnStyles(result.columns.length, result.rows)) }];
  if (info !== undefined) {
    sheets.push({ name: infoName, xml: sheetXml(["Field", "Value"], info.map(([k, v]) => [k, v]), false) });
  }

  const ns = "http://schemas.openxmlformats.org/";
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(
      `${head}<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${String(i + 1)}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join("")}</Types>`,
    ),
    "_rels/.rels": strToU8(
      `${head}<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${ns}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    "xl/workbook.xml": strToU8(
      `${head}<workbook xmlns="${ns}spreadsheetml/2006/main" xmlns:r="${ns}officeDocument/2006/relationships"><sheets>${sheets
        .map((s, i) => `<sheet name="${escapeXmlText(s.name)}" sheetId="${String(i + 1)}" r:id="rId${String(i + 1)}"/>`)
        .join("")}</sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      `${head}<Relationships xmlns="${ns}package/2006/relationships">${sheets
        .map(
          (_, i) =>
            `<Relationship Id="rId${String(i + 1)}" Type="${ns}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${String(i + 1)}.xml"/>`,
        )
        .join("")}<Relationship Id="rId${String(sheets.length + 1)}" Type="${ns}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    "xl/styles.xml": strToU8(STYLES_XML),
  };
  sheets.forEach((s, i) => {
    files[`xl/worksheets/sheet${String(i + 1)}.xml`] = strToU8(s.xml);
  });
  return { ok: true, bytes: zipSync(files, { level: 6, mtime: new Date(Date.UTC(2000, 0, 1)) }) };
}
