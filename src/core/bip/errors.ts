import type { ValidationCode } from "../sql/validator";

/**
 * Typed failures for everything that talks to BI Publisher.
 * Messages are written for people and never contain a request body, a password,
 * an Authorization header or result rows.
 */
export type BipError =
  | { readonly kind: "validation"; readonly code: ValidationCode; readonly message: string; readonly position: number | null }
  | { readonly kind: "config"; readonly message: string }
  | { readonly kind: "auth"; readonly message: string }
  | { readonly kind: "permission"; readonly message: string }
  | { readonly kind: "database"; readonly code: string; readonly message: string }
  /** `unexplained`: the query failed and BI Publisher did not say why, so it can be asked. */
  | { readonly kind: "fault"; readonly message: string; readonly unexplained?: true }
  | { readonly kind: "http"; readonly status: number; readonly message: string }
  | { readonly kind: "network"; readonly message: string }
  | { readonly kind: "too_large"; readonly message: string }
  | { readonly kind: "timeout"; readonly message: string }
  | { readonly kind: "cancelled"; readonly message: string }
  | { readonly kind: "invalid_response"; readonly message: string };

/** Success or a typed failure. Used instead of throwing, so callers must handle both. */
export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: BipError };

export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function err<T = never>(error: BipError): Result<T> {
  return { ok: false, error };
}
