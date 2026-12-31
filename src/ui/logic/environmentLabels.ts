/**
 * How an environment type is shown. Prod must be visible without relying on colour
 * alone, so every badge carries text; the Run button and toolbar edge add red on Prod.
 */

import type { EnvironmentType } from "../../core/environments/environment";

export interface EnvironmentBadge {
  /** Always shown as text, so colour is never the only signal. */
  readonly text: "DEV" | "TEST" | "PROD";
  /** Class suffix used by the stylesheet: env-dev, env-test, env-prod. */
  readonly cssClass: "env-dev" | "env-test" | "env-prod";
}

export function environmentBadge(type: EnvironmentType): EnvironmentBadge {
  switch (type) {
    case "dev":
      return { text: "DEV", cssClass: "env-dev" };
    case "test":
      return { text: "TEST", cssClass: "env-test" };
    case "prod":
      return { text: "PROD", cssClass: "env-prod" };
  }
}

/** The Run button text: names the environment on Prod, and becomes Stop while a query runs. */
export function runButtonLabel(type: EnvironmentType | null, running: boolean): string {
  if (running) return "Stop";
  if (type === "prod") return "Run on PROD (F5)";
  return "Run (F5)";
}

export function isProd(type: EnvironmentType | null): boolean {
  return type === "prod";
}
