/**
 * Environment settings: one entry per Fusion tenant the user connects to. Stored
 * in environments.json. The password is never part of this file; it lives in the
 * Windows Credential Manager under the environment's ID.
 */

import { buildEndpointUrl, validateReportPath } from "../bip/request";
import type { Validation } from "../storage/jsonStore";

export type EnvironmentType = "dev" | "test" | "prod";
/**
 * How the app signs in. "basic": a saved user name and password with the newer report service. "sso": the browser
 * sign-in window. "password": Basic Auth (legacy), the older report service; to be removed when "basic" is proven.
 */
export type AuthMode = "basic" | "sso" | "password";
export const AUTH_MODES = ["basic", "sso", "password"] as const satisfies readonly AuthMode[];
export const AUTH_MODE_NAMES: Readonly<Record<AuthMode, string>> = { basic: "Basic Auth", sso: "Browser sign-in (SSO)", password: "Basic Auth (legacy)" };

export const usesPassword = (mode: AuthMode): boolean => mode !== "sso";

export interface Environment {
  /** Stable ID, used as the credential key. Letters, digits, - and _. */
  readonly id: string;
  readonly name: string;
  /** Required, with no default (the user must choose). Drives the Prod markers. */
  readonly type: EnvironmentType;
  readonly tenantUrl: string;
  /** BI Publisher report path without the /Shared Folders prefix. Empty until the report is created or its path is entered. */
  readonly reportPath: string;
  /** The user name for password sign-in. Empty for browser sign-in. */
  readonly username: string;
  readonly authMode: AuthMode;
}

export interface EnvironmentsFile {
  readonly schemaVersion: 1;
  readonly environments: readonly Environment[];
}

export const ENVIRONMENTS_SCHEMA_VERSION = 1;
export const MAX_ENVIRONMENTS = 50;

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const ALLOWED_KEYS = ["id", "name", "type", "tenantUrl", "reportPath", "username", "authMode"];
/** An early build kept a list of sign-in hosts, and later ones a row limit and timeout per environment. The limits are now editor settings. An old file is still read and these values dropped. */
const RETIRED_KEYS = ["ssoHosts", "maxRows", "timeoutSeconds"];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function text(v: unknown, max: number): v is string {
  return typeof v === "string" && v.trim() !== "" && v.length <= max;
}

function validateEnvironmentAs(raw: unknown, label: string): Validation<Environment> {
  const no = (message: string): Validation<Environment> => ({ ok: false, message: `${label}: ${message}` });
  if (!isRecord(raw)) return no("is not an object.");
  for (const key of Object.keys(raw)) {
    if (!RETIRED_KEYS.includes(key) && !ALLOWED_KEYS.includes(key)) return no(`has an unexpected field "${key.slice(0, 40)}".`);
  }
  const { id, name, type, tenantUrl, reportPath, username } = raw;
  // Files written before browser sign-in existed have neither field: they mean password sign-in.
  const authMode = raw["authMode"] ?? "password";
  if (typeof id !== "string" || !ID.test(id)) return no("needs an ID of letters, digits, - and _.");
  if (!text(name, 100)) return no("needs a name.");
  if (type !== "dev" && type !== "test" && type !== "prod") return no("needs a type: dev, test or prod.");
  if (!text(tenantUrl, 300)) return no("needs a tenant address.");
  const endpoint = buildEndpointUrl(tenantUrl);
  if (!endpoint.ok) return no(endpoint.error.message);
  if (typeof reportPath !== "string") return no("needs a report path.");
  const pathError = reportPath === "" ? null : validateReportPath(reportPath);
  if (pathError !== null) return no(pathError.message);
  if (authMode !== "password" && authMode !== "basic" && authMode !== "sso") return no("needs a sign-in method: basic, sso or password.");
  if (typeof username !== "string" || username.length > 200) return no("needs a user name.");
  if (usesPassword(authMode) && username.trim() === "") return no("needs a user name.");
  return { ok: true, value: { id, name, type, tenantUrl, reportPath, username, authMode } };
}

/** Check one environment on its own (for example one the person just edited). */
export function validateEnvironmentInput(raw: unknown): Validation<Environment> {
  return validateEnvironmentAs(raw, "The environment");
}

/** Validator for environments.json, for use with the JSON store. */
export function validateEnvironmentsFile(raw: unknown): Validation<EnvironmentsFile> {
  if (!isRecord(raw)) return { ok: false, message: "The file is not an object." };
  for (const key of Object.keys(raw)) {
    if (key !== "schemaVersion" && key !== "environments") return { ok: false, message: `The file has an unexpected field "${key.slice(0, 40)}".` };
  }
  if (raw["schemaVersion"] !== ENVIRONMENTS_SCHEMA_VERSION) return { ok: false, message: "The file has an unsupported schemaVersion." };
  const list = raw["environments"];
  if (!Array.isArray(list)) return { ok: false, message: "The file has no environments list." };
  if (list.length > MAX_ENVIRONMENTS) return { ok: false, message: `At most ${String(MAX_ENVIRONMENTS)} environments are allowed.` };
  const environments: Environment[] = [];
  for (const [i, item] of (list as unknown[]).entries()) {
    const v = validateEnvironmentAs(item, `Environment ${String(i + 1)}`);
    if (!v.ok) return v;
    environments.push(v.value);
  }
  if (new Set(environments.map((e) => e.id)).size !== environments.length) return { ok: false, message: "Two environments share the same ID." };
  return { ok: true, value: { schemaVersion: 1, environments } };
}
