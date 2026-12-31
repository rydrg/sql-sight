import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildExport, packResult, readPacked, unpackResult } from "../../../src/core/results/resultWork";
import { encodeUtf8Base64 } from "../../../src/core/util/base64";

const result = { columns: ["A", "A", "Ü"], rows: [["1", null, "=x"], ["2", "é", "\u2028"]], truncated: true };
const envelope = (xml: string): string => `<Envelope><Body><reportBytes>${encodeUtf8Base64(xml)}</reportBytes></Body></Envelope>`;

describe("a packed result", () => {
  it("comes back the same, with repeated names, NULL and other alphabets", () => {
    const packed = packResult(result);
    expect(packed).toMatchObject({ rowCount: 2, truncated: true });
    expect(unpackResult(packed.bytes)).toEqual(result);
  });
  it("is made from a reply, up to the row limit", () => {
    const read = readPacked({ status: 200, body: envelope("<ROWSET><ROW><A>1</A></ROW><ROW><A>2</A></ROW></ROWSET>") }, 1);
    expect(read).toMatchObject({ ok: true, value: { rowCount: 1, truncated: true } });
  });
  it.each([
    [{ status: 401, body: "" }, "auth"],
    [{ status: 200, body: "<Envelope><!DOCTYPE x></Envelope>" }, "invalid_response"],
    [{ status: 200, body: envelope("<OTHER/>") }, "invalid_response"],
  ])("is a typed failure for a bad reply", (response, kind) => {
    expect(readPacked(response, 10)).toMatchObject({ ok: false, error: { kind } });
  });
});

describe("buildExport", () => {
  const bytes = packResult(result).bytes;
  it("writes the chosen rows in order, and neutralizes formulas", () => {
    const built = buildExport({ bytes, format: "csv", rowOrder: [1, 0], bom: false });
    expect(built.ok && new TextDecoder().decode(built.bytes)).toBe("A,A,Ü\r\n2,é,\"\u2028\"\r\n1,,'=x\r\n");
  });
  it("adds the information sheet to a workbook", () => {
    const built = buildExport({ bytes, format: "xlsx", bom: true, info: [["Environment", "Prod one"]] });
    expect(built.ok && strFromU8(unzipSync(built.bytes)["xl/worksheets/sheet2.xml"] ?? new Uint8Array())).toContain("Prod one");
  });
  it("says why a workbook cannot be made", () => {
    const long = packResult({ columns: ["A"], rows: [["x".repeat(40_000)]], truncated: false }).bytes;
    expect(buildExport({ bytes: long, format: "xlsx", bom: true })).toMatchObject({ ok: false, code: "cell_too_long" });
  });
});
