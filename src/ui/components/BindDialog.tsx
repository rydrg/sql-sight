import { useId, useRef, useState } from "react";
import type { BindValue } from "../../core/binds/binds";
import { BIND_KINDS, checkBinds } from "../logic/bindForm";
import type { BindFields, BindKind } from "../logic/bindForm";
import { AppDialog } from "./AppDialog";

interface Props {
  readonly sql: string;
  readonly initial: BindFields;
  /** Called with the typed values when the person runs; `fields` is kept for the next run of this tab. */
  readonly onRun: (binds: Readonly<Record<string, BindValue>>, fields: BindFields) => void;
  readonly onCancel: () => void;
}

/** Asks for a value for every named bind in the query before it runs. */
export function BindDialog({ sql, initial, onRun, onCancel }: Props) {
  const id = useId();
  const [fields, setFields] = useState<BindFields>(initial);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const firstInput = useRef<HTMLInputElement>(null);

  const change = (name: string, patch: Partial<{ kind: BindKind; text: string }>): void => {
    setFields((current) => {
      const old = current[name] ?? { kind: "text" as const, text: "" };
      return { ...current, [name]: { ...old, ...patch } };
    });
    setErrors((current) => ({ ...current, [name]: "" }));
  };

  const submit = (): void => {
    const checked = checkBinds(sql, fields);
    if (checked.ok) onRun(checked.binds, fields);
    else {
      setErrors(checked.errors);
      const first = Object.keys(fields).find((name) => (checked.errors[name] ?? "") !== "");
      if (first !== undefined) document.getElementById(`${id}-${first}`)?.focus();
    }
  };

  const names = Object.keys(fields);
  return (
    <AppDialog title="Values for the Query's Binds" initialFocus={firstInput} onClose={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="muted">SQL Sight puts each value in the query as a quoted, checked value.</p>
        {names.map((name, index) => {
          const field = fields[name];
          if (field === undefined) return null;
          const hint = BIND_KINDS.find((k) => k.kind === field.kind)?.hint ?? "";
          const error = errors[name] ?? "";
          return (
            <div className="bind-row" key={name}>
              <label htmlFor={`${id}-${name}`} className="bind-name">
                :{name}
              </label>
              <select
                className="select"
                aria-label={`Type of :${name}`}
                value={field.kind}
                onChange={(e) => {
                  change(name, { kind: e.target.value as BindKind });
                }}
              >
                {BIND_KINDS.map((k) => (
                  <option key={k.kind} value={k.kind}>
                    {k.label}
                  </option>
                ))}
              </select>
              <input
                id={`${id}-${name}`}
                ref={index === 0 ? firstInput : undefined}
                className="input"
                type="text"
                value={field.kind === "null" ? "" : field.text}
                disabled={field.kind === "null"}
                placeholder={hint}
                spellCheck={false}
                autoComplete="off"
                aria-invalid={error !== ""}
                aria-describedby={error !== "" ? `${id}-${name}-error` : undefined}
                onChange={(e) => {
                  change(name, { text: e.target.value });
                }}
              />
              {error !== "" ? <p className="field-error bind-error" id={`${id}-${name}-error`}>{error}</p> : null}
            </div>
          );
        })}
        <div className="dialog-actions">
          <span className="dialog-spacer" />
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Run
          </button>
        </div>
      </form>
    </AppDialog>
  );
}
