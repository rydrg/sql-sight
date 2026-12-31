// Turns the plain Electron program into ours: icon, version details, the checksum of app.asar, and the fuses.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { getRawHeader } from "@electron/asar";
import { flipFuses, FuseV1Options, FuseVersion } from "@electron/fuses";
import { Data, NtExecutable, NtExecutableResource, Resource } from "resedit";

const LANGUAGE = { lang: 1033, codepage: 1200 };

/** Write the icon, the version details and the checksum that Electron compares app.asar with at every start. */
export async function brandProgram(exe, { icon, version, strings, asar }) {
  const program = NtExecutable.from(await readFile(exe));
  const resources = NtExecutableResource.from(program);

  const group = Resource.IconGroupEntry.fromEntries(resources.entries)[0];
  if (group === undefined) throw new Error("The Electron program has no icon to replace.");
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, Data.IconFile.from(await readFile(icon)).icons.map((item) => item.data));

  const info = Resource.VersionInfo.fromEntries(resources.entries)[0];
  if (info === undefined) throw new Error("The Electron program has no version details to replace.");
  const [major = 0, minor = 0, patch = 0] = version.replace(/-.*$/, "").split(".").map(Number);
  for (const old of info.getAllLanguagesForStringValues()) info.removeAllStringValues(old);
  info.setFileVersion(major, minor, patch, 0, LANGUAGE.lang);
  info.setProductVersion(major, minor, patch, 0, LANGUAGE.lang);
  info.setStringValues(LANGUAGE, { ...strings, FileVersion: `${String(major)}.${String(minor)}.${String(patch)}.0`, ProductVersion: version });
  info.outputToResourceEntries(resources.entries);

  const value = createHash("sha256").update(getRawHeader(asar).headerString).digest("hex");
  resources.entries = resources.entries.filter((e) => e.type !== "INTEGRITY");
  resources.entries.push({ type: "INTEGRITY", id: "ELECTRONASAR", ...LANGUAGE, bin: Buffer.from(JSON.stringify([{ file: "resources\\app.asar", alg: "SHA256", value }])) });

  resources.outputResource(program);
  await writeFile(exe, Buffer.from(program.generate()));
}

/** Fuses are switches inside the program file. Every one is named, so an Electron update with a new fuse stops the build. */
export async function setFuses(exe) {
  await flipFuses(exe, {
    version: FuseVersion.V1,
    strictlyRequireAllFuses: true,
    // Nobody can use SQLSight.exe to run a script of their own.
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    // Only our own app.asar starts, and only when it is not changed.
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    // The window loads app:// pages only.
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
    // As Electron sets them. The app keeps no cookies on the disk.
    [FuseV1Options.EnableCookieEncryption]: false,
    [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false,
    [FuseV1Options.WasmTrapHandlers]: true,
  });
}
