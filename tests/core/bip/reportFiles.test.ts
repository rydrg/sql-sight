import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { DATA_MODEL_BLOCK, dataModelFile, reportFile } from "../../../src/core/bip/reportFiles";
import { readXml } from "../../../src/core/bip/xmlSafe";

const textOf = (file: Uint8Array, name: string): string => strFromU8(unzipSync(file)[name] ?? new Uint8Array());
const wellFormed = (xml: string): boolean => readXml(xml, { onOpen: () => undefined, onText: () => undefined, onClose: () => undefined }, () => false).ok;

describe("the files for BI Publisher", () => {
  it("holds a data model with the block and both parameters, and no data of any person", () => {
    const file = dataModelFile();
    expect(Object.keys(unzipSync(file))).toEqual(["_datamodel.xdm", "sample.xml"]);
    const xml = textOf(file, "_datamodel.xdm");
    expect(wellFormed(xml)).toBe(true);
    expect(xml).toContain(DATA_MODEL_BLOCK);
    expect(xml).toContain(`<parameter name="query1" defaultValue="${btoa("SELECT 1 FROM dual")}"`);
    expect(xml).toContain('<parameter name="explain1" defaultValue="0"');
  });
  it("names each bind once, because BI Publisher replaces them by position", () => {
    const binds = ["query1", "explain1", "length1", ...Array.from({ length: 9 }, (_, i) => `part${String(i + 1)}`), "xdo_cursor"];
    expect((DATA_MODEL_BLOCK.match(/:[a-z]\w*/gi) ?? []).sort()).toEqual(binds.map((name) => `:${name}`).sort());
    const xml = textOf(dataModelFile(), "_datamodel.xdm");
    for (const name of binds.slice(0, -1)) expect(xml).toContain(`<parameter name="${name}"`);
  });
  it("holds a report that does not run by itself and is not cached", () => {
    const xml = textOf(reportFile('/~a&b"c/SQLSight_DM_v1.xdm'), "_report.xdo");
    expect(wellFormed(xml)).toBe(true);
    expect(xml).toContain('<dataModel url="/~a&amp;b&quot;c/SQLSight_DM_v1.xdm"/>');
    expect(xml).toContain('name="autoRun" value="false"');
    expect(xml).toContain('name="cacheDocument" value="false"');
  });
  it("is the same block as in the guide", () => {
    const guide = readFileSync("docs/bi-publisher-setup.md", "utf8").split(/\r?\n/).map((line) => line.trim()).join("\n");
    expect(guide).toContain(DATA_MODEL_BLOCK);
  });
});
