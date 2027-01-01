import { describe, expect, it } from "vitest";
import { parseSoapResponse } from "../../../src/core/bip/soapResponse";

const ok = (b64: string, ct = "text/xml"): string =>
  `<?xml version="1.0"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body><ns2:runReportResponse xmlns:ns2="http://xmlns.oracle.com/oxp/service/v11/PublicReportService"><ns2:runReportReturn><ns2:reportBytes>${b64}</ns2:reportBytes><ns2:reportContentType>${ct}</ns2:reportContentType></ns2:runReportReturn></ns2:runReportResponse></soapenv:Body></soapenv:Envelope>`;

const fault = (text: string): string =>
  `<?xml version="1.0"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body><soapenv:Fault><faultcode>soapenv:Server</faultcode><faultstring>${text}</faultstring></soapenv:Fault></soapenv:Body></soapenv:Envelope>`;

describe("parseSoapResponse: success", () => {
  it("returns the base64 report bytes and content type", () => {
    const r = parseSoapResponse(200, ok("PFJPV1NFVC8+", "text/xml"));
    expect(r).toEqual({ ok: true, value: { reportBase64: "PFJPV1NFVC8+", contentType: "text/xml" } });
  });

  it("joins base64 that is split across lines", () => {
    const r = parseSoapResponse(200, ok("PFJP\nV1NF\nVC8+\n"));
    expect(r.ok && r.value.reportBase64.replace(/\s/g, "")).toBe("PFJPV1NFVC8+");
  });

  it("reads a multi-megabyte payload", () => {
    const big = "QUJD".repeat(1_200_000);
    const r = parseSoapResponse(200, ok(big));
    expect(r.ok && r.value.reportBase64.length).toBe(big.length);
  });
});

describe("parseSoapResponse: faults become typed errors", () => {
  it("classifies a login failure as auth", () => {
    const r = parseSoapResponse(500, fault("java.lang.SecurityException: Failed to log into BI Publisher: invalid username or password"));
    expect(!r.ok && r.error.kind).toBe("auth");
  });

  it("classifies a missing permission as permission", () => {
    const r = parseSoapResponse(500, fault("oracle.xdo.webservice.exception.OperationFailedException: user someone does not have permission to run the report"));
    expect(!r.ok && r.error.kind).toBe("permission");
  });

  it("extracts the ORA code and skips the ORA-06512 location line", () => {
    const text = "java.sql.SQLException: ORA-00942: table or view does not exist\nORA-06512: at line 7\nhttps://docs.oracle.com/error-help/db/ora-00942/";
    const r = parseSoapResponse(500, fault(text));
    expect(!r.ok && r.error).toEqual({ kind: "database", code: "ORA-00942", message: "ORA-00942: table or view does not exist" });
  });

  it("shows the whole Oracle text, however long the Java text before it is", () => {
    const r = parseSoapResponse(500, fault(`failed: due to ${"oracle.xdo.servlet.data.DataException: ".repeat(20)}ORA-01722: invalid number`));
    expect(!r.ok && r.error.message).toBe("ORA-01722: invalid number");
  });

  it("finds the ORA error even when ORA-06512 comes first", () => {
    const r = parseSoapResponse(500, fault("ORA-06512: at line 7\nORA-06539: target of OPEN must be a query"));
    expect(!r.ok && r.error.kind === "database" && r.error.code).toBe("ORA-06539");
  });

  it("returns a generic fault for anything else and does not echo the fault text", () => {
    const r = parseSoapResponse(500, fault("something about C:\\internal\\path and a password"));
    expect(!r.ok && r.error.kind).toBe("fault");
    if (!r.ok) expect(JSON.stringify(r.error)).not.toMatch(/internal|password/);
  });

  it("prefers the fault over a 200 status", () => {
    expect(parseSoapResponse(200, fault("ORA-00942: x")).ok).toBe(false);
  });
});

describe("parseSoapResponse: HTTP and malformed input", () => {
  it("maps HTTP 401 with an unreadable body to auth", () => {
    const r = parseSoapResponse(401, "Unauthorized");
    expect(!r.ok && r.error.kind).toBe("auth");
  });

  it("maps other HTTP errors with an unreadable body to http", () => {
    const r = parseSoapResponse(502, "<html>Bad gateway</html");
    expect(!r.ok && r.error).toEqual({ kind: "http", status: 502, message: "BI Publisher returned HTTP 502." });
  });

  it("rejects a 200 with no report", () => {
    const r = parseSoapResponse(200, '<?xml version="1.0"?><a><b/></a>');
    expect(!r.ok && r.error.kind).toBe("invalid_response");
  });

  it("rejects a non-200 without a fault", () => {
    const r = parseSoapResponse(503, ok("QUJD"));
    expect(!r.ok && r.error.kind).toBe("http");
  });

  it("rejects malformed XML on a 200", () => {
    for (const body of ["", "not xml", "<a><b></a>", ok("QUJD").slice(0, 120)]) {
      const r = parseSoapResponse(200, body);
      expect(!r.ok && r.error.kind).toBe("invalid_response");
    }
  });

  it("rejects DTD and entity payloads without expanding them", () => {
    const xml = '<?xml version="1.0"?><!DOCTYPE e [<!ENTITY x SYSTEM "file:///c:/windows/win.ini">]><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body><reportBytes>&x;</reportBytes></soapenv:Body></soapenv:Envelope>';
    const r = parseSoapResponse(200, xml);
    expect(!r.ok && r.error.kind).toBe("invalid_response");
    if (!r.ok) expect(JSON.stringify(r.error)).not.toMatch(/win\.ini|file:/);
  });
});
