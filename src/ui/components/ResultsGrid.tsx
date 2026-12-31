import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent } from "react";
import type { QueryResult } from "../../core/bip/rowset";
import { columnWidths } from "../logic/grid";
import type { SortState } from "../logic/grid";

export interface CellPosition {
  /** Position in the rows being shown (not the position in the full result). */
  readonly row: number;
  readonly column: number;
}

interface Props {
  readonly result: QueryResult;
  /** Which rows to show and in what order: positions in `result.rows`. */
  readonly order: readonly number[];
  readonly sort: SortState | null;
  readonly selected: CellPosition | null;
  readonly onSort: (column: number) => void;
  readonly onSelect: (position: CellPosition) => void;
  /** Ctrl+C with a cell selected. */
  readonly onCopyCell: () => void;
}

const ROW_PX = 26;
const HEADER_PX = 30;
const GUTTER_PX = 56;
const MIN_COLUMN_PX = 40;
const MAX_COLUMN_PX = 1200;
const WIDTH_STEP_PX = 20;

/**
 * A grid that only draws the rows and columns that are on screen, so a result of
 * 100,000 rows by 20 columns costs the same to display as one of 50 rows. Built
 * on the scroll position of one container; the header and the row numbers stay in view.
 */
export function ResultsGrid({ result, order, sort, selected, onSort, onSelect, onCopyCell }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const autoWidths = useMemo(() => columnWidths(result), [result]);
  // Widths the person set by dragging a header edge. A new result starts with the automatic widths again.
  const [dragged, setDragged] = useState<Readonly<Record<number, number>>>({});
  useEffect(() => {
    setDragged({});
  }, [result]);
  const widths = useMemo(() => autoWidths.map((w, i) => dragged[i] ?? w), [autoWidths, dragged]);
  const resizing = useRef<{ readonly column: number; readonly pointer: number; readonly width: number } | null>(null);
  const rows = useVirtualizer({
    count: order.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_PX,
    overscan: 12,
    scrollPaddingStart: HEADER_PX,
  });
  const columns = useVirtualizer({
    horizontal: true,
    count: result.columns.length,
    getScrollElement: () => scroller.current,
    estimateSize: (index) => widths[index] ?? 120,
    overscan: 3,
    scrollPaddingStart: GUTTER_PX,
  });
  // The virtualizer keeps measured sizes; tell it when a width changed.
  useEffect(() => {
    columns.measure();
  }, [widths]);
  const id = useId();
  const headId = (column: number): string => `${id}-h${String(column)}`;
  const cellId = (row: number, column: number): string => `${id}-r${String(row)}c${String(column)}`;
  // The column name that the arrow keys are on, or null while they are in the rows.
  const [headAt, setHeadAt] = useState<number | null>(null);
  const totalWidth = GUTTER_PX + columns.getTotalSize();

  const moveHead = (column: number): void => {
    const next = Math.max(0, Math.min(result.columns.length - 1, column));
    setHeadAt(next);
    columns.scrollToIndex(next, { align: "auto" });
  };
  const move = (row: number, column: number): void => {
    setHeadAt(null);
    const next = { row: Math.max(0, Math.min(order.length - 1, row)), column: Math.max(0, Math.min(result.columns.length - 1, column)) };
    onSelect(next);
    rows.scrollToIndex(next.row, { align: "auto" });
    columns.scrollToIndex(next.column, { align: "auto" });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (order.length === 0 || result.columns.length === 0) return;
    const at = selected ?? { row: 0, column: 0 };
    // Alt and the arrow keys change the width of the column that is selected.
    if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      const column = headAt ?? at.column;
      const width = (widths[column] ?? MIN_COLUMN_PX) + (event.key === "ArrowRight" ? WIDTH_STEP_PX : -WIDTH_STEP_PX);
      setDragged((current) => ({ ...current, [column]: Math.min(MAX_COLUMN_PX, Math.max(MIN_COLUMN_PX, width)) }));
      event.preventDefault();
      return;
    }
    if (headAt !== null) {
      const handled = ((): boolean => {
        switch (event.key) {
          case "ArrowLeft":
            moveHead(headAt - 1);
            return true;
          case "ArrowRight":
            moveHead(headAt + 1);
            return true;
          case "Home":
            moveHead(0);
            return true;
          case "End":
            moveHead(result.columns.length - 1);
            return true;
          case "ArrowDown":
          case "PageDown":
            move(0, headAt);
            return true;
          case "Enter":
          case " ":
            onSort(headAt);
            return true;
          default:
            return event.key === "ArrowUp" || event.key === "PageUp";
        }
      })();
      if (handled) event.preventDefault();
      return;
    }
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 300) / ROW_PX) - 2);
    const handled = ((): boolean => {
      switch (event.key) {
        case "ArrowDown":
          move(selected === null ? 0 : at.row + 1, at.column);
          return true;
        case "ArrowUp":
          if (at.row === 0) moveHead(at.column);
          else move(at.row - 1, at.column);
          return true;
        case "ArrowRight":
          move(at.row, selected === null ? 0 : at.column + 1);
          return true;
        case "ArrowLeft":
          move(at.row, at.column - 1);
          return true;
        case "PageDown":
          move(at.row + page, at.column);
          return true;
        case "PageUp":
          move(at.row - page, at.column);
          return true;
        case "Home":
          move(event.ctrlKey ? 0 : at.row, 0);
          return true;
        case "End":
          move(event.ctrlKey ? order.length - 1 : at.row, result.columns.length - 1);
          return true;
        case "c":
        case "C":
          if (event.ctrlKey && selected !== null) {
            onCopyCell();
            return true;
          }
          return false;
        default:
          return false;
      }
    })();
    if (handled) event.preventDefault();
  };

  // Coming in with the keyboard: start on the first cell, so a screen reader has something to read.
  const onFocus = (event: FocusEvent<HTMLDivElement>): void => {
    if (selected === null && headAt === null && event.target === event.currentTarget && event.target.matches(":focus-visible")) move(0, 0);
  };

  // The current cell, for screen readers. Only while it is drawn: an ID that is not on the page says nothing.
  const shownColumns = columns.getVirtualItems();
  const shownRows = rows.getVirtualItems();
  const isShown = (column: number): boolean => shownColumns.some((c) => c.index === column);
  const activeCell = ((): string | undefined => {
    if (headAt !== null) return isShown(headAt) ? headId(headAt) : undefined;
    if (selected === null || !isShown(selected.column) || !shownRows.some((r) => r.index === selected.row)) return undefined;
    return cellId(selected.row, selected.column);
  })();

  return (
    <div
      ref={scroller}
      className="grid-scroll"
      role="grid"
      tabIndex={0}
      data-region-focus
      aria-label="Query results"
      aria-activedescendant={activeCell}
      aria-rowcount={order.length + 1}
      // The row numbers are the first column.
      aria-colcount={result.columns.length + 1}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
    >
      <div className="grid-canvas" style={{ width: totalWidth, height: HEADER_PX + rows.getTotalSize() }}>
        <div className="grid-header" role="row" aria-rowindex={1} style={{ height: HEADER_PX, width: totalWidth }}>
          <div className="grid-gutter grid-gutter-head" role="columnheader" aria-colindex={1} aria-label="Row number" style={{ width: GUTTER_PX, height: HEADER_PX }}>
            #
          </div>
          {shownColumns.map((vc) => {
            const name = result.columns[vc.index] ?? "";
            const sorted = sort?.column === vc.index ? sort.direction : null;
            return (
              <div
                key={vc.key}
                id={headId(vc.index)}
                role="columnheader"
                aria-colindex={vc.index + 2}
                aria-sort={sorted === null ? "none" : sorted === "asc" ? "ascending" : "descending"}
                className={`grid-head-cell${headAt === vc.index ? " selected" : ""}`}
                style={{ left: GUTTER_PX + vc.start, width: vc.size, height: HEADER_PX }}
              >
                {/* Not a Tab stop: the arrow keys come here, and Enter sorts. */}
                <button
                  type="button"
                  tabIndex={-1}
                  className="grid-head-button"
                  title={`Sort by ${name}`}
                  onClick={() => {
                    setHeadAt(vc.index);
                    onSort(vc.index);
                    scroller.current?.focus();
                  }}
                >
                  <span className="grid-head-text">{name}</span>
                  <span aria-hidden="true">{sorted === null ? "" : sorted === "asc" ? " ▲" : " ▼"}</span>
                </button>
              </div>
            );
          })}
        </div>
        {/* For the mouse only, and outside the header row, which may hold only column names. */}
        <div className="grid-resizers" aria-hidden="true" style={{ height: HEADER_PX, marginTop: -HEADER_PX, width: totalWidth }}>
          {shownColumns.map((vc) => (
            <div
              key={`resize-${String(vc.key)}`}
              className="grid-resize"
              title="Drag to resize. Double-click to fit."
              style={{ left: GUTTER_PX + vc.start + vc.size - 3, height: HEADER_PX }}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                resizing.current = { column: vc.index, pointer: event.clientX, width: vc.size };
              }}
              onPointerMove={(event) => {
                const drag = resizing.current;
                if (drag === null) return;
                const width = Math.min(MAX_COLUMN_PX, Math.max(MIN_COLUMN_PX, Math.round(drag.width + event.clientX - drag.pointer)));
                setDragged((current) => ({ ...current, [drag.column]: width }));
              }}
              onPointerUp={(event) => {
                if (resizing.current === null) return;
                resizing.current = null;
                event.currentTarget.releasePointerCapture(event.pointerId);
              }}
              onDoubleClick={() => {
                setDragged((current) => Object.fromEntries(Object.entries(current).filter(([index]) => Number(index) !== vc.index)));
              }}
            />
          ))}
        </div>
        {shownRows.map((vr) => {
          const rowIndex = order[vr.index];
          const cells = rowIndex === undefined ? undefined : result.rows[rowIndex];
          const rowSelected = selected?.row === vr.index;
          return (
            <div
              key={vr.key}
              role="row"
              aria-rowindex={vr.index + 2}
              className={`grid-row${vr.index % 2 === 1 ? " odd" : ""}${rowSelected ? " selected" : ""}`}
              style={{ top: HEADER_PX + vr.start, height: ROW_PX, width: totalWidth }}
            >
              <div className="grid-gutter" role="rowheader" aria-colindex={1} style={{ width: GUTTER_PX, height: ROW_PX }}>
                {vr.index + 1}
              </div>
              {shownColumns.map((vc) => {
                const value = cells?.[vc.index] ?? null;
                const isSelected = headAt === null && rowSelected && selected.column === vc.index;
                return (
                  <div
                    key={vc.key}
                    id={cellId(vr.index, vc.index)}
                    role="gridcell"
                    aria-colindex={vc.index + 2}
                    aria-selected={isSelected}
                    className={`grid-cell${isSelected ? " selected" : ""}${value === null ? " null" : ""}`}
                    style={{ left: GUTTER_PX + vc.start, width: vc.size, height: ROW_PX }}
                    onClick={() => {
                      setHeadAt(null);
                      onSelect({ row: vr.index, column: vc.index });
                    }}
                  >
                    {value === null ? "NULL" : value}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
