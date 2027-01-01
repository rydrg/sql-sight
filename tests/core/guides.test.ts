import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GUIDE_IDS, GUIDE_URLS } from "../../src/core/guides";

const START = "https://github.com/rydrg/sql-sight/blob/main/";

describe("the guides of the Help menu", () => {
  it.each(GUIDE_IDS)("%s is a page of this project, and its file exists", (id) => {
    const url = GUIDE_URLS[id];
    expect(url.startsWith(START)).toBe(true);
    // Installed copies open this address, so a renamed or moved guide would break them.
    expect(existsSync(url.slice(START.length))).toBe(true);
  });
});
