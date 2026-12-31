import { SaxesParser } from "saxes";

/**
 * Safe XML reading for BI Publisher responses.
 *
 * - No DTDs and no entity declarations: any DOCTYPE is an error, so external and
 *   internal entity tricks (XXE, entity expansion) never start. Only the five
 *   predefined entities and character references are understood; anything else
 *   is a parse error.
 * - Nothing is ever fetched: saxes performs no I/O.
 * - Errors report a position only, never the content.
 */

export interface SaxHandlers {
  readonly onOpen: (localName: string, selfClosing: boolean) => void;
  readonly onText: (text: string) => void;
  readonly onClose: (localName: string) => void;
}

export type SaxOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "malformed" | "doctype" | "stopped" };

const FEED_SIZE = 64 * 1024;

/** Drop any namespace prefix: soap:Fault becomes Fault. */
export function localName(qualified: string): string {
  const i = qualified.indexOf(":");
  return i === -1 ? qualified : qualified.slice(i + 1);
}

/**
 * Feed `xml` to the parser in chunks. `shouldStop` is checked between chunks and
 * after each event batch so a caller can stop early (for example at a row limit).
 */
export function readXml(xml: string, handlers: SaxHandlers, shouldStop: () => boolean): SaxOutcome {
  if (xml.includes("<!DOCTYPE") || xml.includes("<!ENTITY")) {
    return { ok: false, reason: "doctype" };
  }

  const parser = new SaxesParser({ xmlns: false, position: false });
  const state: { failure: "malformed" | "doctype" | null } = { failure: null };

  parser.on("error", () => {
    state.failure ??= "malformed";
  });
  parser.on("doctype", () => {
    state.failure ??= "doctype";
  });
  parser.on("opentag", (tag) => {
    if (state.failure === null) handlers.onOpen(localName(tag.name), tag.isSelfClosing);
  });
  parser.on("text", (t) => {
    if (state.failure === null) handlers.onText(t);
  });
  parser.on("cdata", (t) => {
    if (state.failure === null) handlers.onText(t);
  });
  parser.on("closetag", (tag) => {
    if (state.failure === null) handlers.onClose(localName(tag.name));
  });

  try {
    for (let i = 0; i < xml.length; i += FEED_SIZE) {
      parser.write(xml.slice(i, i + FEED_SIZE));
      if (state.failure !== null) return { ok: false, reason: state.failure };
      if (shouldStop()) return { ok: false, reason: "stopped" };
    }
    parser.close();
  } catch {
    return { ok: false, reason: state.failure ?? "malformed" };
  }
  return state.failure === null ? { ok: true } : { ok: false, reason: state.failure };
}
