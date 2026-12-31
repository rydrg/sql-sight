/**
 * Connects the typed handlers to Electron's ipcMain. Every message goes through
 * the same gate, in this order:
 *   1. the sender must be trusted (the app's own page, top frame);
 *   2. the message must carry exactly one argument;
 *   3. that argument must pass the channel's validator;
 *   4. only then does the handler run.
 * A handler that throws unexpectedly is reported as a generic failure; the
 * thrown text is never sent to the window, because it could hold paths or secrets.
 *
 * `ipc` is a small interface (Electron's ipcMain fits it), so this is tested
 * without starting Electron.
 */

import { IPC_CHANNELS, LIMITS, requestValidators } from "../core/ipc/contracts";
import type { IpcApi, IpcChannelName, IpcFailure } from "../core/ipc/contracts";

export interface IpcMainLike<E> {
  handle(channel: string, listener: (event: E, ...args: unknown[]) => unknown): void;
  removeHandler(channel: string): void;
}

const refuse = (kind: string, message: string): { readonly ok: false; readonly error: IpcFailure } => ({ ok: false, error: { kind, message } });

const INTERNAL = "SQL Sight had an internal problem. Try again.";
/** What the person reads. The names of fields are for the log; only a text that is too long is something the person can change. */
function forPerson(reason: string): string {
  if (/^request\.sql is too long/.test(reason)) return `The query is too long. SQL Sight accepts ${LIMITS.sqlChars.toLocaleString()} characters.`;
  if (/^request\.text is too long/.test(reason)) return `The text is too long. SQL Sight accepts ${LIMITS.fileTextChars.toLocaleString()} characters.`;
  return /^request\b/.test(reason) ? INTERNAL : reason;
}

/**
 * Register one handler per channel. `isTrusted` decides from the event whether the
 * sender may talk to us. Returns a function that removes the handlers again.
 */
export function registerIpc<E>(ipc: IpcMainLike<E>, api: IpcApi, isTrusted: (event: E) => boolean, log: (channel: string, reason: string) => void = () => undefined): () => void {
  const names = Object.keys(IPC_CHANNELS) as IpcChannelName[];
  for (const name of names) {
    const validate = requestValidators[name] as (payload: unknown) => { ok: true; value: never } | { ok: false; message: string };
    const run = api[name] as (request: never) => Promise<unknown>;
    ipc.handle(IPC_CHANNELS[name], async (event, ...args) => {
      if (!isTrusted(event)) return refuse("not_allowed", "This request was refused.");
      if (args.length !== 1) return refuse("invalid_request", INTERNAL);
      const checked = validate(args[0]);
      if (!checked.ok) {
        log(name, checked.message);
        return refuse("invalid_request", forPerson(checked.message));
      }
      try {
        return await run(checked.value);
      } catch {
        return refuse("internal", INTERNAL);
      }
    });
  }
  return () => {
    for (const name of names) ipc.removeHandler(IPC_CHANNELS[name]);
  };
}
