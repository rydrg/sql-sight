/**
 * The environment dialog's form: raw text fields in, a checked request or
 * per-field messages out. The same rules run again on the privileged side; these
 * checks exist so the person sees a clear message next to the right field.
 */

import { buildEndpointUrl, myFoldersProblem, pathPartProblem, userNameProblem, validateReportPath } from "../../core/bip/request";
import { usesPassword } from "../../core/environments/environment";
import type { AuthMode, EnvironmentType } from "../../core/environments/environment";
import { sameServer } from "../../core/sso/hosts";
import type { EnvironmentSummary, SaveEnvironmentRequest } from "../../core/ipc/contracts";

export interface EnvironmentForm {
  readonly name: string;
  /** Empty until the person chooses: there is no default type, so Prod cannot be missed. */
  readonly type: EnvironmentType | "";
  readonly tenantUrl: string;
  readonly reportPath: string;
  readonly username: string;
  readonly authMode: AuthMode;
  /** Held only while the dialog is open. Empty means "keep the saved password". */
  readonly password: string;
}

export type FormField = "name" | "type" | "tenantUrl" | "reportPath" | "username";
export type FormErrors = Partial<Record<FormField, string>>;

export const EMPTY_FORM: EnvironmentForm = {
  name: "",
  type: "",
  tenantUrl: "",
  reportPath: "",
  username: "",
  authMode: "basic",
  password: "",
};

export function formFromEnvironment(env: EnvironmentSummary): EnvironmentForm {
  return {
    name: env.name,
    type: env.type,
    tenantUrl: env.tenantUrl,
    reportPath: env.reportPath,
    username: env.username,
    authMode: env.authMode,
    password: "",
  };
}

export type FormResult =
  | { readonly ok: true; readonly environment: SaveEnvironmentRequest["environment"] }
  | { readonly ok: false; readonly errors: FormErrors };

/** Check every field. `id` is set when editing an existing environment. `noReportYet`: the report is about to be created, so its path may be empty. */
export function checkForm(form: EnvironmentForm, id?: string, noReportYet = false): FormResult {
  const errors: { -readonly [K in FormField]?: string } = {};
  const name = form.name.trim();
  const tenantUrl = form.tenantUrl.trim();
  const reportPath = form.reportPath.trim();
  const username = form.username.trim();

  if (name === "") errors.name = "Enter a name.";
  else if (name.length > 100) errors.name = "The name is too long (100 characters at most).";
  if (form.type === "") errors.type = "Choose Dev or Prod.";
  if (tenantUrl === "") errors.tenantUrl = "Enter the tenant address.";
  else {
    const endpoint = buildEndpointUrl(tenantUrl);
    if (!endpoint.ok) errors.tenantUrl = endpoint.error.message;
    else if (tenantUrl.length > 300) errors.tenantUrl = "The address is too long.";
  }
  if (reportPath === "") {
    if (!noReportYet) errors.reportPath = "Enter the proxy report path, or create the report.";
  } else {
    const problem = validateReportPath(reportPath) ?? pathPartProblem(reportPath) ?? myFoldersProblem(reportPath);
    if (problem !== null) errors.reportPath = problem.message;
    else if (reportPath.length > 300) errors.reportPath = "The path is too long.";
  }
  const sso = !usesPassword(form.authMode);
  if (!sso && username === "") errors.username = "Enter the user name.";
  else if (username.length > 200) errors.username = "The user name is too long.";
  else if (!sso) {
    const problem = userNameProblem(username);
    if (problem !== null) errors.username = problem.message;
  }

  if (Object.keys(errors).length > 0 || form.type === "") {
    return { ok: false, errors };
  }
  return {
    ok: true,
    environment: { ...(id === undefined ? {} : { id }), name, type: form.type, tenantUrl, reportPath, username: sso ? "" : username, authMode: form.authMode },
  };
}

/** True when the form differs from the saved environment (so a test must save first). */
export function isChanged(form: EnvironmentForm, saved: EnvironmentSummary | null): boolean {
  if (saved === null) return true;
  if (form.password !== "") return true;
  const base = formFromEnvironment(saved);
  return (Object.keys(base) as (keyof EnvironmentForm)[]).some((key) => form[key].trim() !== base[key].trim());
}

/** True when the form points to another server than the one the saved password is for. Saving then removes that password. */
export function losesPassword(form: EnvironmentForm, saved: EnvironmentSummary | null): boolean {
  return saved?.hasPassword === true && !sameServer(form.tenantUrl, saved.tenantUrl);
}

/** Why a connection test cannot start yet, or null when it can. */
export function testBlocker(form: EnvironmentForm, saved: EnvironmentSummary | null, id?: string, noReportYet = false): string | null {
  const checked = checkForm(form, id, noReportYet);
  if (!checked.ok) return "Fill in all the required fields.";
  if (usesPassword(form.authMode) && form.password === "" && losesPassword(form, saved)) return "Enter the password for the new tenant address.";
  if (usesPassword(form.authMode) && form.password === "" && saved?.hasPassword !== true) return "Enter the password first.";
  return null;
}

/** What happened after Test connection. */
export function testedMessage(name: string, outcome: { readonly ok: true; readonly durationMs: number } | { readonly ok: false; readonly message: string }): string {
  return outcome.ok
    ? `The connection to "${name}" works. The report answered in ${(outcome.durationMs / 1000).toFixed(1)} s. The settings are saved.`
    : `The connection to "${name}" does not work. ${outcome.message}`;
}

/** What happened after Create the report. The path is in the form, and is saved only by Save. */
export function createdMessage(outcome: { readonly ok: true; readonly reportPath: string; readonly savedPath: string } | { readonly ok: false; readonly message: string }): string {
  if (!outcome.ok) return `The report is not ready to use. ${outcome.message}`;
  const done = `SQL Sight has created the report at ${outcome.reportPath}, and the connection works.`;
  return outcome.reportPath === outcome.savedPath ? `${done} The report path is the same as before.` : `${done} The report path is updated. Select Save to keep it.`;
}

/** The text shown beside an environment in lists and pickers. */
export function environmentOptionLabel(env: { readonly name: string; readonly type: EnvironmentType }): string {
  return `${env.name} (${env.type.toUpperCase()})`;
}

/** What to say after "Delete all environments". */
export function deletedAllMessage(done: { readonly environments: number; readonly passwords: number; readonly passwordsLeft: number }): string {
  const count = (n: number, word: string): string => `${String(n)} ${word}${n === 1 ? "" : "s"}`;
  const deleted = `SQL Sight deleted ${count(done.environments, "environment")} and ${count(done.passwords, "password")}.`;
  if (done.passwordsLeft === 0) return deleted;
  return `${deleted} It could not delete ${count(done.passwordsLeft, "password")}. Open Windows Credential Manager and delete the entries that end with ".SQLSight".`;
}
