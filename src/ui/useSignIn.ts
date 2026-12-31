import { useCallback, useEffect, useState } from "react";
import type { SignInState } from "../core/ipc/contracts";
import { useClient } from "./clientContext";

export interface SignInApi {
  /** Browser sign-in state of an environment. Null means signed out (or not a browser sign-in environment). */
  readonly stateOf: (environmentId: string) => SignInState | null;
  /** Open the sign-in window. Resolves to a problem message, or null once the window has ended. */
  readonly signIn: (environmentId: string) => Promise<string | null>;
  readonly signOut: (environmentId: string) => Promise<void>;
  /** Ask the shell again, for example after a query was refused. */
  readonly refresh: () => Promise<void>;
}

/** Who is signed in through the browser window. The sessions live in the shell, in memory only. */
export function useSignIn(): SignInApi {
  const client = useClient();
  const [states, setStates] = useState<ReadonlyMap<string, SignInState>>(new Map());

  const refresh = useCallback(async () => {
    const answer = await client.getSignInStatus({});
    if (answer.ok) setStates(new Map(answer.value.statuses.map((s) => [s.environmentId, s.state])));
  }, [client]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const signIn = useCallback(
    async (environmentId: string): Promise<string | null> => {
      const answer = await client.signIn({ environmentId });
      await refresh();
      return answer.ok ? null : answer.error.message;
    },
    [client, refresh],
  );

  const signOut = useCallback(
    async (environmentId: string): Promise<void> => {
      await client.signOut({ environmentId });
      await refresh();
    },
    [client, refresh],
  );

  const stateOf = useCallback((environmentId: string) => states.get(environmentId) ?? null, [states]);
  return { stateOf, signIn, signOut, refresh };
}
