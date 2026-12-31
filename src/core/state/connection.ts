/**
 * Connection state machine: disconnected, authenticating, ready, expired.
 * A pure reducer. The shell feeds it events and the UI reads the state.
 *
 * Every attempt to sign in gets a number. A result for an older attempt (for
 * example a sign-in that finished after the user cancelled) is ignored, so a
 * late answer can never turn a cancelled connection into a ready one.
 */

export type ConnectionStatus = "disconnected" | "authenticating" | "ready" | "expired";

export interface ConnectionState {
  readonly status: ConnectionStatus;
  /** The environment this state is about. Null while disconnected and never used. */
  readonly environmentId: string | null;
  /** Number of the current or latest sign-in attempt. */
  readonly attempt: number;
  /** Plain-language reason for the last failure or expiry. Never holds a secret. */
  readonly message: string | null;
}

export type ConnectionEvent =
  | { readonly type: "connect"; readonly environmentId: string }
  | { readonly type: "auth_succeeded"; readonly attempt: number }
  | { readonly type: "auth_failed"; readonly attempt: number; readonly message: string }
  | { readonly type: "cancel" }
  | { readonly type: "session_expired"; readonly message?: string }
  | { readonly type: "disconnect" };

export const INITIAL_CONNECTION: ConnectionState = { status: "disconnected", environmentId: null, attempt: 0, message: null };

export interface ConnectionTransition {
  readonly state: ConnectionState;
  /** False when the event does not apply in the current state; the state is returned unchanged. */
  readonly accepted: boolean;
}

export function reduceConnection(state: ConnectionState, event: ConnectionEvent): ConnectionTransition {
  const accept = (next: ConnectionState): ConnectionTransition => ({ state: next, accepted: true });
  const reject = (): ConnectionTransition => ({ state, accepted: false });

  switch (event.type) {
    case "connect": {
      if (event.environmentId.trim() === "") return reject();
      // Allowed from disconnected, expired (sign in again) and ready (switch environment or reconnect).
      if (state.status === "authenticating") return reject();
      return accept({ status: "authenticating", environmentId: event.environmentId, attempt: state.attempt + 1, message: null });
    }
    case "auth_succeeded": {
      if (state.status !== "authenticating" || event.attempt !== state.attempt) return reject();
      return accept({ ...state, status: "ready", message: null });
    }
    case "auth_failed": {
      if (state.status !== "authenticating" || event.attempt !== state.attempt) return reject();
      return accept({ status: "disconnected", environmentId: state.environmentId, attempt: state.attempt, message: event.message });
    }
    case "cancel": {
      if (state.status !== "authenticating") return reject();
      return accept({ status: "disconnected", environmentId: state.environmentId, attempt: state.attempt, message: null });
    }
    case "session_expired": {
      if (state.status !== "ready") return reject();
      return accept({ ...state, status: "expired", message: event.message ?? "Your session has expired. Sign in again." });
    }
    case "disconnect": {
      if (state.status === "disconnected") return reject();
      return accept({ status: "disconnected", environmentId: null, attempt: state.attempt, message: null });
    }
  }
}

/** Queries can be sent only on a ready connection. */
export function canRunQueries(state: ConnectionState): boolean {
  return state.status === "ready";
}
