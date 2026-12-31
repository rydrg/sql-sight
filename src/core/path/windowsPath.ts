/**
 * Windows path validation and normalisation. Pure string logic (core/ imports no
 * Node APIs). Every path that comes from a user, a setting, a file or an IPC call
 * goes through here before it is used.
 */

export type PathProblem =
  | "empty"
  | "too_long"
  | "control_character"
  | "device_prefix"
  | "not_absolute"
  | "invalid_segment"
  | "reserved_name"
  | "escapes_root"
  | "outside_root";

export type NormalizedPath =
  | { readonly ok: true; readonly path: string; readonly root: string; readonly isUnc: boolean }
  | { readonly ok: false; readonly problem: PathProblem; readonly message: string };

const MAX_PATH_CHARS = 4096;
const BAD_SEGMENT_CHARS = /[<>:"|?*]/;
const TRAILING_DOT_OR_SPACE = /[ .]$/;
const RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
const DRIVE_ABSOLUTE = /^[A-Za-z]:\\/;
const UNC = /^\\\\([^\\]+)\\([^\\]+)(?:\\(.*))?$/;
// eslint-disable-next-line no-control-regex -- detecting control characters is the point
const CONTROL = /[\u0000-\u001f\u007f]/;

function fail(problem: PathProblem, message: string): NormalizedPath {
  return { ok: false, problem, message };
}

/**
 * Turn an absolute Windows path into one canonical form: backslashes, no duplicate
 * separators, `.` and `..` resolved, upper-case drive letter, no trailing separator
 * (except a bare root). Rejects anything ambiguous or dangerous instead of guessing.
 */
export function normalizeWindowsPath(input: string): NormalizedPath {
  if (input.length === 0) return fail("empty", "The path is empty.");
  if (input.length > MAX_PATH_CHARS) return fail("too_long", "The path is too long.");
  if (CONTROL.test(input)) return fail("control_character", "The path contains a control character.");

  const p = input.replace(/\//g, "\\");
  if (p.startsWith("\\\\?\\") || p.startsWith("\\\\.\\")) {
    return fail("device_prefix", "Device paths (\\\\?\\ or \\\\.\\) are not allowed.");
  }

  let root: string;
  let rest: string;
  let isUnc = false;
  if (DRIVE_ABSOLUTE.test(p)) {
    root = `${p.slice(0, 1).toUpperCase()}:\\`;
    rest = p.slice(3);
  } else if (p.startsWith("\\\\")) {
    const m = UNC.exec(p);
    const server = m?.[1];
    const share = m?.[2];
    if (server === undefined || share === undefined || BAD_SEGMENT_CHARS.test(server) || BAD_SEGMENT_CHARS.test(share)) {
      return fail("invalid_segment", "The network path is not valid.");
    }
    root = `\\\\${server}\\${share}\\`;
    rest = m?.[3] ?? "";
    isUnc = true;
  } else {
    return fail("not_absolute", "The path must be absolute, starting with a drive letter such as C:\\.");
  }

  const kept: string[] = [];
  for (const segment of rest.split("\\")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (kept.length === 0) return fail("escapes_root", "The path goes above its root folder.");
      kept.pop();
      continue;
    }
    if (BAD_SEGMENT_CHARS.test(segment) || TRAILING_DOT_OR_SPACE.test(segment)) {
      return fail("invalid_segment", "The path contains a name that Windows does not allow.");
    }
    if (RESERVED_NAME.test(segment)) {
      return fail("reserved_name", "The path contains a reserved Windows device name.");
    }
    kept.push(segment);
  }

  return { ok: true, path: root + kept.join("\\"), root, isUnc };
}

/** True when `child` is `parent` or inside it. Both must already be normalised. Windows paths compare case-insensitively. */
export function isInside(parent: string, child: string): boolean {
  const p = parent.toLowerCase();
  const c = child.toLowerCase();
  if (c === p) return true;
  return c.startsWith(p.endsWith("\\") ? p : `${p}\\`);
}

/**
 * Resolve `relative` under `root` and prove the result stays inside it. `root` must be
 * a normalised absolute path. Absolute and rooted `relative` values are refused.
 */
export function joinWithin(root: string, relative: string): NormalizedPath {
  const r = relative.replace(/\//g, "\\");
  if (r.startsWith("\\") || /^[A-Za-z]:/.test(r)) {
    return fail("outside_root", "The path must be relative to the folder.");
  }
  const joined = normalizeWindowsPath(`${root.endsWith("\\") ? root : `${root}\\`}${r}`);
  if (!joined.ok) return joined;
  if (!isInside(root, joined.path)) {
    return fail("outside_root", "The path leaves the allowed folder.");
  }
  return joined;
}

/** Folder part of a normalised path ("C:\a\b" gives "C:\a"; a root gives itself). */
export function parentOf(path: string): string {
  const i = path.lastIndexOf("\\");
  if (i < 0) return path;
  const head = path.slice(0, i);
  return /^[A-Za-z]:$/.test(head) ? `${head}\\` : head === "" ? path : head;
}
