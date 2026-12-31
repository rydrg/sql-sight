/**
 * Writes the diagnostic log to <data folder>\logs\diagnostics.log. Lines are appended one at a
 * time; when the file passes a size limit it is moved to diagnostics.1.log (replacing the older
 * copy), so the log never grows without bound. Writing never throws and never blocks the app.
 *
 * Every file starts with a line that names its format. Versions up to 0.3.6-pre.7 wrote files without
 * it, and those can hold the text of database errors, which can quote a value from a row. They are
 * deleted when the app starts.
 */

import { appendFile, mkdir, open, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { formatLine } from "../core/diagnostics/log";
import type { DiagnosticSink } from "../core/diagnostics/log";

export const MAX_LOG_BYTES = 512 * 1024;

export const LOG_HEADER = "# SQL Sight diagnostic log, format 2";

/** Delete a log file that does not start with the format line. A missing file is fine. */
async function removeIfOld(path: string): Promise<void> {
  try {
    const handle = await open(path, "r");
    let start: string;
    try {
      const buffer = Buffer.alloc(LOG_HEADER.length);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      start = buffer.toString("utf8", 0, bytesRead);
    } finally {
      await handle.close();
    }
    if (start !== LOG_HEADER) await rm(path, { force: true });
  } catch {
    // Missing, or in use by another program: it is looked at again at the next start.
  }
}

export interface DiagnosticLog {
  readonly sink: DiagnosticSink;
  readonly folder: string;
  readonly file: string;
  /** Delete log files of the older format. Called once at start, before anything is logged, also when logging is off. */
  removeOldFormat(): Promise<void>;
  /** Resolves when everything queued so far has been written (used by tests and at shutdown). */
  flush(): Promise<void>;
}

export function createDiagnosticLog(dataDir: string, nowIso: () => string, maxBytes: number = MAX_LOG_BYTES): DiagnosticLog {
  const folder = join(dataDir, "logs");
  const file = join(folder, "diagnostics.log");
  const older = join(folder, "diagnostics.1.log");
  // Writes run one after another, so lines stay in order and the rotation never races an append.
  let queue: Promise<void> = Promise.resolve();

  const write = async (line: string): Promise<void> => {
    try {
      await mkdir(folder, { recursive: true });
      const size = await stat(file).then(
        (s) => s.size,
        () => 0,
      );
      if (size > maxBytes) await rename(file, older);
      const isNew = size === 0 || size > maxBytes;
      await appendFile(file, `${isNew ? `${LOG_HEADER}\n` : ""}${line}\n`, "utf8");
    } catch {
      // Logging must never break the app.
    }
  };

  return {
    folder,
    file,
    removeOldFormat: () => {
      queue = queue.then(async () => {
        await removeIfOld(file);
        await removeIfOld(older);
      });
      return queue;
    },
    sink: (event, fields) => {
      const line = formatLine(nowIso(), event, fields);
      queue = queue.then(() => write(line));
    },
    flush: () => queue,
  };
}
