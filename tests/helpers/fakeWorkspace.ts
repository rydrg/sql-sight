import { EMPTY_WORKSPACE } from "../../src/core/workspace/workspace";
import type { WorkspaceSettings } from "../../src/core/workspace/workspace";
import type { WorkspaceStore } from "../../src/shell/workspaceStore";

/** A synchronous in-memory workspace store for handler tests. With `failing.now` true a write fails, but (like the real store) the change stays in memory. */
export function createFakeWorkspace(initial: WorkspaceSettings = EMPTY_WORKSPACE, failing: { now: boolean } = { now: false }): WorkspaceStore & { readonly writes: number } {
  let current = initial;
  let writes = 0;
  return {
    load: () => Promise.resolve({ damaged: false }),
    get: () => current,
    update: (change) => {
      current = change(current);
      writes += 1;
      return Promise.resolve(!failing.now);
    },
    get writes() {
      return writes;
    },
  };
}
