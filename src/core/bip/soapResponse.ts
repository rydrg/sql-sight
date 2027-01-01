/**
 * Reads the SOAP 1.1 reply from the report service: the base64 report bytes on
 * success, or a typed error for a login failure, a missing permission, a database
 * error (ORA-nnnnn) or any other fault. Error text shown to people is written here;
 * the raw response is never included.
 */

import { err, ok } from "./errors";
import type { BipError, Result } from "./errors";
import { readXml } from "./xmlSafe";

export interface ReportPayload {
  /** The report bytes, still base64 encoded. */
  readonly reportBase64: string;
  readonly contentType: string | null;
}

export const NO_REPORT_ACCESS: BipError = {
  kind: "permission",
  message: "This account cannot run the proxy report. Check the report path, and ask an administrator for access to the report and its data model.",
};

export function classifyFault(text: string): BipError {
  if (/invalid username or password|failed to log into/i.test(text)) {
    return { kind: "auth", message: "BI Publisher rejected the user name or password." };
  }
  if (/InvalidSecurity|FailedAuthentication|security token/i.test(text)) {
    return { kind: "auth", message: "BI Publisher did not accept this sign-in. Check the user name and password. If they are correct, choose Basic Auth (legacy) in Settings, then Environments." };
  }
  if (/does not have (?:the )?(?:permission|access)|not authorized|no permission|access ?denied|report definition not found/i.test(text)) {
    return NO_REPORT_ACCESS;
  }
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  // The first ORA error is the real one. ORA-06512 only says where it happened, and ORA-19202 only that it was found while rows were read.
  for (const line of lines) {
    const m = /ORA-(\d{5})/.exec(line);
    if (m !== null && m[1] !== "06512" && m[1] !== "19202") {
      return { kind: "database", code: `ORA-${m[1] ?? ""}`, message: line.slice(m.index).slice(0, 400) };
    }
  }
  return { kind: "fault", message: "BI Publisher returned an error. Check the report path and the proxy report setup." };
}

/**
 * Read a SOAP 1.1 response. Returns the base64 report bytes on success, or a
 * typed error for a SOAP fault, an HTTP error or an unreadable response.
 */
export function parseSoapResponse(status: number, body: string): Result<ReportPayload> {
  let faultText = "";
  let reportBase64 = "";
  let contentType = "";
  const seen = { fault: false, report: false };
  let current: "faultstring" | "text" | "reportBytes" | "reportContentType" | null = null;
  let inFault = false;

  const outcome = readXml(
    body,
    {
      onOpen: (name) => {
        if (name === "Fault") {
          seen.fault = true;
          inFault = true;
        } else if (name === "faultstring" || (inFault && name === "Text")) {
          current = name === "faultstring" ? "faultstring" : "text";
        } else if (name === "reportBytes") {
          seen.report = true;
          current = "reportBytes";
        } else if (name === "reportContentType") {
          current = "reportContentType";
        }
      },
      onText: (t) => {
        if (current === "faultstring" || current === "text") faultText += `${t}\n`;
        else if (current === "reportBytes") reportBase64 += t;
        else if (current === "reportContentType") contentType += t;
      },
      onClose: (name) => {
        if (name === "Fault") inFault = false;
        current = null;
      },
    },
    () => false,
  );

  if (!outcome.ok) {
    if (status === 401) return err({ kind: "auth", message: "BI Publisher rejected the user name or password." });
    if (status !== 200) return err({ kind: "http", status, message: `BI Publisher returned HTTP ${String(status)}.` });
    return err({ kind: "invalid_response", message: "The response from BI Publisher could not be read." });
  }

  if (seen.fault) return err(classifyFault(faultText));
  if (status === 401) return err({ kind: "auth", message: "BI Publisher rejected the user name or password." });
  if (status !== 200) return err({ kind: "http", status, message: `BI Publisher returned HTTP ${String(status)}.` });
  if (!seen.report) return err({ kind: "invalid_response", message: "The response from BI Publisher did not contain a report." });

  return ok({ reportBase64: reportBase64.trim(), contentType: contentType.trim() === "" ? null : contentType.trim() });
}
