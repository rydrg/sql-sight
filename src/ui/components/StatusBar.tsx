import type { AutosaveStatus } from "../logic/documents";
import { describeStats, useEditorStats } from "../logic/editorStats";

interface Props {
  /** For example "Connected to DEV14 (TEST)" or "No environment chosen". */
  readonly connection: string;
  /** What is specific to the view on screen: a short message, or a count of cached names. */
  readonly indicator: string;
  /** The real state of autosave. */
  readonly autosave: AutosaveStatus;
  /** Show the editor's counters (length, lines, cursor, selection) on the right. Only while the editor is on screen. */
  readonly showEditorStats: boolean;
}

const AUTOSAVE_TEXT: Record<Exclude<AutosaveStatus, "none">, string> = { saving: "Saving…", saved: "Autosaved", failed: "Autosave failed" };

/** Pipe-separated facts at the bottom: the environment, the safety mode and something about the view. */
export function StatusBar({ connection, indicator, autosave, showEditorStats }: Props) {
  const stats = useEditorStats();
  const text = showEditorStats && stats !== null ? describeStats(stats) : null;
  return (
    <footer className="statusbar" aria-label="Status bar" data-region="status" tabIndex={-1}>
      <span>{connection}</span>
      <span className="statusbar-pipe" aria-hidden="true">|</span>
      <span>SELECT only</span>
      {indicator !== "" ? (
        <span className="statusbar-pipe" aria-hidden="true">
          |
        </span>
      ) : null}
      <span className="statusbar-message" role="status" aria-live="polite">
        {indicator}
      </span>
      {autosave !== "none" ? (
        <>
          <span className="statusbar-pipe" aria-hidden="true">
            |
          </span>
          {/* Only a failure is announced: "Saving" and "Autosaved" change with every pause in typing. */}
          {autosave === "failed" ? (
            <span className="statusbar-error" role="alert">
              {AUTOSAVE_TEXT.failed}. Save your work to a file.
            </span>
          ) : (
            <span>{AUTOSAVE_TEXT[autosave]}</span>
          )}
        </>
      ) : null}
      {text !== null ? (
        <span className="statusbar-stats">
          <span>{text.size}</span>
          <span className="statusbar-pipe" aria-hidden="true">|</span>
          <span>{text.position}</span>
        </span>
      ) : null}
    </footer>
  );
}
