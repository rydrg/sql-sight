import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, RefObject } from "react";
import type { AutosaveCopyInfo } from "../core/ipc/contracts";
import { onBeforeClose, onFilesChanged } from "./client";
import { useClient } from "./clientContext";
import { baseName, isChangedFile, needsAutosave, planAutosave, sessionFromDocs } from "./logic/documents";
import type { AutosaveProgress, DocumentsAction, DocumentsState } from "./logic/documents";
import { findLeftovers, openLeftovers, restoreTabs } from "./logic/restore";

const SESSION_DELAY_MS = 400;
const AUTOSAVE_DELAY_MS = 1000;
/** How long to wait before a failed autosave is tried again without new typing. */
const AUTOSAVE_RETRY_MS = 5000;
/** A slow safety net: the folder watcher reports changes at once, but Windows watchers can miss events. */
const FILE_CHECK_MS = 30_000;
/** On close: time for the last key press to reach the tab before its text is saved. */
const SETTLE_MS = 50;

export interface Persistence {
  /** What autosave has really written, and what failed. */
  readonly autosave: AutosaveProgress;
  /** How many autosave copies belong to no open tab. */
  readonly leftovers: number;
  /** Open those copies as tabs. */
  readonly openLeftovers: () => Promise<void>;
  /** Hide the offer. The copies stay on the disk, and the next start offers them again. */
  readonly dismissLeftovers: () => void;
  /** Keep the text of a tab whose file changed or is gone. The question comes back only after a new change. */
  readonly keepMine: (docId: string, path: string) => Promise<void>;
}

/**
 * Brings back the tabs of the last session once, then keeps three things up to
 * date: the session file (which tabs are open), the autosave copies (unsaved
 * text) and the check for files changed by other programs. Nothing is saved
 * before the restore has finished, so the first empty tab can never overwrite
 * the saved session. When the window closes, everything still waiting is saved first.
 */
