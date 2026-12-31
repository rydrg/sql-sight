// Bundles the window (React UI and the Monaco editor) into dist/ui/, served by the
// shell as app://local/. Nothing is fetched at run time: scripts, workers, styles
// and fonts all come from this folder.
import { build } from "esbuild";
import { saveBundledPackages } from "./bundled-packages.mjs";
import { cp, mkdir, readFile, rm } from "node:fs/promises";

const version = JSON.parse(await readFile("package.json", "utf8")).version;

await rm("dist/ui", { recursive: true, force: true });
await mkdir("dist/ui", { recursive: true });

const results = [];
const common = {
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "chrome140",
  sourcemap: false,
  metafile: true,
  minify: true,
  define: { "process.env.NODE_ENV": '"production"', __APP_VERSION__: JSON.stringify(version), __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  logLevel: "info",
};

results.push(await build({
  ...common,
  entryPoints: ["src/ui/main.tsx"],
  outfile: "dist/ui/main.js",
  jsx: "automatic",
  // Monaco's icon font is copied next to the stylesheet and loaded from the app itself.
  loader: { ".ttf": "file" },
  assetNames: "[name]-[hash]",
}));

// Monaco's background worker, loaded by the editor as ./editor.worker.js.
results.push(await build({
  ...common,
  entryPoints: ["node_modules/monaco-editor/esm/vs/editor/editor.worker.js"],
  outfile: "dist/ui/editor.worker.js",
}));

await cp("src/ui/index.html", "dist/ui/index.html");
// The logo shown in About, and the icon of the window and the taskbar button.
await cp("src/ui/assets/logo.png", "dist/ui/logo.png");
await cp("src/ui/assets/icon.ico", "dist/ui/icon.ico");

await saveBundledPackages("ui", results);
