/** Runs on a worker thread: one job, one answer, then the thread ends. See resultWorkerHost.ts. */

import { parentPort, workerData } from "node:worker_threads";
import { buildExport, readPacked } from "../core/results/resultWork";
import type { WorkerJob } from "./resultWorkerHost";

const job = workerData as WorkerJob;
const answer = job.kind === "read" ? readPacked(job.response, job.maxRows) : buildExport(job.job);
const bytes = !answer.ok ? null : "bytes" in answer ? answer.bytes : answer.value.bytes;
// Moved, not copied.
parentPort?.postMessage(answer, bytes === null ? [] : [bytes.buffer]);
