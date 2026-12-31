import { useCallback, useEffect, useState } from "react";
import type { WorkspaceView } from "../core/ipc/contracts";
import { useClient } from "./clientContext";

const EMPTY: WorkspaceView = { pinned: [], recent: [] };

/** Pinned folders (with their files) and recent files, from the shell. */
export function useWorkspace(onProblem: (message: string) => void): {
  readonly view: WorkspaceView;
  readonly reload: () => Promise<void>;
  readonly pin: () => Promise<void>;
  readonly unpin: (path: string) => Promise<void>;
  readonly clearRecent: () => Promise<void>;
} {
  const client = useClient();
  const [view, setView] = useState<WorkspaceView>(EMPTY);

  const apply = useCallback(
    (answer: { readonly ok: true; readonly value: WorkspaceView } | { readonly ok: false; readonly error: { readonly message: string } }): void => {
      if (answer.ok) setView(answer.value);
      else onProblem(answer.error.message);
    },
    [onProblem],
  );

  const reload = useCallback(async () => {
    apply(await client.getWorkspace({}));
  }, [client, apply]);
  const pin = useCallback(async () => {
    apply(await client.pinFolder({}));
  }, [client, apply]);
  const unpin = useCallback(
    async (path: string) => {
      apply(await client.unpinFolder({ path }));
    },
    [client, apply],
  );

  const clearRecent = useCallback(async () => {
    apply(await client.clearRecentFiles({}));
  }, [client, apply]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { view, reload, pin, unpin, clearRecent };
}
