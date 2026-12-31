/** UTF-8 aware base64 helpers built on web-standard APIs only (core/ imports no framework). */

/** Largest slice passed to String.fromCharCode at once; bigger spreads can overflow the call stack. */
const CHUNK = 0x8000;

/** Base64 of the UTF-8 bytes of the text. */
export function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** Returns null when the input is not valid base64 or not valid UTF-8. */
export function decodeBase64Utf8(base64: string): string | null {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
