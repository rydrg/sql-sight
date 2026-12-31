import { useEffect, useRef, useState } from "react";
import type { ColumnDetail } from "../core/ipc/contracts";
import { useClient } from "./clientContext";

export type DetailsState =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly kind: "TABLE" | "VIEW" | null; readonly columns: readonly ColumnDetail[] }
  | { readonly status: "error"; readonly message: string };

interface Found {
  readonly kind: "TABLE" | "VIEW" | null;
  readonly columns: readonly ColumnDetail[];
}

/**
 * The columns of one table or view with their types and keys. Looked up on the tenant when a name is chosen
 * and remembered for this session only; none of it is saved on disk.
 */
export function useColumnDetails(environmentId: string | null, table: string | null): DetailsState {
  const client = useClient();
  const cache = useRef(new Map<string, Found>());
  const [state, setState] = useState<DetailsState>({ status: "idle" });

  useEffect(() => {
    if (environmentId === null || table === null) {
      setState({ status: "idle" });
      return;
    }
    const key = `${environmentId}|${table}`;
    const known = cache.current.get(key);
    if (known !== undefined) {
      setState({ status: "ready", ...known });
      return;
    }
    let current = true;
    const requestId = crypto.randomUUID();
    setState({ status: "loading" });
    void client.getColumnDetails({ requestId, environmentId, table }).then((answer) => {
      if (!current) return;
      if (!answer.ok) {
        setState({ status: "error", message: answer.error.message });
        return;
      }
      cache.current.set(key, answer.value);
      setState({ status: "ready", ...answer.value });
    });
    return () => {
      current = false;
      void client.cancelQuery({ requestId });
    };
  }, [client, environmentId, table]);

  return state;
}
