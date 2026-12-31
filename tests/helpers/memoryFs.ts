import type { FileSystemPort } from "../../src/core/storage/ports";

export type FsOp = "readText" | "writeTextSynced" | "rename" | "copy" | "remove" | "makeDir";

/** In-memory file system with fault injection, to test crash safety. */
export class MemoryFs implements FileSystemPort {
  readonly files = new Map<string, string>();
  readonly log: string[] = [];
  /** A counter standing in for modification time: every write bumps it. */
  private readonly mtimes = new Map<string, number>();
  private tick = 0;

  /** Change a file the way another program would: new text, new modification time, no fault injection. */
  externalWrite(path: string, text: string): void {
    this.files.set(path, text);
    this.mtimes.set(path, (this.tick += 1));
  }
  private fault: { op: FsOp; match: string; remaining: number; partial: boolean } | null = null;

  /** Make the next `times` calls of `op` on a path containing `match` throw. `partial` leaves half-written content behind (writeTextSynced only). */
  failNext(op: FsOp, match: string, times = 1, partial = false): void {
    this.fault = { op, match, remaining: times, partial };
  }

  private maybeFail(op: FsOp, path: string): "fail" | "partial" | null {
    const f = this.fault;
    if (f === null || f.op !== op || !path.includes(f.match) || f.remaining <= 0) return null;
    f.remaining -= 1;
    return f.partial ? "partial" : "fail";
  }

  readText(path: string): Promise<string | null> {
    if (this.maybeFail("readText", path) !== null) return Promise.reject(new Error("injected readText failure"));
    return Promise.resolve(this.files.get(path) ?? null);
  }

  /** Files whose bytes are not the UTF-8 form of a text. */
  readonly binary = new Map<string, Uint8Array>();
  readBytes(path: string): Promise<Uint8Array | null> {
    if (this.maybeFail("readText", path) !== null) return Promise.reject(new Error("injected readText failure"));
    const text = this.files.get(path);
    return Promise.resolve(this.binary.get(path) ?? (text === undefined ? null : new TextEncoder().encode(text)));
  }

  stat(path: string): Promise<{ readonly mtimeMs: number; readonly size: number } | null> {
    const text = this.files.get(path);
    return Promise.resolve(text === undefined ? null : { mtimeMs: this.mtimes.get(path) ?? 0, size: text.length });
  }

  listDir(path: string): Promise<readonly { readonly name: string; readonly isFile: boolean }[] | null> {
    const prefix = `${path.replace(/\\$/, "")}\\`;
    const names = new Set<string>();
    let any = false;
    for (const key of this.files.keys()) {
      if (!key.toLowerCase().startsWith(prefix.toLowerCase())) continue;
      any = true;
      const rest = key.slice(prefix.length);
      if (!rest.includes("\\")) names.add(rest);
    }
    return Promise.resolve(any || this.dirs.has(path.toLowerCase()) ? [...names].map((name) => ({ name, isFile: true })) : null);
  }

  /** Mark an empty folder as existing. */
  addDir(path: string): void {
    this.dirs.add(path.toLowerCase());
  }
  private readonly dirs = new Set<string>();

  exists(path: string): Promise<boolean> {
    return Promise.resolve(this.files.has(path));
  }

  writeTextSynced(path: string, data: string | Uint8Array): Promise<void> {
    const text = typeof data === "string" ? data : new TextDecoder().decode(data);
    if (typeof data === "string") this.binary.delete(path);
    else this.binary.set(path, data);
    this.log.push(`write ${path}`);
    const f = this.maybeFail("writeTextSynced", path);
    if (f === "partial") this.files.set(path, text.slice(0, Math.floor(text.length / 2)));
    if (f !== null) return Promise.reject(new Error("injected write failure"));
    this.files.set(path, text);
    this.mtimes.set(path, (this.tick += 1));
    return Promise.resolve();
  }

  rename(from: string, to: string): Promise<void> {
    this.log.push(`rename ${from} -> ${to}`);
    if (this.maybeFail("rename", from) !== null || this.maybeFail("rename", to) !== null) return Promise.reject(new Error("injected rename failure"));
    const v = this.files.get(from);
    if (v === undefined) return Promise.reject(new Error("rename: source missing"));
    this.files.delete(from);
    this.files.set(to, v);
    const bytes = this.binary.get(from);
    this.binary.delete(from);
    if (bytes === undefined) this.binary.delete(to);
    else this.binary.set(to, bytes);
    this.mtimes.set(to, this.mtimes.get(from) ?? (this.tick += 1));
    this.mtimes.delete(from);
    return Promise.resolve();
  }

  copy(from: string, to: string): Promise<void> {
    this.log.push(`copy ${from} -> ${to}`);
    if (this.maybeFail("copy", from) !== null) return Promise.reject(new Error("injected copy failure"));
    const v = this.files.get(from);
    if (v === undefined) return Promise.reject(new Error("copy: source missing"));
    this.files.set(to, v);
    this.mtimes.set(to, (this.tick += 1));
    return Promise.resolve();
  }

  remove(path: string): Promise<void> {
    this.log.push(`remove ${path}`);
    if (this.maybeFail("remove", path) !== null) return Promise.reject(new Error("injected remove failure"));
    this.files.delete(path);
    return Promise.resolve();
  }

  makeDir(path: string): Promise<void> {
    if (this.maybeFail("makeDir", path) !== null) return Promise.reject(new Error("injected makeDir failure"));
    return Promise.resolve();
  }
}
