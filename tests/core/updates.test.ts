import { describe, expect, it } from "vitest";
import { compareVersions, findUpdate, parseVersion } from "../../src/core/updates/updates";

const v = (text: string) => parseVersion(text) as NonNullable<ReturnType<typeof parseVersion>>;
const release = (tag: string, extra: Record<string, unknown> = {}) => ({ tag_name: tag, html_url: `https://github.com/rydrg/sql-sight/releases/tag/${tag}`, draft: false, prerelease: tag.includes("-"), ...extra });

describe("versions", () => {
  it("reads versions with or without a leading v, and refuses anything else", () => {
    expect(parseVersion("v0.3.6-pre.6")).toEqual({ major: 0, minor: 3, patch: 6, pre: ["pre", 6] });
    expect(parseVersion("1.2.3")?.pre).toEqual([]);
    for (const bad of ["", "1.2", "latest", "1.2.3.4", "1.2.x", "v1.2.3-", "1.2.3-pre..1", "999999999.0.0", "1.2.3 <script>"]) expect(parseVersion(bad)).toBeNull();
  });
  it("orders them the way semantic versions do", () => {
    const order = ["0.3.5", "0.3.6-pre.2", "0.3.6-pre.6", "0.3.6-pre.10", "0.3.6-rc.1", "0.3.6", "0.4.0", "1.0.0"].map(v);
    for (let i = 0; i < order.length - 1; i += 1) {
      expect(compareVersions(order[i] as never, order[i + 1] as never)).toBeLessThan(0);
      expect(compareVersions(order[i + 1] as never, order[i] as never)).toBeGreaterThan(0);
    }
    expect(compareVersions(v("1.2.3"), v("v1.2.3"))).toBe(0);
  });
});

describe("findUpdate", () => {
  it("offers the newest release, pre-releases included while running a pre-release", () => {
    const text = JSON.stringify([release("v0.3.6-pre.6"), release("v0.3.6-pre.9"), release("v0.3.5")]);
    const r = findUpdate("0.3.6-pre.6", text);
    expect(r).toMatchObject({ ok: true, value: { status: "available", latest: "0.3.6-pre.9", prerelease: true, url: "https://github.com/rydrg/sql-sight/releases/tag/v0.3.6-pre.9" } });
  });
  it("never offers a pre-release to a final release", () => {
    const text = JSON.stringify([release("v0.4.0-pre.1"), release("v0.3.5")]);
    expect(findUpdate("0.3.5", text)).toMatchObject({ ok: true, value: { status: "up_to_date" } });
    expect(findUpdate("0.3.4", text)).toMatchObject({ ok: true, value: { status: "available", latest: "0.3.5" } });
  });
  it("is up to date when nothing is newer, and ignores drafts, odd tags and foreign addresses", () => {
    const text = JSON.stringify([
      release("v9.9.9", { draft: true }),
      release("nightly"),
      { tag_name: "v8.0.0", html_url: "https://evil.example/releases/tag/v8.0.0", draft: false, prerelease: false },
      { tag_name: "v7.0.0", html_url: "https://github.com/rydrg/sql-sight-evil/releases/tag/v7.0.0", draft: false, prerelease: false },
      "text",
      null,
      release("v0.3.6-pre.6"),
    ]);
    expect(findUpdate("0.3.6-pre.6", text)).toMatchObject({ ok: true, value: { status: "up_to_date", latest: "0.3.6-pre.6" } });
  });
  it("fails safely on anything that is not a list of releases", () => {
    for (const text of ["", "<html>", "{}", "null", '{"message":"Not Found"}', "x".repeat(2_000_001)]) expect(findUpdate("0.3.6", text).ok).toBe(false);
    expect(findUpdate("dev", "[]").ok).toBe(false);
  });
});
