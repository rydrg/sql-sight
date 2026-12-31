// Bundles the Electron main process and the preload script into dist/.
// The preload must be one self-contained file because it runs in the sandbox.
import { build } from "esbuild";
import { saveBundledPackages } from "./bundled-packages.mjs";

const results = [];
const common = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  sourcemap: false,
  metafile: true,
  logLevel: "info",
};

results.push(await build({
  ...common,
  entryPoints: ["src/shell/main.ts"],
  outfile: "dist/main.cjs",
  // electron is provided at run time; the keyring library is a native module and stays outside the bundle.
  external: ["electron", "@napi-rs/keyring"],
}));

// Reads large results and builds export files on its own thread.
results.push(await build({
  ...common,
  entryPoints: ["src/shell/resultWorker.ts"],
  outfile: "dist/worker.cjs",
}));

results.push(await build({
  ...common,
  entryPoints: ["src/shell/preload.ts"],
  outfile: "dist/preload.cjs",
  external: ["electron"],
}));

await saveBundledPackages("shell", results);
