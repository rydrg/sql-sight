/**
 * The default file name of an export. The shell builds it from the stored result, so the
 * environment in the name is always the one the rows came from, not the one the tab shows now.
 */

import type { EnvironmentType } from "../environments/environment";

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** For example active_workers_PROD_20261211.csv: the tab's name, the environment type and the date. */
export function exportFileName(title: string, type: EnvironmentType, now: Date, extension: "csv" | "xlsx"): string {
  const base = title
    .replace(/\.(sql|txt)$/i, "")
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  const date = `${String(now.getFullYear())}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`;
  return `${base === "" ? "query" : base}_${type.toUpperCase()}_${date}.${extension}`;
}
