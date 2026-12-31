import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { moveInTabs } from "../listFocus";
import type { EnvironmentType } from "../../core/environments/environment";
import { EnvironmentBadge } from "./Badge";

/** The part of the page that shows the document of the active tab. */
export const DOCUMENT_PANEL_ID = "document-panel";

export interface TabView {
  readonly id: string;
  readonly title: string;
  readonly dirty: boolean;
  /** The type of the environment chosen for this tab, or null when none is chosen. */
  readonly environmentType: EnvironmentType | null;
  readonly running: boolean;
}

interface Props {
  readonly tabs: readonly TabView[];
  readonly activeId: string;
  readonly onSelect: (id: string) => void;
  readonly onClose: (id: string) => void;
  readonly onNew: () => void;
  /** Move a tab to just before another tab, or to the end when `beforeId` is null. */
  readonly onMove: (id: string, beforeId: string | null) => void;
}

export function TabStrip({ tabs, activeId, onSelect, onClose, onNew, onMove }: Props) {
  // The tab being dragged, and where it would land: before that tab (null means the end).
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropBefore, setDropBefore] = useState<string | null | undefined>(undefined);
  const finish = (): void => {
    setDragging(null);
    setDropBefore(undefined);
  };
  const list = useRef<HTMLDivElement>(null);
  // Keep the active tab in view, also after Ctrl+Tab.
  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeId]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Delete") {
      event.preventDefault();
      onClose(activeId);
    } else {
      moveInTabs(event);
    }
  };
  return (
    <div
      className="tabstrip"
      onDragOver={(event) => {
        // Over the empty space after the last tab: drop at the end.
        if (dragging === null || event.target !== event.currentTarget) return;
        event.preventDefault();
        setDropBefore(null);
      }}
      onDrop={(event) => {
        if (dragging === null || event.target !== event.currentTarget) return;
        event.preventDefault();
        onMove(dragging, null);
        finish();
      }}
    >
      <div className="tabstrip-tabs" role="tablist" ref={list} aria-label="Open documents" onKeyDown={onKeyDown}>
      {tabs.map((tab) => (
        <div
          role="presentation"
          key={tab.id}
          className={`tab${tab.id === activeId ? " active" : ""}${dragging === tab.id ? " dragging" : ""}${dragging !== null && dropBefore === tab.id ? " drop-before" : ""}`}
          draggable
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            // Some browsers will not start a drag without data.
            event.dataTransfer.setData("text/plain", tab.title);
            setDragging(tab.id);
          }}
          onDragEnd={finish}
          onDragOver={(event) => {
            if (dragging === null) return;
            event.preventDefault();
            const box = event.currentTarget.getBoundingClientRect();
            const left = event.clientX < box.left + box.width / 2;
            if (left) setDropBefore(tab.id);
            else {
              // Right half: before the next tab, or the end when this is the last one.
              const index = tabs.findIndex((t) => t.id === tab.id);
              setDropBefore(tabs[index + 1]?.id ?? null);
            }
          }}
          onDrop={(event) => {
            if (dragging === null) return;
            event.preventDefault();
            event.stopPropagation();
            if (dropBefore !== undefined) onMove(dragging, dropBefore);
            finish();
          }}
        >
          <button
            type="button"
            role="tab"
            className="tab-main"
            id={`tab-${tab.id}`}
            aria-controls={DOCUMENT_PANEL_ID}
            // One Tab stop for all the tabs. The arrow keys go to the others.
            tabIndex={tab.id === activeId ? 0 : -1}
            aria-selected={tab.id === activeId}
            onClick={() => {
              onSelect(tab.id);
            }}
          >
            <span className="tab-title">{tab.title}</span>
            {tab.dirty ? <span className="dirty-dot" role="img" aria-label="Unsaved changes" /> : null}
            {tab.running ? <span className="running-dot" role="img" aria-label="Running" /> : null}
            {tab.environmentType !== null ? <EnvironmentBadge type={tab.environmentType} /> : null}
          </button>
          <button
            type="button"
            className="tab-close"
            // For the mouse. With the keyboard: Delete on the tab, or Ctrl+W.
            tabIndex={-1}
            aria-hidden="true"
            title={`Close ${tab.title}`}
            onClick={() => {
              onClose(tab.id);
            }}
          >
            ×
          </button>
        </div>
      ))}
      </div>
      <span className={`tab-end-marker${dragging !== null && dropBefore === null ? " drop-here" : ""}`} aria-hidden="true" />
      <button type="button" className="tab tab-add" aria-label="New tab" onClick={onNew}>
        +
      </button>
    </div>
  );
}
