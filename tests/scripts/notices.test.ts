import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { noticesText, readNotice } from "../../scripts/notices.mjs";

let root: string;
const texts = (): string => join(root, "texts");
function pkg(json: object, files: Readonly<Record<string, string>> = {}): string {
  const folder = join(root, "pkg");
  mkdirSync(folder);
  writeFileSync(join(folder, "package.json"), JSON.stringify(json));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  return folder;
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sqlsight-notices-"));
  mkdirSync(texts());
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
});

describe("license notices", () => {
  it("reads every license file of a package", () => {
    const folder = pkg({ name: "a", version: "1.0.0", license: "MIT" }, { "LICENSE.md": "MIT text\r\n", "ThirdPartyNotices.txt": "others", "index.js": "code" });
    expect(readNotice(folder, texts())).toEqual({ name: "a", version: "1.0.0", license: "MIT", text: "MIT text\n\nothers" });
  });
  it("uses our own copy when the package has no license file", () => {
    writeFileSync(join(texts(), "@x__a.txt"), "copied text");
    expect(readNotice(pkg({ name: "@x/a", version: "1.0.0", license: "ISC" }), texts()).text).toBe("copied text");
  });
  it("stops when there is no license text, or an empty one", () => {
    const folder = pkg({ name: "a", version: "1.0.0", license: "MIT" });
    expect(() => readNotice(folder, texts())).toThrow("a has no license text");
    writeFileSync(join(folder, "LICENSE"), " \n");
    expect(() => readNotice(folder, texts())).toThrow("a has no license text");
  });
  it.each([undefined, "GPL-3.0", "SEE LICENSE IN LICENSE.txt", { type: "MIT" }])("stops at the license %j, which nobody accepted", (license) => {
    expect(() => readNotice(pkg({ name: "a", version: "1.0.0", license }, { LICENSE: "text" }), texts())).toThrow("Read it, then add it");
  });
  it("lists every part in order, with Windows line endings", () => {
    const text = noticesText([{ name: "b", version: "2", license: "MIT", text: "B text" }], [{ title: "a font", text: "A text" }]);
    expect(text.indexOf("- a font")).toBeLessThan(text.indexOf("- b 2 (MIT)"));
    expect(text).toContain("B text");
    expect(text.replace(/\r\n/g, "")).not.toContain("\n");
  });
});
