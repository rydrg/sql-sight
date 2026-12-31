/**
 * Table, view and column names from the tenant's data dictionary, used by
 * autocomplete and the Tables panel. Pure logic: what counts as a usable name,
 * which applications the names are grouped into, how a group is fetched, and how
 * suggestions are ranked.
 *
 * Only names are kept. No rows, descriptions or other tenant data.
 */

/** A name that can be written in SQL without double quotes: upper case letters, digits and _ $ #. */
const USABLE_NAME = /^[A-Z][A-Z0-9_$#]{0,127}$/;

/** System-generated or temporary objects (text indexes, queues, change logs, scratch tables). Never useful to type. */
export const GENERATED_PREFIXES: readonly string[] = ["DR$", "AQ$", "MLOG$", "RUPD$", "DM$", "ADXX_"];

export const MAX_TABLE_NAMES = 200_000;
export const MAX_COLUMN_NAMES = 2_000;

export function isUsableName(name: unknown): name is string {
  return typeof name === "string" && USABLE_NAME.test(name) && !GENERATED_PREFIXES.some((p) => name.startsWith(p));
}

/** Keep the usable names, once each, in alphabetical order. Columns keep their table order instead (see `usableColumns`). */
export function usableNames(raw: readonly unknown[]): string[] {
  return [...new Set(raw.filter(isUsableName))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Column names keep the order of the table, once each. Odd names (lower case, spaces) are kept out, since they could not be typed plainly. */
export function usableColumns(raw: readonly unknown[]): string[] {
  return [...new Set(raw.filter((n): n is string => typeof n === "string" && USABLE_NAME.test(n)))];
}

/** SQL for the names that start with one prefix. `:p` is the pattern from `likePattern`. */
export const PREFIX_SQL =
  "SELECT DISTINCT object_name, object_type FROM all_objects WHERE object_type IN ('TABLE', 'VIEW') AND object_name = UPPER(object_name) AND object_name LIKE :p ESCAPE '\\' ORDER BY object_name";

export const OBJECT_KIND_SQL = "SELECT object_type FROM all_objects WHERE object_name = :t AND object_type IN ('TABLE', 'VIEW')";

export const COLUMN_DETAILS_SQL = "SELECT column_name, data_type, data_length, data_precision, data_scale FROM all_tab_columns WHERE table_name = :t ORDER BY column_id";

export const KEY_COLUMNS_SQL =
  "SELECT cc.column_name FROM all_constraints c JOIN all_cons_columns cc ON cc.owner = c.owner AND cc.constraint_name = c.constraint_name WHERE c.constraint_type = 'P' AND c.table_name = :t";

const whole = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,5}$/.test(v.trim()) ? Number(v) : Number.NaN;
  return Number.isInteger(n) && n >= 0 ? n : null;
};

/** A column type as it is usually written: VARCHAR2(30), NUMBER(18,2), DATE. Anything odd shows as plain text or a dash. */
export function formatDataType(type: unknown, length: unknown, precision: unknown, scale: unknown): string {
  if (typeof type !== "string" || !/^[A-Za-z0-9_ ()]{1,60}$/.test(type)) return "-";
  const name = type.toUpperCase();
  const p = whole(precision);
  const s = whole(scale);
  const l = whole(length);
  if (name === "NUMBER") {
    if (p === null) return "NUMBER";
    return s === null || s === 0 ? `NUMBER(${String(p)})` : `NUMBER(${String(p)},${String(s)})`;
  }
  if (["VARCHAR2", "NVARCHAR2", "CHAR", "NCHAR", "RAW"].includes(name) && l !== null && l > 0) return `${name}(${String(l)})`;
  return name;
}

/** Names handled by one columns query, so the statement stays short and the answer stays well under the row limit. */
export const COLUMN_BATCH_SIZE = 100;

/** The binds (:n1, :n2, ...) and the text of one query that returns the columns of several tables and views at once. */
export function bulkColumnsQuery(names: readonly string[]): { readonly sql: string; readonly binds: Readonly<Record<string, { readonly type: "text"; readonly value: string }>> } {
  const binds: Record<string, { readonly type: "text"; readonly value: string }> = {};
  const marks = names.map((name, i) => {
    binds[`n${String(i + 1)}`] = { type: "text", value: name };
    return `:n${String(i + 1)}`;
  });
  return { sql: `SELECT table_name, column_name FROM all_tab_columns WHERE table_name IN (${marks.join(", ")}) ORDER BY table_name, column_id`, binds };
}

export const COLUMNS_SQL = "SELECT column_name FROM all_tab_columns WHERE table_name = :t ORDER BY column_id";

/** The LIKE pattern for names starting with `prefix`. A prefix such as PER_ must not let _ match any character. */
export function likePattern(prefix: string): string {
  return `${prefix.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

// ---- Applications and prefixes -------------------------------------------------

export const APPLICATION_IDS = ["hcm", "financials", "scm", "common"] as const;
export type ApplicationId = (typeof APPLICATION_IDS)[number];

export const APPLICATION_NAMES: Readonly<Record<ApplicationId, string>> = {
  hcm: "HCM",
  financials: "Financials",
  scm: "Supply Chain",
  common: "Common features",
};

export interface ApplicationSetting {
  readonly id: ApplicationId;
  /** Names starting with these (upper case) belong to the application. */
  readonly prefixes: readonly string[];
}

/**
 * Starting prefixes, chosen from the prefix counts of one Dev tenant. They are a
 * guess, not Oracle's list: the person edits them in Settings.
 */
export const DEFAULT_APPLICATIONS: readonly ApplicationSetting[] = [
  { id: "hcm", prefixes: ["PER_", "PAY_", "BEN_", "HRC_", "HRT_", "CMP_", "HWM_", "WLF_", "ANC_", "HR_", "FF_", "IRC_"] },
  { id: "financials", prefixes: ["AP_", "AR_", "GL_", "XLA_", "FA_", "CE_", "IBY_", "ZX_", "XLE_", "FUN_"] },
  { id: "scm", prefixes: ["INV_", "DOO_", "MSC_", "EGP_", "EGO_", "WSH_", "RCV_", "PO_", "POR_", "POZ_", "CST_", "WIE_", "WIS_", "QP_"] },
  { id: "common", prefixes: ["FND_", "HZ_", "OKC_", "FAI_", "ATK_", "ZCA_", "ZMM_"] },
];
export const MAX_PREFIXES_PER_APPLICATION = 50;

export interface MetadataSettings {
  /** Always the four applications, in the order of APPLICATION_IDS. The order is also the order suggestions are ranked in. */
  readonly applications: readonly ApplicationSetting[];
}
export const DEFAULT_METADATA_SETTINGS: MetadataSettings = { applications: DEFAULT_APPLICATIONS };

const PREFIX = /^[A-Z][A-Z0-9_$#]{0,30}$/;

/** Parse "per_, pay_ ben_" (commas, spaces or new lines) into upper-case prefixes, or say what is wrong. */
export function parsePrefixes(text: string): { readonly ok: true; readonly prefixes: string[] } | { readonly ok: false; readonly message: string } {
  const parts = text
    .split(/[\s,;]+/)
    .filter((p) => p !== "")
    .map((p) => p.toUpperCase());
  const bad = parts.find((p) => !PREFIX.test(p));
  if (bad !== undefined) return { ok: false, message: `"${bad.slice(0, 20)}" is not a valid prefix. Use letters, digits, _ $ or #, starting with a letter.` };
  const unique = [...new Set(parts)];
  if (unique.length > MAX_PREFIXES_PER_APPLICATION) return { ok: false, message: `Use at most ${String(MAX_PREFIXES_PER_APPLICATION)} prefixes for one application.` };
  return { ok: true, prefixes: unique };
}

function readPrefixList(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_PREFIXES_PER_APPLICATION) return null;
  const list = raw as unknown[];
  if (!list.every((p): p is string => typeof p === "string" && PREFIX.test(p))) return null;
  return [...new Set(list)];
}

