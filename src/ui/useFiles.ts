import { useCallback, useRef, useState } from "react";
import type { Dispatch } from "react";
import { useClient } from "./clientContext";
import { baseName } from "./logic/documents";
import type { DocumentsAction, DocumentsState } from "./logic/documents";

interface Options {
  readonly documents: DocumentsState;
  readonly dispatch: Dispatch<DocumentsAction>;
  /** Shown briefly in the status bar. */
  readonly notify: (text: string) => void;
  /** Shown until the person closes it. */
  readonly onProblem: (text: string) => void;
  /** Called after a file was opened or saved, so the recent list refreshes. */
  readonly onFilesChanged: () => void;
}

export interface FileActions {
  readonly openWithDialog: () => Promise<void>;
  readonly openPath: (path: string) => Promise<void>;
  /** Gives the text that is now in the file, or null when nothing was saved: it failed, or the person cancelled. */
  readonly save: (docId: string) => Promise<string | null>;
  readonly saveAs: (docId: string) => Promise<string | null>;
  readonly reload: (docId: string) => Promise<void>;
  /** A tab whose file changed outside the app, waiting for the person to confirm replacing it. */
  readonly overwriteFor: string | null;
  readonly confirmOverwrite: () => void;
  readonly cancelOverwrite: () => void;
}

/** Open, save and reload files. The shell checks every path and refuses to overwrite a file that changed outside the app. */
export function useFiles({ documents, dispatch, notify, onProblem, onFilesChanged }: Options): FileActions {
  const client = useClient();
  const latest = useRef(documents);
  latest.current = documents;
  const [overwriteFor, setOverwriteFor] = useState<string | null>(null);
  // The save that waits for the answer to "Replace the file on disk?".
  const answerOverwrite = useRef<((replace: boolean) => void) | null>(null);
  const settleOverwrite = useCallback((replace: boolean): void => {
    const waiting = answerOverwrite.current;
    answerOverwrite.current = null;
    setOverwriteFor(null);
    waiting?.(replace);
  }, []);
  const askOverwrite = useCallback(
    (docId: string): Promise<boolean> => {
      settleOverwrite(false);
      return new Promise((resolve) => {
        answerOverwrite.current = resolve;
        setOverwriteFor(docId);
      });
    },
    [settleOverwrite],
  );

  const activeEnvironment = (): string | null => latest.current.docs.find((d) => d.id === latest.current.activeId)?.environmentId ?? null;

  const open = useCallback(
    async (path: string | null) => {
      if (path !== null) {
        const already = latest.current.docs.find((d) => d.filePath?.toLowerCase() === path.toLowerCase());
        if (already !== undefined) {
          dispatch({ type: "activate", id: already.id });
          return;
        }
      }
      const answer = await client.openFile({ path });
      if (!answer.ok) {
        onProblem(path === null ? answer.error.message : `${baseName(path)}: ${answer.error.message}`);
        return;
      }
      const opened = answer.value.opened;
      if (opened === null) return;
      dispatch({ type: "open", id: crypto.randomUUID(), path: opened.path, text: opened.text, environmentId: activeEnvironment() });
      onFilesChanged();
    },
    [client, dispatch, onProblem, onFilesChanged],
  );

  const write = useCallback(
    async (docId: string, options: { readonly asNew: boolean; readonly overwrite: boolean }): Promise<string | null> => {
      const doc = latest.current.docs.find((d) => d.id === docId);
      if (doc === undefined) return null;
      // Nobody has seen the text of this file, so it is not replaced.
      if (!options.asNew && doc.tab.status === "unreadable") {
        onProblem(`${doc.title} was not saved, because SQL Sight could not read the file. Use Try again above the editor, or use Save as.`);
        return null;
      }
      const flagged = doc.tab.status === "external_modified" || doc.tab.status === "external_deleted";
      // A normal Save on a flagged tab asks first; the shell would refuse it anyway.
      if (!options.asNew && doc.filePath !== null && flagged && !options.overwrite) {
        return (await askOverwrite(docId)) ? write(docId, { asNew: false, overwrite: true }) : null;
      }
      const savedText = doc.text;
      const answer = await client.saveFile({
        path: options.asNew ? null : doc.filePath,
        text: savedText,
        suggestedName: doc.filePath === null ? `${doc.title}.sql` : baseName(doc.filePath),
        ...(options.overwrite ? { overwriteExternal: true } : {}),
      });
      if (!answer.ok) {
        if (answer.error.kind === "external_change") {
          // The shell noticed a change the check had not yet: flag the tab and ask.
          dispatch({ type: "external", id: docId, kind: answer.error.message.includes("deleted") ? "deleted" : "modified" });
          return (await askOverwrite(docId)) ? write(docId, { asNew: false, overwrite: true }) : null;
        }
        onProblem(`${doc.title}: ${answer.error.message}`);
        return null;
      }
      if (answer.value.path === null) return null; // the dialog was cancelled
      dispatch({ type: "saved", id: docId, path: answer.value.path, savedText });
      notify(`Saved ${baseName(answer.value.path)}.`);
      onFilesChanged();
      return savedText;
    },
    [askOverwrite, client, dispatch, notify, onProblem, onFilesChanged],
  );

  const reload = useCallback(
    async (docId: string) => {
      const doc = latest.current.docs.find((d) => d.id === docId);
      if (doc?.filePath == null) return;
      const answer = await client.readFile({ path: doc.filePath });
      if (!answer.ok) {
        if (answer.error.kind === "not_found") dispatch({ type: "external", id: docId, kind: "deleted" });
        onProblem(`${doc.title}: ${answer.error.message}`);
        return;
      }
      dispatch({ type: doc.tab.status === "unreadable" ? "readAgain" : "reloaded", id: docId, text: answer.value.text });
    },
    [client, dispatch, onProblem],
  );

  return {
    openWithDialog: () => open(null),
    openPath: (path) => open(path),
    save: (docId) => write(docId, { asNew: false, overwrite: false }),
    saveAs: (docId) => write(docId, { asNew: true, overwrite: false }),
    reload,
    overwriteFor,
    confirmOverwrite: () => {
      settleOverwrite(true);
    },
    cancelOverwrite: () => {
      settleOverwrite(false);
    },
  };
}
