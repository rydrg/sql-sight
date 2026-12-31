// Builds src/core/metadata/commonColumns.ts from a column cache file written by the app
// (<data folder>\metadata\<environment id>.columns.json). Only the tables and views listed in
// src/core/metadata/commonObjects.ts are kept, and only their column names.
// Usage: npm run seed:columns -- "<path to the .columns.json>"
import { readFileSync, writeFileSync } from "node:fs";

const source = process.argv[2];
if (!source) {
  console.error('Usage: npm run seed:columns -- "<path to the .columns.json>"');
  process.exit(1);
}
const common = new Set(readFileSync("src/core/metadata/commonObjects.ts", "utf8").split("`")[1].split(/\s+/).filter(Boolean));
const cache = JSON.parse(readFileSync(source, "utf8"));
if (!Array.isArray(cache.entries)) {
  console.error("That file is not a column cache.");
  process.exit(1);
}
const usable = /^[A-Z][A-Z0-9_$#]{0,127}$/;
const rows = cache.entries
  .filter((e) => common.has(e.table) && Array.isArray(e.columns))
  .map((e) => [e.table, e.columns.filter((c) => typeof c === "string" && usable.test(c))])
  .filter(([, cols]) => cols.length > 0)
  .sort((a, b) => (a[0] < b[0] ? -1 : 1));

const file = readFileSync("src/core/metadata/commonColumns.ts", "utf8");
const start = file.indexOf("const SEED");
const end = file.indexOf("\n\nlet byTable");
const body = rows.length === 0 ? "[];" : `[\n${rows.map(([t, c]) => `  [${JSON.stringify(t)}, ${JSON.stringify(c.join(" "))}],`).join("\n")}\n];`;
writeFileSync("src/core/metadata/commonColumns.ts", `${file.slice(0, start)}const SEED: readonly (readonly [string, string])[] = ${body}${file.slice(end)}`);
console.log(`Wrote columns for ${rows.length} of ${common.size} common tables and views.`);
