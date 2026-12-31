import { formatCount } from "../logic/format";
import { useEffect, useId, useRef, useState } from "react";

interface Props {
  /** "Row Limit" or "Timeout". */
  readonly label: string;
  /** What the value is measured in, shown after the number: "rows" or "seconds". */
  readonly unit: string;
  /** The value from Settings > Editor. */
  readonly defaultValue: number;
  /** The value set for the next run only, or null to use the default. */
  readonly override: number | null;
  readonly min: number;
  readonly max: number;
  /** A new number (not 0) opens the editor, the same as a click. */
  readonly openAt: number;
  /** Called with a number to use for the next run, or null to go back to the default. */
  readonly onChange: (value: number | null) => void;
}

/** A pill in the Run bar showing a limit. Clicking it opens a small editor that sets the limit for the next run only. */
export function LimitPill({ label, unit, defaultValue, override, min, max, openAt, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pill = useRef<HTMLButtonElement>(null);
  const id = useId();
  const shown = override ?? defaultValue;

  const edit = (): void => {
    setText(String(shown));
    setError(null);
    setOpen(true);
  };
  const editRef = useRef(edit);
  editRef.current = edit;
  // 0, or a number from before this toolbar was made (after a visit to Settings), asks for nothing.
  const answered = useRef(openAt);
  useEffect(() => {
    if (openAt === 0 || openAt === answered.current) return;
    answered.current = openAt;
    editRef.current();
  }, [openAt]);

  // A click elsewhere or Escape closes the editor without changing anything.
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    input.current?.select();
    const onDown = (event: MouseEvent): void => {
      if (box.current !== null && event.target instanceof Node && !box.current.contains(event.target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      setOpen(false);
      pill.current?.focus();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const apply = (): void => {
    const trimmed = text.trim();
    const n = /^\d{1,9}$/.test(trimmed) ? Number(trimmed) : Number.NaN;
    if (!Number.isInteger(n) || n < min || n > max) {
      setError(`Enter a whole number from ${formatCount(min)} to ${formatCount(max)}.`);
      return;
    }
    setError(null);
    setOpen(false);
    // The same as the default means nothing to override.
    onChange(n === defaultValue ? null : n);
  };

  return (
    <span className="pill-wrap" ref={box}>
      <button
        ref={pill}
        type="button"
        className={`pill pill-button${override !== null ? " pill-override" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${label} for the next run. Click to change it for that run only.`}
        onClick={() => {
          if (open) setOpen(false);
          else edit();
        }}
      >
        {label}: {formatCount(shown)}
        {unit === "seconds" ? " s" : ""}
        {override !== null ? " (once)" : ""}
      </button>
      {open ? (
        <div className="pill-editor" role="dialog" aria-label={`${label} for the next run`}>
          <label htmlFor={`${id}-value`}>
            {label} ({unit}), next run only
          </label>
          <input
            id={`${id}-value`}
            ref={input}
            className="input"
            inputMode="numeric"
            value={text}
            aria-invalid={error !== null}
            aria-describedby={error !== null ? `${id}-error` : undefined}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") apply();
            }}
          />
          {error !== null ? <p className="field-error" id={`${id}-error`} role="alert">{error}</p> : null}
          <div className="pill-editor-actions">
            <button type="button" className="btn btn-primary btn-small" onClick={apply}>
              Apply
            </button>
            <button
              type="button"
              className="btn btn-small"
              onClick={() => {
                setOpen(false);
                onChange(null);
              }}
            >
              Use default ({formatCount(defaultValue)})
            </button>
          </div>
        </div>
      ) : null}
    </span>
  );
}
