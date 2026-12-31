/**
 * Starts a worker thread for each job. A thread per job costs a few hundredths of a second, and gives
 * back all of its memory when it ends. Stop ends the thread at once.
 */

import { err } from "../core/bip/errors";
import type { HttpResponse } from "../core/bip/client";
import type { ExportJob, ResultWork } from "../core/results/resultWork";

export type WorkerJob =
  | { readonly kind: "read"; readonly response: HttpResponse; readonly maxRows: number }
  | { readonly kind: "export"; readonly job: ExportJob };

/** The bytes of a reply are moved to the thread, not copied: nobody else needs them. A stored result is copied. */
export function transferOf(job: WorkerJob): ArrayBuffer[] {
  return job.kind === "read" && typeof job.response.body !== "string" ? [job.response.body.buffer] : [];
}

/** The part of a worker thread that is used here. */
export interface WorkerLike {
  once(event: "message", listener: (answer: unknown) => void): unknown;
  once(event: "error", listener: (error: unknown) => void): unknown;
  once(event: "exit", listener: (code: number) => void): unknown;
  terminate(): Promise<number>;
}

/** Resolves with the answer of the thread, or null when it failed or was stopped. */
function runJob(start: (job: WorkerJob) => WorkerLike, job: WorkerJob, signal?: AbortSignal): Promise<unknown> {
  return new Promise((resolve) => {
    if (signal?.aborted === true) {
      resolve(null);
      return;
    }
    let worker: WorkerLike;
    try {
      worker = start(job);
    } catch {
      resolve(null);
      return;
    }
    const finish = (answer: unknown): void => {
      signal?.removeEventListener("abort", stop);
      resolve(answer);
    };
    const stop = (): void => {
      finish(null);
      void worker.terminate();
    };
    signal?.addEventListener("abort", stop, { once: true });
    worker.once("message", finish);
    // For example, not enough memory. The app itself goes on.
    worker.once("error", () => { finish(null); });
    worker.once("exit", () => { finish(null); });
  });
}

export function createResultWork(start: (job: WorkerJob) => WorkerLike): ResultWork {
  return {
    read: async (response, maxRows, signal) => {
      const answer = await runJob(start, { kind: "read", response, maxRows }, signal);
      if (answer !== null) return answer as Awaited<ReturnType<ResultWork["read"]>>;
      if (signal?.aborted === true) return err({ kind: "cancelled", message: "The query was cancelled." });
      return err({ kind: "too_large", message: "SQL Sight could not read the result. It is possibly too large. Select fewer columns, or lower the row limit." });
    },
    buildExport: async (job) => {
      const answer = await runJob(start, { kind: "export", job });
      return answer === null ? { ok: false, code: "export_failed", message: "SQL Sight could not make the file. The result is possibly too large. Export fewer rows, or use CSV." } : (answer as Awaited<ReturnType<ResultWork["buildExport"]>>);
    },
  };
}
