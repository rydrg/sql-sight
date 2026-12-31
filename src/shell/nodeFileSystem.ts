/**
 * Real file system adapter (shell layer). Implements the FileSystemPort that the
 * core's JSON store uses. Every path is checked again here, because this is the
 * last stop before the disk: it must be an absolute, canonical Windows path.
 */

import { access, copyFile, mkdir, open, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { normalizeWindowsPath } from "../core/path/windowsPath";
import type { FileSystemPort } from "../core/storage/ports";

function checked(path: string): string {
  const result = normalizeWindowsPath(path);
  if (!result.ok) throw new Error(`Refusing to use the path: ${result.message}`);
  return result.path;
}

function errorCode(error: unknown): unknown {
  return typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
}

function isMissing(error: unknown): boolean {
  return errorCode(error) === "ENOENT";
}

/** Windows briefly locks a file while antivirus or the search indexer looks at it; these codes mean "try again". */
const TRANSIENT_CODES: ReadonlySet<unknown> = new Set(["EPERM", "EBUSY", "EACCES"]);
const RETRY_DELAYS_MS: readonly number[] = [10, 25, 50, 100, 200, 400];

/** Run an operation, retrying a few times when Windows reports a short-lived lock. Other errors are thrown at once. */
export async function retryTransient<T>(operation: () => Promise<T>, delaysMs: readonly number[] = RETRY_DELAYS_MS): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const delay = delaysMs[attempt];
      if (delay === undefined || !TRANSIENT_CODES.has(errorCode(error))) throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, delay));
    }
  }
}

export function createNodeFileSystem(): FileSystemPort {
  return {
    async readText(path) {
      try {
        return await readFile(checked(path), { encoding: "utf8" });
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },
    async readBytes(path) {
      try {
        return await readFile(checked(path));
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },
    async exists(path) {
      try {
        await access(checked(path));
        return true;
      } catch (error) {
        if (isMissing(error)) return false;
        throw error;
      }
    },
    async stat(path) {
      try {
        const info = await stat(checked(path));
        return info.isFile() ? { mtimeMs: info.mtimeMs, size: info.size } : null;
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },
    async listDir(path) {
      try {
        const entries = await readdir(checked(path), { withFileTypes: true });
        return entries.map((e) => ({ name: e.name, isFile: e.isFile() }));
      } catch (error) {
        if (isMissing(error) || errorCode(error) === "ENOTDIR") return null;
        throw error;
      }
    },
    async writeTextSynced(path, text) {
      // sync() asks the OS to push the bytes to the disk before we rename the file into place.
      // Without it a power cut could leave a renamed but empty file.
      const handle = await retryTransient(() => open(checked(path), "w"));
      try {
        await handle.writeFile(text, { encoding: "utf8" });
        await handle.sync();
      } finally {
        await handle.close();
      }
    },
    async rename(from, to) {
      const source = checked(from);
      const target = checked(to);
      await retryTransient(() => rename(source, target));
    },
    async copy(from, to) {
      const source = checked(from);
      const target = checked(to);
      await retryTransient(() => copyFile(source, target));
    },
    async remove(path) {
      const target = checked(path);
      await retryTransient(() => rm(target, { force: true }));
    },
    async makeDir(path) {
      await mkdir(checked(path), { recursive: true });
    },
  };
}

/**
 * Writes an export file (text or binary) and flushes it to disk. Used only for a
 * file the person chose in the save dialog, so it writes straight to that path.
 * An existing file is replaced; the dialog already asked about that.
 */
export function createNodeExportWriter(): { write(path: string, data: string | Uint8Array): Promise<void> } {
  return {
    async write(path, data) {
      const target = checked(path);
      const handle = await retryTransient(() => open(target, "w"));
      try {
        await handle.writeFile(data);
        await handle.sync();
      } finally {
        await handle.close();
      }
    },
  };
}
