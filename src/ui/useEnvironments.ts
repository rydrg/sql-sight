import { useCallback, useEffect, useState } from "react";
import type { EnvironmentSummary } from "../core/ipc/contracts";
import { useClient } from "./clientContext";

export type EnvironmentsState =
  | { readonly status: "loading"; readonly environments: readonly EnvironmentSummary[] }
  | { readonly status: "ready"; readonly environments: readonly EnvironmentSummary[] }
  | { readonly status: "error"; readonly environments: readonly EnvironmentSummary[]; readonly message: string };

/** The saved environments, loaded once and again whenever `reload` is called. */
export function useEnvironments(): { readonly state: EnvironmentsState; readonly reload: () => Promise<void> } {
  const client = useClient();
  const [state, setState] = useState<EnvironmentsState>({ status: "loading", environments: [] });

  const reload = useCallback(async () => {
    const answer = await client.listEnvironments({});
    setState((previous) =>
      answer.ok
        ? { status: "ready", environments: answer.value.environments }
        : { status: "error", environments: previous.environments, message: answer.error.message },
    );
  }, [client]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { state, reload };
}
