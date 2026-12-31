import { useRef } from "react";
import type { KeyboardEvent } from "react";
import type { QueryResult } from "../../core/bip/rowset";
import { AppDialog } from "./AppDialog";

interface Props {
  readonly result: QueryResult;
  readonly order: readonly number[];
  /** Position in `order` of the row being shown. */
  readonly position: number;
  readonly onPosition: (position: number) => void;
  readonly onClose: () => void;
}

/** One row as a list of column and value, for tables too wide to read across. */
export function RowViewDialog({ result, order, position, onPosition, onClose }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "ArrowDown" && position < order.length - 1) onPosition(position + 1);
    else if (event.key === "ArrowUp" && position > 0) onPosition(position - 1);
  };

  const row = result.rows[order[position] ?? -1] ?? [];
  return (
    <AppDialog title={`Row ${String(position + 1)} of ${String(order.length)}`} initialFocus={closeRef} onClose={onClose} onKeyDown={onKeyDown}>
      <div className="rowview-scroll">
        <table className="table rowview">
          <tbody>
            {result.columns.map((name, column) => {
              const value = row[column] ?? null;
              return (
                <tr key={`${String(column)}-${name}`}>
                  <th scope="row">{name}</th>
                  <td className={value === null ? "null" : undefined}>{value === null ? "NULL" : value}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="dialog-actions">
        <button
          type="button"
          className="btn"
          disabled={position <= 0}
          onClick={() => {
            onPosition(position - 1);
          }}
        >
          Previous
        </button>
        <button
          type="button"
          className="btn"
          disabled={position >= order.length - 1}
          onClick={() => {
            onPosition(position + 1);
          }}
        >
          Next
        </button>
        <span className="dialog-spacer" />
        <button type="button" className="btn btn-primary" ref={closeRef} onClick={onClose}>
          Close
        </button>
      </div>
    </AppDialog>
  );
}
