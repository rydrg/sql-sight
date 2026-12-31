/**
 * Port: the file system. The shell supplies the real implementation; tests use an
 * in-memory one. Paths are already canonical when they reach this interface.
 */
export interface FileSystemPort {
  /** File contents as UTF-8 text, or null when the file does not exist. */
  readText(path: string): Promise<string | null>;
  /** File contents as they are on the disk, or null when the file does not exist. */
  readBytes(path: string): Promise<Uint8Array | null>;
  /** True when a file exists. Cheaper than readText when the contents are not needed (backup rotation). */
  exists(path: string): Promise<boolean>;
  /** Create or replace a file, write the text (as UTF-8) or the bytes, and flush it to disk before resolving. */
  writeTextSynced(path: string, text: string | Uint8Array): Promise<void>;
  /** Move a file; an existing destination is replaced in one step. */
  rename(from: string, to: string): Promise<void>;
  /** Copy a file, replacing the destination. */
  copy(from: string, to: string): Promise<void>;
  /** Delete a file; no error when it is already gone. */
  remove(path: string): Promise<void>;
  /** Size and modification time, or null when the file does not exist. Used to notice changes made outside the app. */
  stat(path: string): Promise<{ readonly mtimeMs: number; readonly size: number } | null>;
  /** The entries of a folder, or null when the folder does not exist. */
  listDir(path: string): Promise<readonly { readonly name: string; readonly isFile: boolean }[] | null>;
  /** Create a folder and any missing parents. */
  makeDir(path: string): Promise<void>;
}
