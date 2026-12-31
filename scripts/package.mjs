// Builds the portable Windows folder and zip in release/. Run `npm run package`. Each run replaces only the folder
// and zip of the current version; run/ (ignored by git) is the place to keep a copy you use day to day.
// The Electron runtime is copied, the app is placed in resources/app.asar, and a `data` folder beside the exe turns on
// portable mode (all settings stay next to the program). The result is unsigned. RELEASE_DIR names another output folder.
import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createPackageWithOptions } from "@electron/asar";
import { writeChecksums } from "./checksums.mjs";
import { brandProgram, setFuses } from "./harden.mjs";
import { collectNotices } from "./notices.mjs";

const run = (command, args, options = {}) => {
  const r = spawnSync(command, args, { stdio: "inherit", shell: false, ...options });
  if (r.status !== 0) throw new Error(`${command} ${args.join(" ")} failed (${String(r.status)})`);
};

const pkg = JSON.parse(await readFile("package.json", "utf8"));
const name = `SQLSight-${pkg.version}-win-x64`;
const release = process.env["RELEASE_DIR"] ?? "release";
const out = `${release}/${name}`;

// The runtime: the pinned electron package downloads and checks its own binary on first use.
const electronDist = "node_modules/electron/dist";
if (!existsSync(`${electronDist}/electron.exe`)) run(process.execPath, ["node_modules/electron/install.js"]);
if (!existsSync(`${electronDist}/electron.exe`)) throw new Error("The Electron runtime is missing. Run npm ci, then try again.");
for (const file of ["dist/main.cjs", "dist/worker.cjs", "dist/preload.cjs", "dist/ui/main.js"]) {
  if (!existsSync(file)) throw new Error(`${file} is missing. Run npm run build first.`);
}

// First, because it stops the build when a license is missing.
const notices = collectNotices();

// Only this version's folder and zip are replaced. Other versions in release/ stay where they are, and so does
// anything else kept there. A copy that is running, or a file open in another program, blocks the removal.
try {
  await rm(out, { recursive: true, force: true });
  await rm(`${release}/${name}.zip`, { force: true });
} catch (error) {
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  if (code === "EBUSY" || code === "EPERM" || code === "ENOTEMPTY") throw new Error(`${out} is in use. Close SQL Sight if it is running from that folder, then try again. To keep running a build while you package, copy it to the run/ folder first.`);
  throw error;
}
await mkdir(out, { recursive: true });
await cp(electronDist, out, { recursive: true });
await rename(`${out}/electron.exe`, `${out}/SQLSight.exe`);
await rm(`${out}/resources/default_app.asar`, { force: true });

// The app goes into one file, app.asar. The program checks it at every start.
const app = `${out}-app`;
await rm(app, { recursive: true, force: true });
await mkdir(app, { recursive: true });
await writeFile(`${app}/package.json`, `${JSON.stringify({ name: pkg.name, version: pkg.version, description: pkg.description, license: pkg.license, main: "dist/main.cjs", private: true }, null, 2)}\n`);
for (const part of ["main.cjs", "worker.cjs", "preload.cjs", "ui"]) await cp(`dist/${part}`, `${app}/dist/${part}`, { recursive: true });
// The only module that stays outside the bundle: the native credential-store library.
for (const dir of ["keyring", "keyring-win32-x64-msvc"]) await cp(`node_modules/@napi-rs/${dir}`, `${app}/node_modules/@napi-rs/${dir}`, { recursive: true });
// Windows loads a native module only from a real file, so that one stays beside app.asar.
await createPackageWithOptions(app, `${out}/resources/app.asar`, { unpack: "*.node" });
await rm(app, { recursive: true, force: true });

// The icon comes from `node scripts/make-icon.mjs`.
await brandProgram(`${out}/SQLSight.exe`, {
  icon: "src/ui/assets/icon.ico",
  version: pkg.version,
  strings: { ProductName: "SQL Sight", CompanyName: "SQL Sight", LegalCopyright: "Licensed under the Apache License, Version 2.0", FileDescription: "SQL Sight", InternalName: "SQLSight", OriginalFilename: "SQLSight.exe" },
  asar: `${out}/resources/app.asar`,
});
await setFuses(`${out}/SQLSight.exe`);

await cp("LICENSE", `${out}/SQLSight-LICENSE.txt`);
await cp("NOTICE", `${out}/SQLSight-NOTICE.txt`);
await writeFile(`${out}/THIRD-PARTY-NOTICES.txt`, notices);
await mkdir(`${out}/data`, { recursive: true });
await writeFile(`${out}/data/README.txt`, "This folder holds your SQL Sight settings, history and autosaved text while it exists. Delete it to store them in your Windows profile instead.\r\nPasswords are never stored here; they are in Windows Credential Manager.\r\n");

// A zip with the folder at its root, made with the compression that ships with Windows.
run("powershell", ["-NoProfile", "-Command", `Compress-Archive -Path '${name}' -DestinationPath '${name}.zip' -CompressionLevel Optimal`], { cwd: release });
await writeChecksums(release, pkg.version);
console.log(`Built ${release}/${name}.zip`);