export function validateMetadataSettings(raw: unknown): { readonly ok: true; readonly value: MetadataSettings } | { readonly ok: false; readonly message: string } {
  const bad = { ok: false as const, message: "The metadata settings are not valid." };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return bad;
  const o = raw as Record<string, unknown>;
  const list = o["applications"];
  if (Object.keys(o).length !== 1 || !Array.isArray(list) || list.length !== APPLICATION_IDS.length) return bad;
  const applications: ApplicationSetting[] = [];
  for (const [i, item] of (list as unknown[]).entries()) {
    const id = APPLICATION_IDS[i];
    if (id === undefined || typeof item !== "object" || item === null || Array.isArray(item)) return bad;
    const entry = item as Record<string, unknown>;
    if (Object.keys(entry).sort().join(",") !== "id,prefixes" || entry["id"] !== id) return bad;
    const prefixes = readPrefixList(entry["prefixes"]);
    if (prefixes === null) return bad;
    applications.push({ id, prefixes });
  }
  return { ok: true, value: { applications } };
}

/** True when the name starts with one of the prefixes. */
export const hasPrefix = (name: string, prefixes: readonly string[]): boolean => prefixes.some((p) => name.startsWith(p));

// ---- Ranking -------------------------------------------------------------------

/**
 * Suggestions for what has been typed. Names that start with the text come first,
 * then names that contain it. Inside each group, a name whose prefix is in an
 * earlier prefix group (the first application's prefixes, then the second's, and
 * so on) comes first, then alphabetical. `names` must already be sorted.
 */
export function rankSuggestions(typed: string, names: readonly string[], prefixGroups: readonly (readonly string[])[], limit: number): string[] {
  const t = typed.toUpperCase();
  if (t === "" || limit < 1) return [];
  const starts: string[] = [];
  const contains: string[] = [];
  for (const name of names) {
    if (name.startsWith(t)) starts.push(name);
    else if (t.length >= 2 && name.includes(t)) contains.push(name);
  }
  const groupOf = (name: string): number => {
    const i = prefixGroups.findIndex((g) => hasPrefix(name, g));
    return i === -1 ? prefixGroups.length : i;
  };
  const order = (list: string[]): string[] => [...list].sort((a, b) => groupOf(a) - groupOf(b) || (a < b ? -1 : a > b ? 1 : 0));
  return [...order(starts), ...order(contains)].slice(0, limit);
}
