/**
 * Runs the tests of one or more groups from tests/groups.json, always with the group "common".
 *
 *   npm run test:group                      lists the groups
 *   npm run test:group -- editor            unit tests, then the app tests (app windows open)
 *   npm run test:group -- editor files
 *   npm run test:group -- editor --unit     unit tests only
 */

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = resolve(import.meta.dirname, "..");

/** The test files of these groups, of the groups they include, and of "common". Throws on a name that is not a group. */
export function pickTests(groups, names) {
  const wanted = new Set();
  const add = (name) => {
    if (!Object.hasOwn(groups, name)) throw new Error(`There is no test group "${name}". The groups are: ${Object.keys(groups).join(", ")}.`);
    if (wanted.has(name)) return;
    wanted.add(name);
    for (const other of groups[name].includes ?? []) add(other);
  };
  for (const name of ["common", ...names]) add(name);
  const files = (kind) => [...wanted].flatMap((name) => groups[name][kind]);
  return { groups: [...wanted], unit: files("unit"), app: files("app") };
}

function run(script, args) {
  const { status } = spawnSync(process.execPath, [join(ROOT, script), ...args], { cwd: ROOT, stdio: "inherit" });
  if (status !== 0) process.exit(status ?? 1);
}

function main(args) {
  const groups = JSON.parse(readFileSync(join(ROOT, "tests", "groups.json"), "utf8"));
  const unknown = args.find((a) => a.startsWith("-") && a !== "--unit");
  if (unknown !== undefined) throw new Error(`There is no option "${unknown}". The only option is --unit.`);
  const names = args.filter((a) => a !== "--unit");
  if (names.length === 0) {
    for (const [name, { covers, unit, app }] of Object.entries(groups)) console.log(`${name.padEnd(12)} ${unit.length} unit, ${app.length} app. ${covers}`);
    console.log("\nRun a group with: npm run test:group -- <name>");
    return;
  }
  const picked = pickTests(groups, names);
  const vitest = "node_modules/vitest/vitest.mjs";
  console.log(`Groups: ${picked.groups.join(", ")}`);
  run(vitest, ["run", ...picked.unit]);
  if (args.includes("--unit") || picked.app.length === 0) return;
  // The app tests start the built app, so it is built first, as in test:app.
  run("scripts/build-shell.mjs", []);
  run("scripts/build-ui.mjs", []);
  run("node_modules/electron/install.js", []);
  run(vitest, ["run", "--config", "tests/app/vitest.config.ts", ...picked.app]);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
