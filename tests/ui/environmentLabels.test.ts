import { describe, expect, it } from "vitest";
import { environmentBadge, isProd, runButtonLabel } from "../../src/ui/logic/environmentLabels";

describe("environment labels", () => {
  it("gives every type a text badge, so colour is never the only signal", () => {
    expect(environmentBadge("dev")).toEqual({ text: "DEV", cssClass: "env-dev" });
    expect(environmentBadge("test")).toEqual({ text: "TEST", cssClass: "env-test" });
    expect(environmentBadge("prod")).toEqual({ text: "PROD", cssClass: "env-prod" });
  });
  it("names the environment on the Run button for Prod only", () => {
    expect(runButtonLabel("prod", false)).toBe("Run on PROD (F5)");
    expect(runButtonLabel("dev", false)).toBe("Run (F5)");
    expect(runButtonLabel(null, false)).toBe("Run (F5)");
  });
  it("shows Stop while running, on every environment", () => {
    expect(runButtonLabel("prod", true)).toBe("Stop");
    expect(runButtonLabel("dev", true)).toBe("Stop");
  });
  it("detects Prod", () => {
    expect(isProd("prod")).toBe(true);
    expect(isProd("test")).toBe(false);
    expect(isProd(null)).toBe(false);
  });
});
