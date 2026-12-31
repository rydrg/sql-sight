// Writes release/SQLSight-<version>-SHA256SUMS.txt for the zip and the installer that are there. Publish it with them.
// Check a download with: Get-FileHash <file>
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

export async function writeChecksums(release, version) {
  const lines = [];
  for (const name of [`SQLSight-${version}-win-x64.zip`, `SQLSight-${version}-setup.exe`]) {
    if (!existsSync(`${release}/${name}`)) continue;
    const hash = createHash("sha256");
    await pipeline(createReadStream(`${release}/${name}`), hash);
    lines.push(`${hash.digest("hex")}  ${name}\n`);
  }
  await writeFile(`${release}/SQLSight-${version}-SHA256SUMS.txt`, lines.join(""));
}
