/**
 * Says where the redirect of one request pointed. Electron refuses a redirect by throwing, which hides the target,
 * and two requests to the same report have the same address. So each request carries a mark in a header. The mark
 * ties it to Electron's number for the request, and is taken off before the request leaves the computer.
 */

import { queryRedirect } from "../core/sso/hosts";
import type { Answer } from "../core/sso/hosts";

export const MARK_HEADER = "X-SQLSight-Request";

/** One request that is followed. Call `done` when it has ended, however it ended. */
export interface TrackedRequest {
  readonly headers: Readonly<Record<string, string>>;
  target(): string | undefined;
  done(): void;
}

export interface RedirectWatch {
  track(): TrackedRequest;
  /** The headers to send instead, without the mark. Null when the request has none. */
  beforeSend(details: { readonly id: number; readonly requestHeaders: Readonly<Record<string, string>> }): Record<string, string> | null;
  received(details: Answer & { readonly id: number }): void;
}

export function createRedirectWatch(newMark: () => string): RedirectWatch {
  /** The requests that run now, by mark. */
  const running = new Map<string, { id: number | null; target: string | undefined }>();
  return {
    track() {
      const mark = newMark();
      const entry: { id: number | null; target: string | undefined } = { id: null, target: undefined };
      running.set(mark, entry);
      return {
        headers: { [MARK_HEADER]: mark },
        target: () => entry.target,
        done: () => { running.delete(mark); },
      };
    },
    beforeSend({ id, requestHeaders }) {
      const own = Object.entries(requestHeaders).filter(([name]) => name.toLowerCase() === MARK_HEADER.toLowerCase());
      if (own.length === 0) return null;
      // A page of the sign-in window cannot know a mark, so a header that it made up matches nothing.
      for (const [, mark] of own) {
        const entry = running.get(mark);
        if (entry !== undefined) entry.id = id;
      }
      return Object.fromEntries(Object.entries(requestHeaders).filter(([name]) => name.toLowerCase() !== MARK_HEADER.toLowerCase()));
    },
    received(details) {
      const target = queryRedirect(details);
      if (target === null) return;
      for (const entry of running.values()) if (entry.id === details.id) entry.target = target;
    },
  };
}
