import { formatCount, formatDate } from "./format";
import { MAX_HISTORY_ENTRIES, MAX_RETENTION_DAYS } from "../../core/history/history";
import type { HistorySettings } from "../../core/history/history";

/** The start of a query on one line, for the list. All lines count: after Format the first one is only "select". */
export function queryPreview(sql: string, maxChars = 140): string {
  const text = sql.trim().replace(/\s+/g, " ");
  return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
}

/** "Just now", "5 min ago", "3 h ago", or the date for older entries. `isoTime` is UTC; `now` is the current time. */
export function timeAgo(isoTime: string, now: Date): string {
  const then = Date.parse(isoTime);
  if (Number.isNaN(then)) return "";
  const seconds = Math.max(0, Math.round((now.getTime() - then) / 1000));
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${String(Math.floor(seconds / 60))} min ago`;
  if (seconds < 86_400) return `${String(Math.floor(seconds / 3600))} h ago`;
  return formatDate(then);
}

/** "1,234 rows", "1 row", or a dash when the run did not return rows. */
export function rowsText(rowCount: number | null): string {
  if (rowCount === null) return "Did not finish";
  return `${formatCount(rowCount)} ${rowCount === 1 ? "row" : "rows"}`;
}

export function durationText(ms: number): string {
  return ms < 1000 ? `${String(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export interface HistoryForm {
  readonly enabled: boolean;
  readonly maxEntries: string;
  /** Empty means no day limit. */
  readonly retentionDays: string;
}

export const formFromSettings = (s: HistorySettings): HistoryForm => ({
  enabled: s.enabled,
  maxEntries: String(s.maxEntries),
  retentionDays: s.retentionDays === null ? "" : String(s.retentionDays),
});

export type HistoryFormResult =
  | { readonly ok: true; readonly settings: HistorySettings }
  | { readonly ok: false; readonly errors: { readonly maxEntries?: string; readonly retentionDays?: string } };

const WHOLE = /^\d+$/;

/** Turn what was typed into settings, or say what is wrong with each field. */
export function settingsFromForm(form: HistoryForm): HistoryFormResult {
  const errors: { maxEntries?: string; retentionDays?: string } = {};
  const max = form.maxEntries.trim();
  const days = form.retentionDays.trim();
  const maxEntries = WHOLE.test(max) ? Number(max) : NaN;
  if (!(maxEntries >= 1 && maxEntries <= MAX_HISTORY_ENTRIES)) errors.maxEntries = `Enter a whole number from 1 to ${formatCount(MAX_HISTORY_ENTRIES)}.`;
  let retentionDays: number | null = null;
  if (days !== "") {
    retentionDays = WHOLE.test(days) ? Number(days) : NaN;
    if (!(retentionDays >= 1 && retentionDays <= MAX_RETENTION_DAYS)) errors.retentionDays = `Enter a whole number of days from 1 to ${formatCount(MAX_RETENTION_DAYS)}, or leave it empty for no limit.`;
  }
  if (errors.maxEntries !== undefined || errors.retentionDays !== undefined) return { ok: false, errors };
  return { ok: true, settings: { enabled: form.enabled, maxEntries, retentionDays } };
}
