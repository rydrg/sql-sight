import type { FileSystemPort } from "./ports";

/**
 * Crash-safe JSON files. Every file carries `schemaVersion` and is validated on load.
 *
 * Write: serialise, write a temp file in the same folder and flush it, rotate backups
 * (only from a file that is itself valid), then rename the temp file over the target.
 * The target is therefore either the old complete file or the new complete file.
 *
 * Read: try the file, then its backups from newest to oldest. A file written by a
 * newer app version is reported, never "recovered" from an older backup.
 */

export type Validation<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };
export type Validator<T> = (value: unknown) => Validation<T>;

export type StoreError =
  | { readonly kind: "missing" }
  | { readonly kind: "corrupt"; readonly message: string }
  | { readonly kind: "unsupported_version"; readonly found: number; readonly supported: number }
  | { readonly kind: "forbidden_content"; readonly keyPath: string }
  | { readonly kind: "io"; readonly message: string };

export type StoreResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: StoreError };

export const MAX_BACKUPS = 5;

/** Key names that must never be written to a config file. A safety net for the "no secrets on disk" rule. */
const FORBIDDEN_KEYS = /^(?:password|passwd|pwd|secret|token|accesstoken|refreshtoken|apikey|api_key|authorization|cookie|cookies|sessioncookie|bearer|credential|credentials)$/i;

function fail<T = never>(error: StoreError): StoreResult<T> {
  return { ok: false, error };
}

/** Returns the path of the first forbidden key found, or null. */
export function findForbiddenKey(value: unknown, trail = "$"): string | null {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findForbiddenKey(value[i], `${trail}[${String(i)}]`);
      if (hit !== null) return hit;
    }
    return null;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.test(key)) return `${trail}.${key}`;
      const hit = findForbiddenKey(child, `${trail}.${key}`);
      if (hit !== null) return hit;
    }
  }
  return null;
}

/** Backup number n (1 is the newest) sits beside the file, for example session.json.bak1. */
export function backupPath(path: string, n: number): string {
  return `${path}.bak${String(n)}`;
}

/** The folder part of a path, accepting either slash. */
function folderOf(path: string): string {
  const i = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return i <= 0 ? path : path.slice(0, i);
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : "unknown error";
}

type Parsed<T> =
  | { readonly kind: "ok"; readonly value: T }
  | { readonly kind: "corrupt"; readonly message: string }
  | { readonly kind: "newer"; readonly found: number };

function parseAndValidate<T>(text: string, supportedVersion: number, validate: Validator<T>): Parsed<T> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: "corrupt", message: "The file is not valid JSON." };
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { kind: "corrupt", message: "The file does not contain a JSON object." };
  }
  const version = (raw as { schemaVersion?: unknown }).schemaVersion;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return { kind: "corrupt", message: "The file has no valid schemaVersion." };
  }
  if (version > supportedVersion) return { kind: "newer", found: version };
  const v = validate(raw);
  return v.ok ? { kind: "ok", value: v.value } : { kind: "corrupt", message: v.message };
}

export interface WriteOptions<T> {
  /** The newest schemaVersion this app understands. */
  readonly supportedVersion: number;
  readonly validate: Validator<T>;
  /** How many older copies to keep (0 to 5). */
  readonly keepBackups: number;
  /** For a file that is written often: make a new backup only when the newest one is older than this. */
  readonly backupInterval?: { readonly ms: number; readonly nowMs: () => number };
}

/** Writes to the same file are queued so two saves can never share one temp file. */
const writeQueues = new Map<string, Promise<unknown>>();

/**
 * Write `data` atomically. `data.schemaVersion` must be set. Refuses to overwrite a
 * file written by a newer version, and refuses content that contains secret-like keys.
 * Calls for the same path run one after another (for example an autosave and a manual save).
 */
export function writeJsonAtomic<T extends { readonly schemaVersion: number }>(
  fs: FileSystemPort,
  path: string,
  data: T,
  options: WriteOptions<T>,
): Promise<StoreResult<null>> {
  const previous = writeQueues.get(path) ?? Promise.resolve();
  const run = previous.then(() => writeNow(fs, path, data, options));
  const tail = run.catch(() => undefined);
  writeQueues.set(path, tail);
  void tail.then(() => {
    if (writeQueues.get(path) === tail) writeQueues.delete(path);
  });
  return run;
}

