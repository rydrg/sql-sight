import { describe, expect, it } from "vitest";
import { createSenderCheck } from "../../../src/core/ipc/sender";
import { APP_PAGE_URL, CONTENT_SECURITY_POLICY, isPermissionAllowed } from "../../../src/core/window/pageRules";

describe("the content security policy", () => {
  const rules = new Map(CONTENT_SECURITY_POLICY.split("; ").map((rule) => [rule.split(" ")[0], rule.split(" ").slice(1)]));
  it("runs only scripts of the app, and no eval", () => {
    expect(rules.get("script-src")).toEqual(["'self'"]);
    expect(CONTENT_SECURITY_POLICY).not.toContain("unsafe-eval");
  });
  it("names no web address, so nothing is loaded from or sent to the network", () => {
    expect(rules.get("default-src")).toEqual(["'self'"]);
    expect(rules.get("connect-src")).toEqual(["'self'"]);
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/https?:|\*|wss?:/);
  });
  it.each(["object-src", "base-uri", "frame-src", "form-action"])("allows nothing for %s", (name) => {
    expect(rules.get(name)).toEqual(["'none'"]);
  });
});

describe("permissions of the page", () => {
  it("lets the page of the app copy text, and the sender check accepts that page", () => {
    expect(isPermissionAllowed("clipboard-sanitized-write", APP_PAGE_URL)).toBe(true);
    expect(isPermissionAllowed("clipboard-sanitized-write", "app://local")).toBe(true);
    expect(createSenderCheck([APP_PAGE_URL])({ url: APP_PAGE_URL, isMainFrame: true })).toBe(true);
  });
  it.each(["clipboard-read", "media", "geolocation", "notifications", "fullscreen", "openExternal", ""])("refuses %j, also for the app", (permission) => {
    expect(isPermissionAllowed(permission, APP_PAGE_URL)).toBe(false);
  });
  it.each(["https://local/", "app://other/", "app://local.example.com/", "file:///C:/index.html", "null", ""])("refuses to let %j copy text", (requester) => {
    expect(isPermissionAllowed("clipboard-sanitized-write", requester)).toBe(false);
  });
});
