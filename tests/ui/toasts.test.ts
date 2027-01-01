import { describe, expect, it } from "vitest";
import { durationMs, intentOf, titleOf, toastKey } from "../../src/ui/logic/toasts";

describe("toasts", () => {
  it("keeps a problem on the screen until the person closes it", () => {
    expect(durationMs("error")).toBe(-1);
    expect(durationMs("ok")).toBeGreaterThan(0);
    expect(durationMs("info")).toBe(durationMs("ok"));
    // A message with a report path in it stays longer.
    expect(durationMs("ok", "x".repeat(101))).toBeGreaterThan(durationMs("ok", "Saved."));
  });
  it("maps each kind to a Fluent intent and a title", () => {
    expect(intentOf("ok")).toBe("success");
    expect(intentOf("error")).toBe("error");
    expect(intentOf("info")).toBe("info");
    expect(new Set([titleOf("ok"), titleOf("error"), titleOf("info")]).size).toBe(3);
  });
  it("gives the same text a different key when the kind differs", () => {
    expect(toastKey("ok", "Saved.")).toBe(toastKey("ok", "Saved."));
    expect(toastKey("ok", "x")).not.toBe(toastKey("error", "x"));
  });
});
