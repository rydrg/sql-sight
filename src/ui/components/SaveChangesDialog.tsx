import { useId, useRef } from "react";
import { AppDialog } from "./AppDialog";

interface Props {
  readonly title: string;
  readonly message: string;
  /** "Save", or "Save all" for more than one tab. */
  readonly saveLabel: string;
  /** "Don't save" when this is not given. */
  readonly discardLabel?: string;
  readonly onSave: () => void;
  readonly onDiscard: () => void;
  readonly onCancel: () => void;
}

/** Asked before text that is not in a file is closed. Enter saves, and Escape keeps the tab open. */
export function SaveChangesDialog({ title, message, saveLabel, discardLabel = "Don't save", onSave, onDiscard, onCancel }: Props) {
  const id = useId();
  const save = useRef<HTMLButtonElement>(null);
  return (
    <AppDialog title={title} alert className="dialog-small" describedBy={id} initialFocus={save} onClose={onCancel}>
      <p id={id}>{message}</p>
      <div className="dialog-actions">
        <span className="dialog-spacer" />
        <button type="button" className="btn btn-primary" ref={save} onClick={onSave}>
          {saveLabel}
        </button>
        <button type="button" className="btn" onClick={onDiscard}>
          {discardLabel}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </AppDialog>
  );
}
