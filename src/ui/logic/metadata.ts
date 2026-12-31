import { formatCount, formatDate, formatDateTime } from "./format";
import { APPLICATION_NAMES } from "../../core/metadata/names";
import type { ApplicationId, ApplicationSetting } from "../../core/metadata/names";

export interface ApplicationInfo {
  readonly id: ApplicationId;
  readonly loadedAt: string | null;
  readonly count: number;
}

export interface ApplicationRow {
  readonly id: ApplicationId;
  readonly name: string;
  /** Prefixes as shown in the Prefix column. */
  readonly prefixText: string;
  readonly info: ApplicationInfo;
}

/** A query for everything in a table or view. The row limit is added when it runs. */
export function selectStatement(table: string): string {
  return `SELECT *\nFROM ${table}`;
}

/** Prefixes as typed in the Prefix column: each followed by a semicolon, so where one ends is clear. */
export function prefixDraft(prefixes: readonly string[]): string {
  return prefixes.map((p) => `${p};`).join(" ");
}

/** One row per application for the Metadata settings table. */
export function applicationRows(settings: readonly ApplicationSetting[], infos: readonly ApplicationInfo[]): ApplicationRow[] {
  return settings.map((s) => ({
    id: s.id,
    name: APPLICATION_NAMES[s.id],
    prefixText: prefixDraft(s.prefixes),
    info: infos.find((i) => i.id === s.id) ?? { id: s.id, loadedAt: null, count: 0 },
  }));
}

/** "Not loaded", "0 names" or "1,234 names". */
export function cacheText(info: ApplicationInfo): string {
  if (info.loadedAt === null) return "Not loaded";
  return `${formatCount(info.count)} ${info.count === 1 ? "name" : "names"}`;
}

/** The load date, or a dash. */
export function dateText(iso: string | null): string {
  if (iso === null) return "-";
  const when = new Date(iso);
  return Number.isNaN(when.getTime()) ? "-" : formatDate(when);
}

/** The load date and time, such as "30 Dec 2026, 22:14", or a dash. */
export function dateTimeText(iso: string | null): string {
  if (iso === null) return "-";
  const when = new Date(iso);
  return Number.isNaN(when.getTime()) ? "-" : formatDateTime(when);
}

/** Names of the applications that have not been loaded, in table order. */
export function notLoaded(infos: readonly ApplicationInfo[]): string[] {
  return infos.filter((i) => i.loadedAt === null).map((i) => APPLICATION_NAMES[i.id]);
}

/** "Financials", "Financials and Supply Chain", "A, B and C". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1] ?? ""}`;
}

/** The application whose prefixes the name starts with, in table order, or null. */
export function moduleOf(name: string, settings: readonly ApplicationSetting[]): ApplicationId | null {
  return settings.find((s) => s.prefixes.some((p) => name.startsWith(p)))?.id ?? null;
}

/** A query that lists the columns one per line, indented by `indent` spaces. */
export function selectColumns(table: string, columns: readonly string[], indent: number): string {
  if (columns.length === 0) return selectStatement(table);
  const pad = " ".repeat(indent);
  return `SELECT\n${columns.map((c) => `${pad}${c}`).join(",\n")}\nFROM ${table}`;
}
