import { useRef } from "react";
import { SHORTCUT_GROUPS } from "../logic/shortcuts";
import { AppDialog } from "./AppDialog";

/** Help, Keyboard Shortcuts: every key of the app. */
export function ShortcutsDialog({ onClose }: { readonly onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  return (
    <AppDialog title="Keyboard Shortcuts" initialFocus={close} onClose={onClose}>
      {/* A Tab stop, so the arrow keys can scroll the list. */}
      <div className="shortcuts-scroll" role="region" aria-label="List of keyboard shortcuts" tabIndex={0}>
        {SHORTCUT_GROUPS.map((group) => (
          <table key={group.title} className="table shortcuts">
            <caption>{group.title}</caption>
            <tbody>
              {group.shortcuts.map((s) => (
                <tr key={s.keys}>
                  <th scope="row">{s.keys}</th>
                  <td>{s.does}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
      <div className="dialog-actions">
        <span className="dialog-spacer" />
        <button type="button" className="btn btn-primary" ref={close} onClick={onClose}>
          Close
        </button>
      </div>
    </AppDialog>
  );
}
