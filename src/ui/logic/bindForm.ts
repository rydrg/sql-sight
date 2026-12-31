/**
 * The bind prompt's form. Each named bind in the SQL gets a type and a text value;
 * the checked result is the typed values the shell expects. The same rules
 * (applyBinds in core) run again in the shell before anything is sent.
 */

import { applyBinds, extractBindNames } from "../../core/binds/binds";
import type { BindValue } from "../../core/binds/binds";

export type BindKind = BindValue["type"];

export const BIND_KINDS: readonly { readonly kind: BindKind; readonly label: string; readonly hint: string }[] = [
  { kind: "text", label: "Text", hint: "Any text" },
  { kind: "number", label: "Number", hint: "For example 100001 or 12.5" },
  { kind: "date", label: "Date", hint: "YYYY-MM-DD" },
  { kind: "timestamp", label: "Timestamp", hint: "YYYY-MM-DD HH:MM:SS" },
  { kind: "null", label: "NULL", hint: "No value" },
];

export interface BindField {
  readonly kind: BindKind;
  readonly text: string;
}

export type BindFields = Readonly<Record<string, BindField>>;

export const NEW_FIELD: BindField = { kind: "text", text: "" };

/** Bind names the SQL uses now, with values kept from before for names that are still there (names ignore case). */
export function syncFields(sql: string, previous: BindFields): BindFields {
  const byUpper = new Map(Object.entries(previous).map(([name, field]) => [name.toUpperCase(), field]));
  return Object.fromEntries(extractBindNames(sql).map((name) => [name, byUpper.get(name.toUpperCase()) ?? NEW_FIELD]));
}

export function toBindValue(field: BindField): BindValue {
  return field.kind === "null" ? { type: "null" } : { type: field.kind, value: field.text };
}

export type BindCheck =
  | { readonly ok: true; readonly binds: Readonly<Record<string, BindValue>> }
  | { readonly ok: false; readonly errors: Readonly<Record<string, string>> };

/** Build the typed values and let the core rules say what is wrong, by bind name. */
export function checkBinds(sql: string, fields: BindFields): BindCheck {
  const binds = Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, toBindValue(field)]));
  const result = applyBinds(sql, binds);
  if (result.ok) return { ok: true, binds };
  return { ok: false, errors: Object.fromEntries(result.problems.map((p) => [p.name, p.message])) };
}