export function usePersistence(documents: DocumentsState, dispatch: Dispatch<DocumentsAction>, onProblem: (text: string) => void, askAboutFiles: RefObject<() => Promise<boolean>>): Persistence {
  const client = useClient();
  const [restored, setRestored] = useState(false);
  const latest = useRef(documents);
  latest.current = documents;
  const written = useRef(new Map<string, string>());
  const started = useRef(false);
  const [autosave, setAutosave] = useState<AutosaveProgress>({ written: new Map(), failed: new Set() });
  const [retry, setRetry] = useState(0);
  const [leftovers, setLeftovers] = useState<readonly AutosaveCopyInfo[]>([]);

  // 1. Restore, once.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const session = await client.getSession({});
      const started = await client.getStartupNotes({});
      if (started.ok) for (const note of started.value.notes) onProblem(note);
      if (!session.ok) onProblem(`${session.error.message} SQL Sight started with a new tab.`);
      const saved = session.ok ? session.value : null;
      const { docs, withCopy, problems } = await restoreTabs(client, saved?.tabs ?? [], () => crypto.randomUUID());
      for (const problem of problems) onProblem(problem);
      if (docs.length > 0) {
        dispatch({ type: "restore", docs, activeId: saved?.activeTabId ?? "" });
        // What autosave already holds does not need writing again.
        for (const d of docs) if (withCopy.has(d.id)) written.current.set(d.id, d.text);
      }
      setLeftovers(await findLeftovers(client, new Set(docs.map((d) => d.id))));
      setAutosave({ written: new Map(written.current), failed: new Set() });
      setRestored(true);
    })();
  }, [client, dispatch, onProblem]);

  // 2. Save the session when the tabs, their files or their environments change.
  const sessionSignature = JSON.stringify(sessionFromDocs(documents));
  useEffect(() => {
    if (!restored) return;
    const timer = window.setTimeout(() => {
      void client.saveSession({ session: sessionFromDocs(latest.current) });
    }, SESSION_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [client, restored, sessionSignature]);

  // 3. Keep autosave copies of unsaved text. One pass at a time. True when every tab's text is written.
  const passes = useRef<Promise<unknown>>(Promise.resolve());
  const saveCopies = useCallback((): Promise<boolean> => {
    const pass = passes.current.then(async () => {
      const failed = new Set<string>();
      for (const step of planAutosave(latest.current.docs, written.current)) {
        if (step.type === "write") {
          const answer = await client.writeAutosave({ docId: step.docId, kind: step.kind, text: step.text, ...(step.filePath === null ? {} : { filePath: step.filePath }) });
          if (answer.ok) written.current.set(step.docId, step.text);
          else failed.add(step.docId);
        } else {
          const answer = await client.clearAutosave({ docId: step.docId });
          if (answer.ok) written.current.delete(step.docId);
        }
      }
      setAutosave({ written: new Map(written.current), failed });
      return failed.size === 0;
    });
    passes.current = pass;
    return pass;
  }, [client]);
  useEffect(() => {
    if (!restored) return;
    const timer = window.setTimeout(() => void saveCopies(), AUTOSAVE_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [saveCopies, restored, documents.docs, retry]);

  // A failed copy is tried again until it works, also when nobody types.
  useEffect(() => {
    if (autosave.failed.size === 0) return;
    const timer = window.setTimeout(() => {
      setRetry((n) => n + 1);
    }, AUTOSAVE_RETRY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [autosave]);

  // 4. The window is closing: save what the timers above still wait for, then tell the shell.
  useEffect(
    () =>
      onBeforeClose((mayAsk) => {
        const settle = (): Promise<unknown> => new Promise((resolve) => window.setTimeout(resolve, SETTLE_MS));
        const saveNow = async (): Promise<boolean> => (await Promise.all([saveCopies(), client.saveSession({ session: sessionFromDocs(latest.current) })]))[0];
        void (async () => {
          await settle();
          // Before the restore is done there is a saved session to protect, so nothing is written.
          if (!restored) {
            await client.readyToClose({ answer: latest.current.docs.some(needsAutosave) ? "failed" : "saved" });
            return;
          }
          if (mayAsk && latest.current.docs.some(isChangedFile)) {
            // First, so the shell does not think that the page hangs.
            await client.readyToClose({ answer: "waiting" });
            // The question can stay open for a long time, so the copies are written before it.
            await saveNow();
            if (!(await askAboutFiles.current())) {
              await client.readyToClose({ answer: "cancelled" });
              return;
            }
            await settle();
          }
          await client.readyToClose({ answer: (await saveNow()) ? "saved" : "failed" });
        })();
      }),
    [client, restored, saveCopies, askAboutFiles],
  );

  // How many times the person kept their own text. A check that started before such a decision is out of date.
  const decisions = useRef(0);
  const keepMine = async (docId: string, path: string): Promise<void> => {
    // In turn with the autosave passes: the copy must be written again, with the file as it is now as its source.
    const turn = passes.current.then(async () => {
      const answer = await client.acceptFile({ path });
      if (answer.ok) written.current.set(docId, "");
      return answer;
    });
    passes.current = turn;
    const answer = await turn;
    if (!answer.ok) {
      onProblem(`${baseName(path)}: ${answer.error.message}`);
      return;
    }
    decisions.current += 1;
    dispatch({ type: "keepMine", id: docId });
  };

  // 5. Notice files changed or removed by other programs: when the shell's folder watcher says so, when the window is focused again, and every half minute.
  useEffect(() => {
    if (!restored) return;
    const check = async (): Promise<void> => {
      // A deleted file is checked too: it can come back, for example with its drive.
      const watched = latest.current.docs.filter((d) => d.filePath !== null && (d.tab.status === "clean" || d.tab.status === "dirty" || d.tab.status === "external_deleted"));
      if (watched.length === 0) return;
      const before = decisions.current;
      const answer = await client.checkFiles({ paths: watched.flatMap((d) => (d.filePath === null ? [] : [d.filePath])) });
      if (!answer.ok || decisions.current !== before) return;
      for (const { path, state } of answer.value.states) {
        const doc = watched.find((d) => d.filePath === path);
        if (doc === undefined) continue;
        if (state === "modified") dispatch({ type: "external", id: doc.id, kind: "modified" });
        else if (state === "deleted") dispatch({ type: "external", id: doc.id, kind: "deleted" });
      }
    };
    const timer = window.setInterval(() => void check(), FILE_CHECK_MS);
    const onFocus = (): void => void check();
    window.addEventListener("focus", onFocus);
    const stopListening = onFilesChanged(() => void check());
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      stopListening();
    };
  }, [client, dispatch, restored]);

  return {
    autosave,
    keepMine,
    leftovers: leftovers.length,
    openLeftovers: async () => {
      setLeftovers([]);
      const { docs, withCopy, problems } = await openLeftovers(client, leftovers, latest.current.docs, () => crypto.randomUUID());
      for (const problem of problems) onProblem(problem);
      // Empty: each copy is written again as this tab's own, or removed with the tab.
      for (const id of withCopy) written.current.set(id, "");
      dispatch({ type: "recover", docs });
    },
    dismissLeftovers: () => {
      setLeftovers([]);
    },
  };
}
