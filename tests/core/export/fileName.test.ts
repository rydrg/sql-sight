import { describe, expect, it } from "vitest";
import { exportFileName } from "../../../src/core/export/fileName";
import { validateRequest } from "../../../src/core/ipc/contracts";

/** True when the file-name rules of the contract accept this name. */
const checkFileName = (name: string): boolean => validateRequest("saveFile", { path: null, text: "x", suggestedName: name }).ok;

describe("exportFileName", () => {
  const day = new Date(2026, 11, 11, 9, 30);
  it("carries the environment type and the date", () => {
    expect(exportFileName("active_workers.sql", "prod", day, "csv")).toBe("active_workers_PROD_20261211.csv");
    expect(exportFileName("Untitled-1", "dev", day, "xlsx")).toBe("Untitled-1_DEV_20261211.xlsx");
  });
  it("cleans awkward titles into a safe name", () => {
    expect(exportFileName('my "query"/v2?.sql', "test", day, "csv")).toBe("my_query_v2_TEST_20261211.csv");
    expect(exportFileName("   ", "test", day, "csv")).toBe("query_TEST_20261211.csv");
    expect(exportFileName("x".repeat(200), "dev", day, "csv").length).toBeLessThanOrEqual(100);
  });
  it.each(["..", "con", "a b.sql", "ünï.sql", "<>:\"|?*.sql"])("always produces a name the contract accepts for %j", (title) => {
    expect(checkFileName(exportFileName(title, "prod", day, "csv"))).toBe(true);
  });
});
