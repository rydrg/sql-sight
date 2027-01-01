import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pickTests } from "../../scripts/test-group.mjs";
import type { TestGroup } from "../../scripts/test-group.mjs";

const groups = JSON.parse(readFileSync("tests/groups.json", "utf8")) as Readonly<Record<string, TestGroup>>;
const onDisk = readdirSync("tests", { recursive: true, encoding: "utf8" })
  .map((name) => `tests/${name.replaceAll("\\", "/")}`)
  .filter((name) => name.endsWith(".test.ts"))
  .sort();

describe("tests/groups.json", () => {
  // A new test file must be put in a group, or no group run would ever start it.
  it("has every test file, each in one group", () => {
    expect(Object.values(groups).flatMap((g) => [...g.unit, ...g.app]).sort()).toEqual(onDisk);
  });
  it("keeps app tests and unit tests apart, and has no app test in common", () => {
    for (const [name, group] of Object.entries(groups)) {
      expect(group.app.every((f) => f.startsWith("tests/app/")), name).toBe(true);
      expect(group.unit.some((f) => f.startsWith("tests/app/")), name).toBe(false);
    }
    expect(groups["common"]?.app).toEqual([]);
  });
});

describe("the choice of tests", () => {
  const group = (file: string, includes: readonly string[] = []): TestGroup => ({ covers: "", includes, unit: [`${file}.unit`], app: [`${file}.app`] });
  const some = { common: group("common"), a: group("a", ["b"]), b: group("b", ["a"]), c: group("c") };
  it("adds common and the included groups, each one time", () => {
    expect(pickTests(some, ["a", "b", "common"])).toEqual({ groups: ["common", "a", "b"], unit: ["common.unit", "a.unit", "b.unit"], app: ["common.app", "a.app", "b.app"] });
    expect(pickTests(some, ["c"]).groups).toEqual(["common", "c"]);
  });
  it.each(["editr", "", "constructor", "__proto__"])("refuses %j, which is not a group", (name) => {
    expect(() => pickTests(some, [name])).toThrow("There is no test group");
  });
});
