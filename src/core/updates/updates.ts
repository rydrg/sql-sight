/**
 * Checking for a newer release. Pure rules: reading a version, comparing two, and picking the newest
 * release from GitHub's release list. The check runs only when the person asks for it (Help > Check for
 * updates, or About). Nothing is installed: the person is sent to the releases page.
 */

/** The only address the check asks. It sends nothing about the person, the computer or the tenant. */
export const RELEASES_API_URL = "https://api.github.com/repos/rydrg/sql-sight/releases?per_page=30";
/** Where the person is sent to download a release. Every release address must start with this. */
export const RELEASES_PAGE_URL = "https://github.com/rydrg/sql-sight/releases";
export const MAX_RELEASE_LIST_CHARS = 2_000_000;

export interface Version {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  /** The part after the dash, for example ["pre", 6]. Empty for a final release. */
  readonly pre: readonly (string | number)[];
}

const VERSION = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

/** Read "0.3.6", "v0.3.6" or "0.3.6-pre.6". Anything else is not a version. */
export function parseVersion(text: string): Version | null {
  const m = VERSION.exec(text.trim());
  if (m === null) return null;
  const pre = (m[4] ?? "").split(".").filter((p) => p !== "").map((p) => (/^\d+$/.test(p) ? Number(p) : p));
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre };
}

/** Negative when a is older than b, positive when newer, 0 when equal. A final release is newer than its pre-releases. */
export function compareVersions(a: Version, b: Version): number {
  for (const key of ["major", "minor", "patch"] as const) if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
  if (a.pre.length === 0 || b.pre.length === 0) return a.pre.length === b.pre.length ? 0 : a.pre.length === 0 ? 1 : -1;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i += 1) {
    const x = a.pre[i];
    const y = b.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === "number" && typeof y === "number") return x < y ? -1 : 1;
    if (typeof x === "number") return -1;
    if (typeof y === "number") return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

export interface UpdateCheck {
  readonly status: "up_to_date" | "available";
  readonly current: string;
  /** The newest release found (the same as current when up to date). */
  readonly latest: string;
  readonly prerelease: boolean;
  /** The release's page, for opening in the browser. Always under RELEASES_PAGE_URL. Not sent to the window. */
  readonly url: string;
}

export type UpdateOutcome = { readonly ok: true; readonly value: UpdateCheck } | { readonly ok: false; readonly message: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Pick the newest release from GitHub's list (a JSON array). Drafts and anything that is not a version are
 * ignored. Pre-releases count only while the running app is itself a pre-release, so a final release never
 * offers a pre-release.
 */
export function findUpdate(currentVersion: string, responseText: string): UpdateOutcome {
  const current = parseVersion(currentVersion);
  if (current === null) return { ok: false, message: "This version of SQL Sight has no version number to compare." };
  if (responseText.length > MAX_RELEASE_LIST_CHARS) return { ok: false, message: "The list of releases was not in the expected form." };
  let list: unknown;
  try {
    list = JSON.parse(responseText);
  } catch {
    return { ok: false, message: "The list of releases was not in the expected form." };
  }
  if (!Array.isArray(list)) return { ok: false, message: "The list of releases was not in the expected form." };
  let best: { readonly version: Version; readonly tag: string; readonly prerelease: boolean; readonly url: string } | null = null;
  for (const item of list.slice(0, 100)) {
    if (!isObject(item) || item["draft"] === true) continue;
    const tag = item["tag_name"];
    const url = item["html_url"];
    if (typeof tag !== "string" || typeof url !== "string" || !url.startsWith(`${RELEASES_PAGE_URL}/`)) continue;
    const version = parseVersion(tag);
    if (version === null) continue;
    const prerelease = item["prerelease"] === true || version.pre.length > 0;
    if (prerelease && current.pre.length === 0) continue;
    if (best === null || compareVersions(version, best.version) > 0) best = { version, tag, prerelease, url };
  }
  const shown = (v: Version): string => `${String(v.major)}.${String(v.minor)}.${String(v.patch)}${v.pre.length === 0 ? "" : `-${v.pre.join(".")}`}`;
  if (best === null || compareVersions(best.version, current) <= 0) {
    return { ok: true, value: { status: "up_to_date", current: shown(current), latest: shown(current), prerelease: current.pre.length > 0, url: RELEASES_PAGE_URL } };
  }
  return { ok: true, value: { status: "available", current: shown(current), latest: shown(best.version), prerelease: best.prerelease, url: best.url } };
}
