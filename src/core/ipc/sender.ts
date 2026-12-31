/**
 * Who may send a message to the privileged side. Only the app's own main window
 * page, in its top frame, qualifies. The SSO window, any frame inside a page, and
 * any other address are refused, so web content can never reach the handlers.
 */

export interface SenderFrame {
  /** Address of the frame that sent the message. */
  readonly url: string;
  /** True for the top frame of a window; false for an iframe. */
  readonly isMainFrame: boolean;
}

function key(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.username !== "" || url.password !== "") return null;
  // The query string and fragment are ignored; scheme, host and path must match exactly.
  // File paths are not case sensitive on Windows.
  const path = url.protocol === "file:" ? url.pathname.toLowerCase() : url.pathname;
  return `${url.protocol}//${url.host.toLowerCase()}${path}`;
}

/**
 * Build the check from the app's allowed page addresses (for example the packaged
 * index.html as a file address). A bad address in the list is a programming
 * mistake and fails at start-up rather than silently allowing nothing.
 */
export function createSenderCheck(allowedUrls: readonly string[]): (frame: SenderFrame) => boolean {
  const allowed = new Set<string>();
  for (const raw of allowedUrls) {
    const k = key(raw);
    if (k === null) throw new RangeError("An allowed sender address is not a valid URL.");
    allowed.add(k);
  }
  return (frame) => {
    if (!frame.isMainFrame) return false;
    const k = key(frame.url);
    return k !== null && allowed.has(k);
  };
}
