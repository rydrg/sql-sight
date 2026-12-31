/**
 * Holds the window open until its text is saved. Autosave waits a moment after each
 * edit, so without this the last words typed before a close would be lost.
 *
 * On close the window is asked to save. It closes when the answer is "saved". If the
 * text could not be saved, or no answer comes in time, the person decides. The window can also
 * answer "waiting": it asks the person about changed files, and that can take any time.
 */

import type { CloseAnswer } from "../core/ipc/contracts";

export const CLOSE_SAVE_TIMEOUT_MS = 3000;

export interface CloseGuardPorts {
  /** Ask the window to save its text now. It answers through `answered`. */
  requestSave(): void;
  /** Ask the person whether to close although text may be lost. True means close. */
  confirmLoss(): Promise<boolean>;
  /** Close the window for real, without asking again. */
  close(): void;
  /** Call `run` after `ms`. Returns a way to stop it. */
  startTimer(run: () => void, ms: number): () => void;
}

export interface CloseGuard {
  /** The person closes the window. True when it may close now; false when it has to stay open for the moment. */
  readonly closing: () => boolean;
  readonly answered: (answer: CloseAnswer) => void;
  /** The page is gone (it crashed), so it can never answer. */
  readonly pageGone: () => void;
  /** The page was loaded again after it was gone. */
  readonly pageBack: () => void;
}

export function createCloseGuard(ports: CloseGuardPorts, timeoutMs: number = CLOSE_SAVE_TIMEOUT_MS): CloseGuard {
  let state: "open" | "saving" | "waiting" | "asking" | "closed" = "open";
  let gone = false;
  let stopTimer: () => void = () => undefined;

  const finish = (): void => {
    state = "closed";
    ports.close();
  };
  const ask = async (): Promise<void> => {
    state = "asking";
    const close = await ports.confirmLoss().catch(() => false);
    if (close) finish();
    else state = "open";
  };

  return {
    closing() {
      if (state === "closed" || gone) return true;
      if (state !== "open") return false;
      state = "saving";
      stopTimer = ports.startTimer(() => {
        if (state === "saving") void ask();
      }, timeoutMs);
      ports.requestSave();
      return false;
    },
    answered(answer) {
      if (state !== "saving" && state !== "waiting") return;
      stopTimer();
      if (answer === "saved") finish();
      else if (answer === "failed") void ask();
      else state = answer === "waiting" ? "waiting" : "open";
    },
    pageBack() {
      gone = false;
    },
    pageGone() {
      gone = true;
      if (state !== "saving" && state !== "waiting") return;
      stopTimer();
      finish();
    },
  };
}
