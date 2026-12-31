import type { ReactNode } from "react";
import { NARROW, useMedia } from "../useMedia";
import { MoreMenu } from "./MoreMenu";

export type ToolId =
  | "new"
  | "open"
  | "save"
  | "saveAs"
  | "saveAll"
  | "close"
  | "closeAll"
  | "cut"
  | "copy"
  | "paste"
  | "undo"
  | "redo"
  | "find"
  | "replace"
  | "zoomIn"
  | "zoomOut"
  | "wordWrap"
  | "whitespace"
  | "indentGuides"
  | "lineNumbers";

/** Line icons drawn inline (24 by 24 grid), so nothing is loaded from outside. */
const PATHS: Readonly<Record<ToolId, ReactNode>> = {
  new: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M12 11v6M9 14h6" />
    </>
  ),
  open: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  save: (
    <>
      <path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <path d="M7 3v5h8V3M7 21v-7h10v7" />
    </>
  ),
  saveAs: (
    <>
      <path d="M5 3h11l3 3v6M5 3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h6" />
      <path d="M7 3v5h8V3M7 21v-7h4M15 21l1-4 5-5 2 2-5 5z" />
    </>
  ),
  saveAll: (
    <>
      <path d="M8 3h9l3 3v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <path d="M10 3v4h6V3M3 8v11a2 2 0 0 0 2 2h11" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  closeAll: (
    <>
      <path d="M4 8l8 8M12 8l-8 8" />
      <path d="M15 5l5 5M20 5l-5 5M14 14l6 6M20 14l-6 6" />
    </>
  ),
  cut: (
    <>
      <circle cx="6" cy="18" r="3" />
      <circle cx="18" cy="18" r="3" />
      <path d="M8 16 19 3M16 16 5 3" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
    </>
  ),
  paste: (
    <>
      <path d="M9 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2" />
      <rect x="9" y="2" width="6" height="4" rx="1" />
    </>
  ),
  undo: <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  redo: <path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />,
  find: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </>
  ),
  replace: (
    <>
      <circle cx="10" cy="10" r="6" />
      <path d="m19 19-4.5-4.5M7 10h6M11 8l2 2-2 2" />
    </>
  ),
  zoomIn: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4M8 11h6M11 8v6" />
    </>
  ),
  zoomOut: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4M8 11h6" />
    </>
  ),
  wordWrap: <path d="M3 6h18M3 12h14a3 3 0 0 1 0 6h-4m0 0 2-2m-2 2 2 2M3 18h5" />,
  whitespace: (
    <>
      <path d="M5 4v16M19 4v16" strokeDasharray="2 3" />
      <path d="M8 12h8m-3-3 3 3-3 3" />
    </>
  ),
  indentGuides: <path d="M4 5h16M8 10h12M12 15h8M8 10v9M12 15v4" strokeDasharray="0" />,
  lineNumbers: (
    <>
      <path d="M10 6h10M10 12h10M10 18h10" />
      <path d="M4 5l1.5-1v5M4 11.5h3l-3 4h3M4 17.5h3v2H4" strokeWidth="1.4" />
    </>
  ),
};

function ToolIcon({ id }: { readonly id: ToolId }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[id]}
    </svg>
  );
}

export interface ToolButton {
  readonly id: ToolId;
  readonly label: string;
  /** Shown after the label in the tooltip, for example "Ctrl+S". */
  readonly shortcut?: string;
  readonly disabled?: boolean;
  /** For on/off buttons: whether it is on now. */
  readonly pressed?: boolean;
  readonly onClick: () => void;
}

interface Props {
  /** Groups of buttons; a divider is drawn between groups. */
  readonly groups: readonly (readonly ToolButton[])[];
  /** Called by the X at the right end, to hide the toolbar. */
  readonly onHide: () => void;
}

/** With little space, this many groups stay as buttons. The others go to the More menu. */
const GROUPS_WHEN_NARROW = 4;

/** The strip of icon buttons above the editor. */
export function IconToolbar({ groups, onHide }: Props) {
  const narrow = useMedia(NARROW);
  const shown = narrow ? groups.slice(0, GROUPS_WHEN_NARROW) : groups;
  const more = narrow ? groups.slice(GROUPS_WHEN_NARROW).flat() : [];
  return (
    <div className="icon-toolbar" role="toolbar" aria-label="File and editor tools">
      {shown.map((group, index) => (
        <div key={group[0]?.id ?? index} className="tool-group">
          {group.map((tool) => {
            const title = tool.shortcut === undefined ? tool.label : `${tool.label} (${tool.shortcut})`;
            return (
              <button
                key={tool.id}
                type="button"
                className={`tool-button${tool.pressed === true ? " on" : ""}`}
                title={title}
                aria-label={tool.label}
                aria-pressed={tool.pressed}
                disabled={tool.disabled === true}
                onClick={tool.onClick}
              >
                <ToolIcon id={tool.id} />
              </button>
            );
          })}
        </div>
      ))}
      {more.length > 0 ? <MoreMenu label="More tools" className="tool-button tool-more" items={more.map((tool) => ({ label: tool.label, shortcut: tool.shortcut, disabled: tool.disabled, checked: tool.pressed, onSelect: tool.onClick }))} /> : null}
      <button type="button" className="tool-button tool-hide" title="Hide the toolbar (View > Toolbar shows it again)" aria-label="Hide the toolbar" onClick={onHide}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}
