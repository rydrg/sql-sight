import type { TabState } from "../../core/state/tab";

interface Props {
  readonly tab: TabState;
  /** False when the tab is empty, so there is no text to keep. */
  readonly hasText: boolean;
  readonly onReload: () => void;
  readonly onKeepMine: () => void;
}

/** Shown above the editor when the tab and its file do not agree. The person chooses; nothing is overwritten silently. */
export function FileBanner({ tab, hasText, onReload, onKeepMine }: Props) {
  if (tab.status === "external_modified") {
    return (
      <div className="file-banner" role="alert">
        <span>The file on the disk is different from this tab.{tab.hasUnsavedEdits ? " If you reload, you lose your unsaved changes." : ""}</span>
        <span className="dialog-spacer" />
        <button type="button" className="btn" onClick={onReload}>
          Reload from disk
        </button>
        <button type="button" className="btn" onClick={onKeepMine}>
          Keep my version
        </button>
      </div>
    );
  }
  if (tab.status === "external_deleted") {
    return (
      <div className="file-banner" role="alert">
        <span>The file was deleted or moved. {hasText ? "The text in this tab is not saved to a file." : "SQL Sight has no copy of its text."}</span>
        <span className="dialog-spacer" />
        {hasText && (
          <button type="button" className="btn" onClick={onKeepMine}>
            Keep my text
          </button>
        )}
      </div>
    );
  }
  if (tab.status === "unreadable") {
    return (
      <div className="file-banner" role="alert">
        <span>SQL Sight could not read this file. {hasText ? "This tab shows your unsaved text. " : ""}You cannot save to the file until SQL Sight can read it.</span>
        <span className="dialog-spacer" />
        <button type="button" className="btn" onClick={onReload}>
          Try again
        </button>
      </div>
    );
  }
  return null;
}
