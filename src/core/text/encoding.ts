/**
 * The encoding of a text file. A file is read in its own encoding and saved in the same one, so other programs can
 * still read it. A file that is not Unicode text is refused: a wrong guess would damage its letters on the next Save.
 */

export type TextEncoding = "utf8" | "utf8-bom" | "utf16le" | "utf16be";
export type Decoded = { readonly ok: true; readonly text: string; readonly encoding: TextEncoding } | { readonly ok: false };

/** Decode a file by its byte-order mark. Without one it must be valid UTF-8. */
export function decodeText(bytes: Uint8Array): Decoded {
  const encoding: TextEncoding =
    bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? "utf8-bom" : bytes[0] === 0xff && bytes[1] === 0xfe ? "utf16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf16be" : "utf8";
  try {
    // The decoder removes the byte-order mark, and throws on bytes that are not text in this encoding.
    const text = new TextDecoder(encoding === "utf16le" ? "utf-16le" : encoding === "utf16be" ? "utf-16be" : "utf-8", { fatal: true }).decode(bytes);
    // A zero character is in programs and in UTF-16 files without a mark, not in SQL.
    return text.includes("\0") ? { ok: false } : { ok: true, text, encoding };
  } catch {
    return { ok: false };
  }
}

/** The bytes of a text in an encoding, with its byte-order mark. */
export function encodeText(text: string, encoding: TextEncoding): Uint8Array {
  if (encoding === "utf8") return new TextEncoder().encode(text);
  if (encoding === "utf8-bom") return new TextEncoder().encode(`\uFEFF${text}`);
  const bytes = new Uint8Array(2 + text.length * 2);
  const view = new DataView(bytes.buffer);
  const littleEndian = encoding === "utf16le";
  view.setUint16(0, 0xfeff, littleEndian);
  for (let i = 0; i < text.length; i += 1) view.setUint16(2 + i * 2, text.charCodeAt(i), littleEndian);
  return bytes;
}
