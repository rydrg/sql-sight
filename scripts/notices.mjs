// Makes THIRD-PARTY-NOTICES.txt: the license of every npm package that the app ships. It stops with an error when
// a package has no license text, or a license that nobody has looked at yet, so a release cannot miss one.
import { existsSync, readdirSync, readFileSync } from "node:fs";

/** Licenses that the app may ship with. Look at a new one before you add it. */
const ACCEPTED = new Set(["MIT", "ISC", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "0BSD"]);
const LICENSE_FILE = /^(?:licen[cs]e|copying|notice|third-?party-?notices)/i;
const LINE = "=".repeat(80);

/** One package: its name, version, license and the full text of its license files. */
export function readNotice(folder, textFolder) {
  const pkg = JSON.parse(readFileSync(`${folder}/package.json`, "utf8"));
  if (typeof pkg.license !== "string" || !ACCEPTED.has(pkg.license)) {
    throw new Error(`${pkg.name} has the license ${JSON.stringify(pkg.license)}. Read it, then add it to ACCEPTED in scripts/notices.mjs if the app may use it.`);
  }
  const texts = readdirSync(folder, { withFileTypes: true })
    .filter((e) => e.isFile() && LICENSE_FILE.test(e.name))
    .map((e) => readFileSync(`${folder}/${e.name}`, "utf8"));
  const own = `${textFolder}/${pkg.name.replace("/", "__")}.txt`;
  if (texts.length === 0 && existsSync(own)) texts.push(readFileSync(own, "utf8"));
  if (texts.join("").trim() === "") throw new Error(`${pkg.name} has no license text. Copy it from the project's repository to ${own}.`);
  return { name: pkg.name, version: pkg.version, license: pkg.license, text: texts.map((t) => t.replace(/\r\n?/g, "\n").trim()).join("\n\n") };
}

/** The whole file, with Windows line endings. `extras` are parts that are not npm packages of their own. */
export function noticesText(notices, extras = []) {
  const all = [...notices.map((n) => ({ title: `${n.name} ${n.version} (${n.license})`, text: n.text })), ...extras].sort((a, b) => (a.title < b.title ? -1 : 1));
  return [
    "SQL Sight: third-party notices",
    "",
    "SQL Sight contains the software below. Each part keeps its own license.",
    "Electron and Chromium have their own files: LICENSE and LICENSES.chromium.html.",
    "",
    ...all.map((n) => `- ${n.title}`),
    ...all.flatMap((n) => ["", LINE, n.title, LINE, "", n.text]),
    "",
  ].join("\n").replace(/\n/g, "\r\n");
}

/** Everything that this build ships: what esbuild put in the bundles, the direct dependencies, and the native module. */
export function collectNotices() {
  const list = (name) => JSON.parse(readFileSync(`dist/meta/${name}.json`, "utf8"));
  const direct = Object.keys(JSON.parse(readFileSync("package.json", "utf8")).dependencies).map((name) => `node_modules/${name}`);
  const folders = new Set([...list("ui"), ...list("shell"), ...direct]);
  const native = JSON.parse(readFileSync("node_modules/@napi-rs/keyring-win32-x64-msvc/package.json", "utf8"));
  return noticesText([...folders].map((folder) => readNotice(folder, "scripts/licenses")), [
    { title: `${native.name} ${native.version} (${native.license}), with Rust crates`, text: readFileSync("node_modules/@napi-rs/keyring-win32-x64-msvc/LICENSE.third-party.md", "utf8").trim() },
    // Monaco has these inside its own package, and its notices do not name them.
    { title: "DOMPurify, inside monaco-editor (Apache-2.0)", text: readFileSync("node_modules/dompurify/LICENSE", "utf8").trim() },
    { title: "Codicons font, inside monaco-editor (CC-BY-4.0)", text: readFileSync("scripts/licenses/codicons.txt", "utf8").trim() },
  ]);
}
