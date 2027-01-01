import { useCallback, useEffect, useReducer, useRef } from "react";
import type { BindValue } from "../core/binds/binds";
import type { RunQuery } from "../core/sql/statements";
import { unpackResult } from "../core/results/resultWork";
import { useClient } from "./clientContext";
import { reduceRuns } from "./logic/runState";
import type { RunEnvironment, Runs } from "./logic/runState";

/** A row limit and timeout for one run. */
export interface RunLimits {
  readonly rowLimit?: number;
  readonly timeoutSeconds?: number;
}

export interface Runner {
  readonly runs: Runs;
  /** `limits` replace the settings' row limit and timeout for this one run. Resolves to the kind of failure, or null. */
  readonly run: (docId: string, environment: RunEnvironment, query: RunQuery, binds: Readonly<Record<string, BindValue>>, limits?: RunLimits) => Promise<string | null>;
  /** Ask the shell to stop this tab's running query. */
  readonly stop: (docId: string) => void;
  /** Forget a tab's run (when the tab closes), stopping it first if it is still running. */
  readonly drop: (docId: string) => void;
}

/** Runs queries per tab. Each tab has its own run state; results stay in memory only. */
export function useRunner(): Runner {
  const client = useClient();
  const [runs, dispatch] = useReducer(reduceRuns, {});
  const latest = useRef<Runs>(runs);
  useEffect(() => {
    latest.current = runs;
  }, [runs]);

  const run = useCallback<Runner["run"]>(
    async (docId, environment, query, binds, limits) => {
      if (latest.current[docId]?.status === "running") return null;
      const requestId = crypto.randomUUID();
      dispatch({ docId, event: { type: "start", query, requestId, environment: { id: environment.id, name: environment.name, type: environment.type }, nowMs: Date.now() } });
      const answer = await client.runQuery({ requestId, environmentId: environment.id, tabId: docId, sql: query.sql, binds, ...(limits?.rowLimit === undefined ? {} : { rowLimit: limits.rowLimit }), ...(limits?.timeoutSeconds === undefined ? {} : { timeoutSeconds: limits.timeoutSeconds }) });
      dispatch({
        docId,
        event: answer.ok
          ? { type: "succeed", requestId, resultId: answer.value.resultId, result: unpackResult(answer.value.packed), durationMs: answer.value.durationMs }
          : { type: "fail", requestId, kind: answer.error.kind, message: answer.error.message },
      });
      if (answer.ok && answer.value.droppedResults.length > 0) dispatch({ dropped: answer.value.droppedResults });
      return answer.ok ? null : answer.error.kind;
    },
    [client],
  );

  const stop = useCallback(
    (docId: string) => {
      const state = latest.current[docId];
      if (state?.status === "running") void client.cancelQuery({ requestId: state.requestId });
    },
    [client],
  );

  const drop = useCallback(
    (docId: string) => {
      stop(docId);
      dispatch({ docId, drop: true });
    },
    [stop],
  );

  return { runs, run, stop, drop };
}
