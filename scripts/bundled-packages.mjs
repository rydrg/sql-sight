// Which npm packages are really in a bundle, from esbuild's own report. The build scripts write the list to
// dist/meta/, and the packaging step makes THIRD-PARTY-NOTICES.txt from it. dist/meta/ is not shipped.
import { mkdir, writeFile } from "node:fs/promises";

/** The package folders ("node_modules/react") whose code is in the output of these builds. */
export function bundledPackages(metafiles) {
  const found = new Set();
  for (const meta of metafiles) {
    for (const output of Object.values(meta.outputs)) {
      for (const [input, { bytesInOutput }] of Object.entries(output.inputs)) {
        // The last node_modules in the path: a package can hold its own copy of another one.
        const folder = /^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+/.exec(input)?.[0];
        if (folder !== undefined && bytesInOutput > 0) found.add(folder);
      }
    }
  }
  return [...found].sort();
}

export async function saveBundledPackages(name, results) {
  await mkdir("dist/meta", { recursive: true });
  await writeFile(`dist/meta/${name}.json`, `${JSON.stringify(bundledPackages(results.map((r) => r.metafile)), null, 2)}\n`);
}
