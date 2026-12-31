/**
 * Autosave: a copy of what is in the editor, kept so nothing is lost in a crash.
 * Untitled tabs live in autosave\untitled; unsaved edits to a saved file live in
 * autosave\edits. The original file changes only when the person saves. Files hold
 * query text only, never results.
 *
 * Beside each copy in autosave\edits is a small <tab id>.base.json: which file the
 * edits belong to, and the date and size that file had. At the next start this shows
 * whether another program changed the file while the app was closed.
 *
 * Every operation runs one at a time, so a move of the folder never crosses a write.
 */

import { normalizeWindowsPath } from "../core/path/windowsPath";
import { readJsonWithRecovery, writeJsonAtomic } from "../core/storage/jsonStore";
import type { Validation } from "../core/storage/jsonStore";
import type { FileSystemPort } from "../core/storage/ports";

export type AutosaveKind = "untitled" | "edit";
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const COPY = /^([A-Za-z0-9_-]{1,64})\.sql$/;

/** The date and size of a file on disk. */
export interface FileStamp {
  readonly mtimeMs: number;
  readonly size: number;
}
/** The file a set of edits belongs to. `file` is null when the app had not read the file. */
export interface EditSource {
  readonly path: string;
  readonly file: FileStamp | null;
}
export interface AutosaveCopy {
  readonly docId: string;
  readonly kind: AutosaveKind;
  /** The file the edits belong to, or null when that is not known (and for an Untitled tab). */
  readonly path: string | null;
}

export interface AutosaveStore {
  write(kind: AutosaveKind, docId: string, text: string, source?: EditSource): Promise<void>;
  /** The saved text, or null when there is none. */
  read(kind: AutosaveKind, docId: string): Promise<string | null>;
  /** The file that a tab's edits belong to, or null when nothing (valid) was kept. */
  source(docId: string): Promise<EditSource | null>;
  /** Every copy on the disk. */
  list(): Promise<readonly AutosaveCopy[]>;
  /** Remove both copies for a tab. */
  clear(docId: string): Promise<void>;
  /** The folder the copies are in now. */
  root(): string;
}


interface SourceFile extends EditSource {
  readonly schemaVersion: 1;
}

function validateSource(raw: unknown): Validation<SourceFile> {
  const bad = (message: string): Validation<SourceFile> => ({ ok: false, message });
  if (raw === null || typeof raw !== "object") return bad("Not an object.");
  const { path, file } = raw as { readonly path?: unknown; readonly file?: unknown };
  if (typeof path !== "string") return bad("path must be text.");
  const clean = normalizeWindowsPath(path);
  if (!clean.ok || clean.isUnc || clean.path !== path) return bad("path must be a canonical local path.");
  if (file === null) return { ok: true, value: { schemaVersion: 1, path, file: null } };
  if (file === undefined || typeof file !== "object") return bad("file must be an object or null.");
  const { mtimeMs, size } = file as { readonly mtimeMs?: unknown; readonly size?: unknown };
  if (typeof mtimeMs !== "number" || !Number.isFinite(mtimeMs) || typeof size !== "number" || !Number.isFinite(size)) return bad("file must have a date and a size.");
  return { ok: true, value: { schemaVersion: 1, path, file: { mtimeMs, size } } };
}
const SOURCE_OPTIONS = { supportedVersion: 1, validate: validateSource, keepBackups: 0 } as const;

/** `override` gives the folder chosen in Settings, or null for the default inside the data folder. */
export function createAutosaveStore(fs: FileSystemPort, dataDir: string, override: () => string | null = () => null): AutosaveStore {
  const currentRoot = (): string => override() ?? `${dataDir.replace(/[\\/]+$/, "")}\\autosave`;
  const folder = (kind: AutosaveKind): string => `${currentRoot()}\\${kind === "untitled" ? "untitled" : "edits"}`;
  const checked = (docId: string): string => {
    if (!ID.test(docId)) throw new RangeError("Invalid tab ID.");
    return docId;
  };
  const file = (kind: AutosaveKind, docId: string): string => `${folder(kind)}\\${checked(docId)}.sql`;
  const sourceFile = (docId: string): string => `${folder("edit")}\\${checked(docId)}.base.json`;

  // What each .base.json holds now, so typing does not write the same small file every second.
  const sources = new Map<string, string>();

  let queue: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };

  const readSource = async (docId: string): Promise<EditSource | null> => {
    const r = await readJsonWithRecovery(fs, sourceFile(docId), SOURCE_OPTIONS);
    return r.ok ? { path: r.value.value.path, file: r.value.value.file } : null;
  };

  return {
    write: (kind, docId, text, source) =>
      oneAtATime(async () => {
        const target = file(kind, docId);
        await fs.makeDir(folder(kind));
        if (kind === "edit" && source !== undefined) {
          const wanted = JSON.stringify(source);
          if (sources.get(docId) !== wanted) {
            const saved = await writeJsonAtomic(fs, sourceFile(docId), { schemaVersion: 1, path: source.path, file: source.file }, SOURCE_OPTIONS);
            if (!saved.ok) throw new Error("The source of the edits could not be written.");
            sources.set(docId, wanted);
          }
        }
        // Temp file, flush, then rename: a crash leaves the old copy or the new one, never half of one.
        const temp = `${target}.tmp`;
        await fs.writeTextSynced(temp, text);
        await fs.rename(temp, target);
      }),
    read: (kind, docId) => oneAtATime(() => fs.readText(file(kind, docId))),
    source: (docId) => oneAtATime(() => readSource(docId)),
    list: () =>
      oneAtATime(async () => {
        const copies: AutosaveCopy[] = [];
        for (const kind of ["edit", "untitled"] as const) {
          for (const entry of (await fs.listDir(folder(kind))) ?? []) {
            const docId = entry.isFile ? COPY.exec(entry.name)?.[1] : undefined;
            if (docId === undefined) continue;
            copies.push({ docId, kind, path: kind === "edit" ? ((await readSource(docId))?.path ?? null) : null });
          }
        }
        return copies;
      }),
    root: currentRoot,
    clear: (docId) =>
      oneAtATime(async () => {
        await fs.remove(file("untitled", docId));
        await fs.remove(file("edit", docId));
        // Last, so edits are never left without the record of their file.
        sources.delete(docId);
        await fs.remove(sourceFile(docId));
      }),
  };
}
