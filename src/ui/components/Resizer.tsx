import { useRef } from "react";

interface Props {
  /** "vertical" is an upright bar that changes a width; "horizontal" is a flat bar that changes a height. */
  readonly orientation: "vertical" | "horizontal";
  /** The current size in pixels. */
  readonly value: number;
  readonly min: number;
  readonly max: number;
  /** True when dragging towards the start (left or up) makes the thing bigger. */
  readonly growsBackwards?: boolean;
  readonly label: string;
  /** Called on every move, so the layout follows the pointer. */
  readonly onChange: (size: number) => void;
  /** Called once when the drag ends, so the size can be saved. */
  readonly onCommit: (size: number) => void;
}

const KEY_STEP = 16;

/** A bar between two areas that the person drags (or moves with the arrow keys) to resize one of them. */
export function Resizer({ orientation, value, min, max, growsBackwards = false, label, onChange, onCommit }: Props) {
  const start = useRef<{ readonly pointer: number; readonly size: number } | null>(null);
  const last = useRef(value);
  // A held key repeats faster than the page is drawn, so each step starts from the last step and not from the drawn size.
  const size = useRef(value);
  size.current = value;
  const clamp = (n: number): number => Math.min(max, Math.max(min, Math.round(n)));
  const vertical = orientation === "vertical";

  return (
    <div
      className={`resizer resizer-${orientation}`}
      role="separator"
      aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { pointer: vertical ? event.clientX : event.clientY, size: value };
        last.current = value;
      }}
      onPointerMove={(event) => {
        const origin = start.current;
        if (origin === null) return;
        const moved = (vertical ? event.clientX : event.clientY) - origin.pointer;
        last.current = clamp(origin.size + (growsBackwards ? -moved : moved));
        onChange(last.current);
      }}
      onPointerUp={(event) => {
        if (start.current === null) return;
        start.current = null;
        event.currentTarget.releasePointerCapture(event.pointerId);
        onCommit(last.current);
      }}
      onKeyDown={(event) => {
        const grow = vertical ? "ArrowRight" : "ArrowUp";
        const shrink = vertical ? "ArrowLeft" : "ArrowDown";
        if (event.key !== grow && event.key !== shrink) return;
        const next = clamp(size.current + (event.key === grow ? KEY_STEP : -KEY_STEP));
        size.current = next;
        event.preventDefault();
        onChange(next);
        onCommit(next);
      }}
    />
  );
}
