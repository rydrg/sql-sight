/**
 * Browser sign-in sessions, one per environment. Each environment signs in inside its own
 * in-memory browser session (a partition with no "persist:" prefix), so nothing is written
 * to disk and cookies vanish when the app closes. This file keeps who is signed in and hands
 * out the transport that sends the cookies; the window itself is a port, so the logic is
 * tested without Electron.
 */

import type { HttpTransport } from "../core/bip/client";
import type { SignInState, SignInStatusEntry } from "../core/ipc/contracts";

/** The parts of an environment the sign-in window needs. */
export interface SignInTarget {
  readonly id: string;
  readonly tenantUrl: string;
}

export type SignInOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly kind: "blocked" | "failed" | "busy" | "cancelled"; readonly message: string };

export interface SsoSessionsDeps {
  /** Show the sign-in window and wait until it ends. `resumed`: the partition was signed in before, so the login page may not be necessary. */
  readonly openWindow: (target: SignInTarget, partition: string, resumed: boolean) => Promise<SignInOutcome>;
  /** A transport whose requests use (and keep) the cookies of that partition. */
  readonly makeTransport: (partition: string) => HttpTransport;
  /** Throw away every cookie and cache entry of that partition. */
  readonly clearPartition: (partition: string) => Promise<void>;
  readonly newPartition: () => string;
}

export interface SsoSessions {
  state(environmentId: string): SignInState | null;
  states(): readonly SignInStatusEntry[];
  signIn(target: SignInTarget): Promise<SignInOutcome>;
  signOut(environmentId: string): Promise<void>;
  /** The environment's transport. Only meaningful once the person has signed in. */
  transport(environmentId: string): HttpTransport;
  /** Record that a request worked, so the person is really signed in. */
  confirm(environmentId: string): void;
  /** Record that the session was refused, so the window can offer to sign in again. */
  markExpired(environmentId: string): void;
}

interface Session {
  readonly partition: string;
  state: SignInState;
  transport: HttpTransport | null;
  /** A query worked in this session, so the next sign-in may continue it. */
  worked: boolean;
}

export function createSsoSessions(deps: SsoSessionsDeps): SsoSessions {
  const sessions = new Map<string, Session>();
  /** The open sign-in windows, by environment. `signedOut`: the person signed out, or the environment was removed, while it was open. */
  const inProgress = new Map<string, { signedOut: boolean }>();
  const notSignedIn: HttpTransport = {
    post: () => Promise.reject(new Error("Not signed in.")),
  };

  /** Electron writes a session to disk when its name starts with "persist:", and an empty name is the app's own session. */
  const memoryPartition = (): string => {
    const partition = deps.newPartition();
    if (partition === "" || partition.startsWith("persist:")) throw new Error("A sign-in session must stay in memory.");
    return partition;
  };
  const SIGNED_OUT: SignInOutcome = { ok: false, kind: "cancelled", message: "You signed out, or changed the environment, while the sign-in window was open. Sign in again." };

  return {
    state: (id) => sessions.get(id)?.state ?? null,

    states: () => [...sessions.entries()].map(([environmentId, s]) => ({ environmentId, state: s.state })),

    async signIn(target) {
      if (inProgress.has(target.id)) return { ok: false, kind: "busy", message: "A sign-in window for this environment is already open." };
      const current = { signedOut: false };
      inProgress.set(target.id, current);
      try {
        const old = sessions.get(target.id);
        // A session that worked and then ended is continued: the organization's own login often still
        // remembers the person, so they are asked for less. Anything else starts in a fresh partition.
        if (old?.state === "expired" && old.worked) {
          const again = await deps.openWindow(target, old.partition, true);
          if (current.signedOut) {
            // Sign-out cleared it already, but the window can have filled it again.
            await deps.clearPartition(old.partition).catch(() => undefined);
            return SIGNED_OUT;
          }
          if (again.ok) old.state = "unchecked";
          // If this does not work, the next sign-in starts fresh. A window that was only closed changes nothing.
          if (again.ok || again.kind !== "cancelled") old.worked = false;
          return again;
        }
        const partition = memoryPartition();
        const outcome = await deps.openWindow(target, partition, false);
        if (current.signedOut || !outcome.ok) {
          await deps.clearPartition(partition).catch(() => undefined);
          return current.signedOut ? SIGNED_OUT : outcome;
        }
        if (old !== undefined) await deps.clearPartition(old.partition).catch(() => undefined);
        sessions.set(target.id, { partition, state: "unchecked", transport: null, worked: false });
        return outcome;
      } finally {
        inProgress.delete(target.id);
      }
    },

    async signOut(environmentId) {
      const open = inProgress.get(environmentId);
      if (open !== undefined) open.signedOut = true;
      const s = sessions.get(environmentId);
      sessions.delete(environmentId);
      if (s !== undefined) await deps.clearPartition(s.partition).catch(() => undefined);
    },

    transport(environmentId) {
      const s = sessions.get(environmentId);
      if (s === undefined) return notSignedIn;
      s.transport ??= deps.makeTransport(s.partition);
      return s.transport;
    },

    confirm(environmentId) {
      const s = sessions.get(environmentId);
      if (s === undefined) return;
      s.state = "signed_in";
      s.worked = true;
    },

    markExpired(environmentId) {
      const s = sessions.get(environmentId);
      if (s !== undefined) s.state = "expired";
    },
  };
}
