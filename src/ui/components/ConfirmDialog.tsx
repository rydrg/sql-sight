import { useId, useRef } from "react";
import { AppDialog } from "./AppDialog";

interface Props {
  readonly title: string;
  /** One paragraph, or more than one. */
  readonly message: string | readonly string[];
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  /** True when going on is the safe choice. Otherwise the main button, with the focus, is the one that cancels. */
  readonly confirmIsMain?: boolean;
}

/** A small yes/no question. Escape means no. */
export function ConfirmDialog({ title, message, confirmLabel, cancelLabel, onConfirm, onCancel, confirmIsMain = false }: Props) {
  const id = useId();
  const main = useRef<HTMLButtonElement>(null);
  return (
    <AppDialog title={title} alert className="dialog-small" describedBy={id} initialFocus={main} onClose={onCancel}>
      <div id={id}>
        {(typeof message === "string" ? [message] : message).map((text) => (
          <p key={text}>{text}</p>
        ))}
      </div>
      <div className="dialog-actions">
        <span className="dialog-spacer" />
        <button type="button" className={confirmIsMain ? "btn" : "btn btn-primary"} ref={confirmIsMain ? undefined : main} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button type="button" className={confirmIsMain ? "btn btn-primary" : "btn"} ref={confirmIsMain ? main : undefined} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </AppDialog>
  );
}
