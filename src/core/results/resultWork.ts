/**
 * The heavy work on a result: read the reply of BI Publisher, and build an export file.
 * The shell runs it on a worker thread, so a large result never stops the app from answering.
 *
 * Between the threads, and on the way to the window, a result travels as one block of bytes.
 * The main thread keeps that block for later exports and never unpacks the rows of a query.
 */

import { readReply } from "../bip/client";
import type { HttpResponse } from "../bip/client";
import { ok } from "../bip/errors";
import type { Result } from "../bip/errors";
import type { QueryResult } from "../bip/rowset";
import { toCsv } from "../export/csv";
import type { CsvDelimiter } from "../export/csv";
import { toXlsx } from "../export/xlsx";

/** A result as bytes (JSON in UTF-8), with what the shell needs to know about it. */
export interface PackedResult {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly rowCount: number;
  readonly truncated: boolean;
}

export interface ExportJob {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly format: "csv" | "xlsx";
  /** The rows to export, in order. Left out: all of them. */
  readonly rowOrder?: readonly number[];
  readonly delimiter?: CsvDelimiter;
  readonly bom: boolean;
  /** Lines for the "Export info" sheet of an XLSX file. */
  readonly info?: readonly (readonly [string, string])[];
}

export type ExportOutcome =
  | { readonly ok: true; readonly bytes: Uint8Array<ArrayBuffer> }
  | { readonly ok: false; readonly code: string; readonly message: string };

/** Port: the shell runs these on a worker thread, and the tests run them directly. */
export interface ResultWork {
  readonly read: (response: HttpResponse, maxRows: number, signal?: AbortSignal) => Promise<Result<PackedResult>>;
  readonly buildExport: (job: ExportJob) => Promise<ExportOutcome>;
}

export function packResult(result: QueryResult): PackedResult {
  return { bytes: new TextEncoder().encode(JSON.stringify(result)), rowCount: result.rows.length, truncated: result.truncated };
}

/** The bytes come only from `packResult`, so their shape is not checked again. */
export function unpackResult(bytes: Uint8Array): QueryResult {
  return JSON.parse(new TextDecoder().decode(bytes)) as QueryResult;
}

export function readPacked(response: HttpResponse, maxRows: number): Result<PackedResult> {
  const result = readReply(response, maxRows);
  return result.ok ? ok(packResult(result.value)) : result;
}

export function buildExport(job: ExportJob): ExportOutcome {
  const whole = unpackResult(job.bytes);
  const source = job.rowOrder === undefined ? whole : { ...whole, rows: job.rowOrder.map((i) => whole.rows[i] ?? []) };
  if (job.format === "csv") {
    return { ok: true, bytes: new TextEncoder().encode(toCsv(source, { ...(job.delimiter === undefined ? {} : { delimiter: job.delimiter }), bom: job.bom })) };
  }
  const built = toXlsx(source, job.info === undefined ? {} : { info: job.info });
  return built.ok ? { ok: true, bytes: new Uint8Array(built.bytes) } : { ok: false, code: built.error.code, message: built.error.message };
}

/** Everything on the thread that calls it. */
export const directWork: ResultWork = {
  read: (response, maxRows) => Promise.resolve(readPacked(response, maxRows)),
  buildExport: (job) => Promise.resolve(buildExport(job)),
};