async function backupIsDue(fs: FileSystemPort, path: string, interval: WriteOptions<unknown>["backupInterval"]): Promise<boolean> {
  if (interval === undefined) return true;
  const newest = await fs.stat(backupPath(path, 1));
  return newest === null || interval.nowMs() - newest.mtimeMs >= interval.ms;
}

async function writeNow<T extends { readonly schemaVersion: number }>(
  fs: FileSystemPort,
  path: string,
  data: T,
  options: WriteOptions<T>,
): Promise<StoreResult<null>> {
  const keep = Math.min(Math.max(Math.trunc(options.keepBackups), 0), MAX_BACKUPS);
  if (!Number.isInteger(data.schemaVersion) || data.schemaVersion < 1 || data.schemaVersion > options.supportedVersion) {
    return fail({ kind: "corrupt", message: "The data has no valid schemaVersion." });
  }
  const forbidden = findForbiddenKey(data);
  if (forbidden !== null) return fail({ kind: "forbidden_content", keyPath: forbidden });
  const own = options.validate(data);
  if (!own.ok) return fail({ kind: "corrupt", message: own.message });

  const text = `${JSON.stringify(data, null, 2)}\n`;
  const temp = `${path}.tmp`;

  try {
    await fs.makeDir(folderOf(path));

    const existing = await fs.readText(path);
    let rotate = false;
    if (existing !== null) {
      const parsed = parseAndValidate(existing, options.supportedVersion, options.validate);
      if (parsed.kind === "newer") {
        return fail({ kind: "unsupported_version", found: parsed.found, supported: options.supportedVersion });
      }
      rotate = parsed.kind === "ok";
      if (!rotate) {
        // Keep the unreadable file for inspection, and do not let it push a good backup out.
        await fs.rename(path, `${path}.corrupt`);
      }
    }

    await fs.writeTextSynced(temp, text);

    if (rotate && keep > 0 && (await backupIsDue(fs, path, options.backupInterval))) {
      await fs.remove(backupPath(path, keep));
      for (let i = keep - 1; i >= 1; i -= 1) {
        const from = backupPath(path, i);
        if (await fs.exists(from)) await fs.rename(from, backupPath(path, i + 1));
      }
      await fs.copy(path, backupPath(path, 1));
    }

    await fs.rename(temp, path);
    return { ok: true, value: null };
  } catch (e) {
    await fs.remove(temp).catch(() => undefined);
    return fail({ kind: "io", message: errorMessage(e) });
  }
}

export interface ReadOptions<T> {
  readonly supportedVersion: number;
  readonly validate: Validator<T>;
  readonly keepBackups: number;
}

export interface Loaded<T> {
  readonly value: T;
  /** Null when the main file was used; otherwise the backup file path that was used. */
  readonly recoveredFrom: string | null;
}

/** Read and validate a JSON file, recovering from the newest valid backup when the file is missing or damaged. */
export async function readJsonWithRecovery<T>(fs: FileSystemPort, path: string, options: ReadOptions<T>): Promise<StoreResult<Loaded<T>>> {
  const keep = Math.min(Math.max(Math.trunc(options.keepBackups), 0), MAX_BACKUPS);
  let firstProblem: StoreError = { kind: "missing" };

  try {
    const main = await fs.readText(path);
    if (main !== null) {
      const parsed = parseAndValidate(main, options.supportedVersion, options.validate);
      if (parsed.kind === "ok") return { ok: true, value: { value: parsed.value, recoveredFrom: null } };
      if (parsed.kind === "newer") {
        return fail({ kind: "unsupported_version", found: parsed.found, supported: options.supportedVersion });
      }
      firstProblem = { kind: "corrupt", message: parsed.message };
    }

    for (let i = 1; i <= keep; i += 1) {
      const candidate = backupPath(path, i);
      const text = await fs.readText(candidate);
      if (text === null) continue;
      const parsed = parseAndValidate(text, options.supportedVersion, options.validate);
      if (parsed.kind === "ok") return { ok: true, value: { value: parsed.value, recoveredFrom: candidate } };
    }
  } catch (e) {
    return fail({ kind: "io", message: errorMessage(e) });
  }

  return fail(firstProblem.kind === "missing" ? firstProblem : { kind: "corrupt", message: `${firstProblem.message} No valid backup was found.` });
}
