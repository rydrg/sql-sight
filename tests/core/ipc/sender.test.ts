import { describe, expect, it } from "vitest";
import { createSenderCheck } from "../../../src/core/ipc/sender";

const APP = "file:///C:/Program%20Files/SQL%20Sight/resources/ui/index.html";
const check = createSenderCheck([APP]);

describe("sender check", () => {
  it("accepts the app page in the top frame, ignoring query and fragment", () => {
    expect(check({ url: APP, isMainFrame: true })).toBe(true);
    expect(check({ url: `${APP}#tab=1`, isMainFrame: true })).toBe(true);
    expect(check({ url: `${APP}?x=1`, isMainFrame: true })).toBe(true);
  });
  it("ignores letter case in Windows file paths", () => {
    expect(check({ url: "file:///c:/program%20files/sql%20sight/resources/ui/INDEX.html", isMainFrame: true })).toBe(true);
  });
  it("refuses an iframe, even on the app page", () => {
    expect(check({ url: APP, isMainFrame: false })).toBe(false);
  });
  it.each([
    "https://tenant.example.com/login",
    "https://evil.example.com/index.html",
    "file:///C:/Users/me/Downloads/index.html",
    "file:///C:/Program%20Files/SQL%20Sight/resources/ui/other.html",
    "file:///C:/Program%20Files/SQL%20Sight/resources/ui/index.html/../../x.html",
    "file://evil/share/index.html",
    "about:blank",
    "data:text/html,<script>1</script>",
    "javascript:alert(1)",
    "not a url",
    "",
  ])("refuses %s", (url) => {
    expect(check({ url, isMainFrame: true })).toBe(false);
  });
  it("refuses an address with credentials", () => {
    expect(createSenderCheck(["https://app.local/index.html"])({ url: "https://user:pw@app.local/index.html", isMainFrame: true })).toBe(false);
  });
  it("compares the host exactly for web-style addresses", () => {
    const c = createSenderCheck(["app://sqlsight/index.html"]);
    expect(c({ url: "app://sqlsight/index.html", isMainFrame: true })).toBe(true);
    expect(c({ url: "app://sqlsight.evil.com/index.html", isMainFrame: true })).toBe(false);
    expect(c({ url: "app://other/index.html", isMainFrame: true })).toBe(false);
  });
  it("refuses everything when nothing is allowed, and rejects a bad allowed address at start-up", () => {
    expect(createSenderCheck([])({ url: APP, isMainFrame: true })).toBe(false);
    expect(() => createSenderCheck(["not a url"])).toThrow(RangeError);
  });
});
