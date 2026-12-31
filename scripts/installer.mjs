// Builds the Windows installer (release/SQLSight-<version>-setup.exe) from the packaged folder, with Inno Setup 6.
// Run `npm run package` first, then `npm run installer`. Inno Setup is a build tool, not an npm dependency: install it
// once (https://jrsoftware.org/isinfo.php) or point the ISCC environment variable at ISCC.exe. The result is unsigned.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { writeChecksums } from "./checksums.mjs";

const pkg = JSON.parse(await readFile("package.json", "utf8"));
const name = `SQLSight-${pkg.version}-win-x64`;
const release = process.env["RELEASE_DIR"] ?? "release";
const source = resolve(release, name);
if (!existsSync(`${source}/SQLSight.exe`)) throw new Error(`${source} is missing. Run npm run package first.`);

const local = process.env["LOCALAPPDATA"] ?? "";
const candidates = [
  process.env["ISCC"],
  `${process.env["ProgramFiles(x86)"] ?? "C:/Program Files (x86)"}/Inno Setup 6/ISCC.exe`,
  `${process.env["ProgramFiles"] ?? "C:/Program Files"}/Inno Setup 6/ISCC.exe`,
  `${local}/Programs/Inno Setup 6/ISCC.exe`,
].filter((p) => typeof p === "string" && p !== "");
const iscc = candidates.find((p) => existsSync(p));
if (iscc === undefined) throw new Error("Inno Setup 6 was not found. Install it (https://jrsoftware.org/isinfo.php) or set the ISCC environment variable to the path of ISCC.exe.");

const [major = "0", minor = "0", patch = "0"] = pkg.version.replace(/-.*$/, "").split(".");
const defines = {
  AppVersion: pkg.version,
  NumericVersion: `${major}.${minor}.${patch}.0`,
  SourceDir: source,
  OutputDir: resolve(release),
  IconFile: resolve("src/ui/assets/icon.ico"),
  LicenseFile: resolve("LICENSE"),
};
const args = [...Object.entries(defines).map(([key, value]) => `/D${key}=${value}`), resolve("scripts/installer/SQLSight.iss")];
const run = spawnSync(iscc, args, { stdio: "inherit", shell: false });
if (run.status !== 0) throw new Error(`Inno Setup failed (${String(run.status)}).`);
await writeChecksums(release, pkg.version);
console.log(`Built ${release}/SQLSight-${pkg.version}-setup.exe`);
