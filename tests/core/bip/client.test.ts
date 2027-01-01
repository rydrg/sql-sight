import { describe, expect, it } from "vitest";
import { ResponseTooLargeError, createBipClient } from "../../../src/core/bip/client";
import type { BipConnection, HttpRequest, HttpResponse, HttpTransport } from "../../../src/core/bip/client";
import type { BipError } from "../../../src/core/bip/errors";
import { decodeBase64Utf8, encodeUtf8Base64 } from "../../../src/core/util/base64";

const PASSWORD = "S3cret-Test-Value";
const connection: BipConnection = {
  tenantUrl: "https://tenant.example.com",
  reportPath: "/Custom/Test/Report.xdo",
  username: "test.user",
  getPassword: () => Promise.resolve(PASSWORD),
};

const envelope = (xml: string): string =>
  `<?xml version="1.0"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body><ns2:runReportResponse xmlns:ns2="x"><ns2:runReportReturn><ns2:reportBytes>${encodeUtf8Base64(xml)}</ns2:reportBytes><ns2:reportContentType>text/xml</ns2:reportContentType></ns2:runReportReturn></ns2:runReportResponse></soapenv:Body></soapenv:Envelope>`;

const fault = (text: string): string =>
  `<?xml version="1.0"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body><soapenv:Fault><faultstring>${text}</faultstring></soapenv:Fault></soapenv:Body></soapenv:Envelope>`;

class FakeTransport implements HttpTransport {
  readonly requests: HttpRequest[] = [];
  constructor(private readonly respond: (r: HttpRequest) => Promise<HttpResponse>) {}
  post(request: HttpRequest): Promise<HttpResponse> {
    this.requests.push(request);
    return this.respond(request);
  }
}

const reply = (status: number, body: string): FakeTransport => new FakeTransport(() => Promise.resolve({ status, body }));

/** Pending until the request is aborted, like a real slow server. */
const hang = (): FakeTransport =>
  new FakeTransport(
    (r) =>
      new Promise<HttpResponse>((_resolve, reject) => {
        r.signal.addEventListener("abort", () => {
          reject(new Error(`aborted ${r.url} ${JSON.stringify(r.headers)}`));
        });
      }),
  );

const rows2 = "<ROWSET><QUERY1>q</QUERY1><ROW><A>1</A><B>x</B></ROW><ROW><A>2</A><B>y</B></ROW></ROWSET>";
const opts = { sql: "select a, b from t", maxRows: 100, timeoutMs: 5000 };

function errorOf(r: { ok: boolean; error?: BipError }): BipError {
  if (r.ok || r.error === undefined) throw new Error("expected an error");
  return r.error;
}

describe("runQuery: success", () => {
  it("returns parsed rows", async () => {
    const t = reply(200, envelope(rows2));
    const r = await createBipClient(t, connection).runQuery(opts);
    expect(r).toEqual({ ok: true, value: { columns: ["A", "B"], rows: [["1", "x"], ["2", "y"]], truncated: false } });
  });

  it("sends https to the tenant with Basic auth, SOAPAction and the SQL only as base64", async () => {
    const t = reply(200, envelope(rows2));
    await createBipClient(t, connection).runQuery(opts);
    const req = t.requests[0];
    expect(req?.url).toBe("https://tenant.example.com/xmlpserver/services/PublicReportService_v11");
    expect(req?.headers["Authorization"]).toBe(`Basic ${btoa(`test.user:${PASSWORD}`)}`);
    expect(req?.headers["SOAPAction"]).toBe('""');
    expect(req?.headers["Content-Type"]).toBe("text/xml; charset=utf-8");
    expect(req?.body).not.toContain("select a, b from t");
  });

  it("asks for cap+1 rows by appending FETCH FIRST on a new line", async () => {
    const t = reply(200, envelope(rows2));
    await createBipClient(t, connection).runQuery({ ...opts, sql: "select a, b from t -- note", maxRows: 100 });
    const m = /<pub:item>([A-Za-z0-9+/=]+)<\/pub:item><\/pub:values>/.exec(t.requests[0]?.body ?? "");
    expect(decodeBase64Utf8(m?.[1] ?? "")).toBe("select a, b from t -- note\nFETCH FIRST 101 ROWS ONLY");
  });

  it("reports truncation when the proxy returns the extra row", async () => {
    const xml = "<ROWSET><ROW><A>1</A></ROW><ROW><A>2</A></ROW><ROW><A>3</A></ROW></ROWSET>";
    const r = await createBipClient(reply(200, envelope(xml)), connection).runQuery({ ...opts, maxRows: 2 });
    expect(r.ok && r.value.truncated).toBe(true);
    expect(r.ok && r.value.rows).toHaveLength(2);
  });

  it("enforces the row limit even if the proxy ignores the appended clause", async () => {
    const many = Array.from({ length: 500 }, (_, i) => `<ROW><A>${String(i)}</A></ROW>`).join("");
    const r = await createBipClient(reply(200, envelope(`<ROWSET>${many}</ROWSET>`)), connection).runQuery({ ...opts, maxRows: 10 });
    expect(r.ok && r.value.rows).toHaveLength(10);
    expect(r.ok && r.value.truncated).toBe(true);
  });

  it("handles an empty result", async () => {
    const r = await createBipClient(reply(200, envelope("<ROWSET><QUERY1>q</QUERY1></ROWSET>")), connection).runQuery(opts);
    expect(r).toEqual({ ok: true, value: { columns: [], rows: [], truncated: false } });
  });
});

describe("runQuery: nothing is sent when the input is wrong", () => {
  it("rejects a non-SELECT statement before any network call", async () => {
    const t = reply(200, envelope(rows2));
    const r = await createBipClient(t, connection).runQuery({ ...opts, sql: "delete from t" });
    expect(errorOf(r).kind).toBe("validation");
    expect(t.requests).toHaveLength(0);
  });

  it("rejects a semicolon with the clear message", async () => {
    const t = reply(200, envelope(rows2));
    const e = errorOf(await createBipClient(t, connection).runQuery({ ...opts, sql: "select 1 from dual;" }));
    expect(e.kind === "validation" && e.code).toBe("semicolon");
    expect(e.message).toMatch(/Remove the semicolon/);
    expect(t.requests).toHaveLength(0);
  });

  it("rejects http and malformed tenant URLs", async () => {
    for (const tenantUrl of ["http://tenant.example.com", "tenant.example.com", ""]) {
      const t = reply(200, envelope(rows2));
      const e = errorOf(await createBipClient(t, { ...connection, tenantUrl }).runQuery(opts));
      expect(e.kind).toBe("config");
      expect(t.requests).toHaveLength(0);
    }
  });

  it("rejects bad limits", async () => {
    const t = reply(200, envelope(rows2));
    const c = createBipClient(t, connection);
    for (const bad of [{ maxRows: 0 }, { maxRows: 1.5 }, { timeoutMs: 0 }, { timeoutMs: 3_600_001 }, { timeoutMs: Number.NaN }]) {
      expect(errorOf(await c.runQuery({ ...opts, ...bad })).kind).toBe("config");
    }
    expect(t.requests).toHaveLength(0);
  });

  it("returns an auth error when the credential store cannot be read", async () => {
    const t = reply(200, envelope(rows2));
    const e = errorOf(await createBipClient(t, { ...connection, getPassword: () => Promise.reject(new Error("vault locked")) }).runQuery(opts));
    expect(e.kind).toBe("auth");
    expect(t.requests).toHaveLength(0);
  });

  it("does not call the network when already cancelled", async () => {
    const t = reply(200, envelope(rows2));
    const c = new AbortController();
    c.abort();
    expect(errorOf(await createBipClient(t, connection).runQuery({ ...opts, signal: c.signal })).kind).toBe("cancelled");
    expect(t.requests).toHaveLength(0);
  });
});

describe("runQuery: server failures become typed errors", () => {
  it("maps a login fault to auth", async () => {
    const t = reply(500, fault("java.lang.SecurityException: Failed to log into BI Publisher: invalid username or password"));
    expect(errorOf(await createBipClient(t, connection).runQuery(opts)).kind).toBe("auth");
  });

  it("maps HTTP 401 to auth", async () => {
    expect(errorOf(await createBipClient(reply(401, "Unauthorized"), connection).runQuery(opts)).kind).toBe("auth");
  });

  it("maps a permission fault to permission", async () => {
    const t = reply(500, fault("user test.user does not have permission to run the report"));
    expect(errorOf(await createBipClient(t, connection).runQuery(opts)).kind).toBe("permission");
  });

  it("maps an Oracle error to database with its code", async () => {
    const e = errorOf(await createBipClient(reply(500, fault("ORA-00942: table or view does not exist\nORA-06512: at line 7")), connection).runQuery(opts));
    expect(e.kind === "database" && e.code).toBe("ORA-00942");
  });

  it("maps a proxy refusal of a write to database ORA-06539", async () => {
    const e = errorOf(await createBipClient(reply(500, fault("ORA-06539: target of OPEN must be a query")), connection).runQuery(opts));
    expect(e.kind === "database" && e.code).toBe("ORA-06539");
  });

  it("maps a gateway error with an HTML body to http", async () => {
    const e = errorOf(await createBipClient(reply(502, "<html>Bad Gateway</html"), connection).runQuery(opts));
    expect(e).toEqual({ kind: "http", status: 502, message: "BI Publisher returned HTTP 502." });
  });

  it("maps invalid base64 report bytes to invalid_response", async () => {
    const body = envelope("x").replace(/<ns2:reportBytes>.*<\/ns2:reportBytes>/, "<ns2:reportBytes>***</ns2:reportBytes>");
    expect(errorOf(await createBipClient(reply(200, body), connection).runQuery(opts)).kind).toBe("invalid_response");
  });

  it("maps an XXE payload inside the report to invalid_response", async () => {
    const xml = '<!DOCTYPE r [<!ENTITY x SYSTEM "file:///c:/windows/win.ini">]><ROWSET><ROW><A>&x;</A></ROW></ROWSET>';
    expect(errorOf(await createBipClient(reply(200, envelope(xml)), connection).runQuery(opts)).kind).toBe("invalid_response");
  });

  it("rejects a response above the size cap", async () => {
    const t = reply(200, "x".repeat(64 * 1024 * 1024 + 1));
    expect(errorOf(await createBipClient(t, connection).runQuery(opts))).toMatchObject({ kind: "too_large", message: expect.stringContaining("Select fewer columns") as string });
  });

  it("does not call it a connection problem when the transport refuses the size", async () => {
    const t: HttpTransport = { post: () => Promise.reject(new ResponseTooLargeError()) };
    expect(errorOf(await createBipClient(t, connection).runQuery(opts)).kind).toBe("too_large");
  });
});

describe("runQuery: timeout, cancel and network failure", () => {
  it("times out and aborts the request", async () => {
    const t = hang();
    const e = errorOf(await createBipClient(t, connection).runQuery({ ...opts, timeoutMs: 30 }));
    expect(e.kind).toBe("timeout");
    expect(t.requests[0]?.signal.aborted).toBe(true);
  });

  it("cancels on request and aborts the request", async () => {
    const t = hang();
    const c = new AbortController();
    const pending = createBipClient(t, connection).runQuery({ ...opts, timeoutMs: 5000, signal: c.signal });
    setTimeout(() => {
      c.abort();
    }, 20);
    const e = errorOf(await pending);
    expect(e.kind).toBe("cancelled");
    expect(t.requests[0]?.signal.aborted).toBe(true);
  });

  it("maps a transport failure to network", async () => {
    const t = new FakeTransport(() => Promise.reject(new Error("ECONNREFUSED tenant.example.com")));
    expect(errorOf(await createBipClient(t, connection).runQuery(opts)).kind).toBe("network");
  });
});

describe("runQuery: secrets never appear in results or errors", () => {
  const failing: [string, FakeTransport][] = [
    ["a login fault", reply(500, fault("invalid username or password"))],
    ["a network failure", new FakeTransport(() => Promise.reject(new Error(`failed with ${PASSWORD} in header`)))],
    ["a timeout", hang()],
    ["an Oracle error", reply(500, fault("ORA-00942: nope"))],
    ["a malformed response", reply(200, "garbage")],
  ];

  it.each(failing)("%s", async (_name, transport) => {
    const r = await createBipClient(transport, connection).runQuery({ ...opts, timeoutMs: 40 });
    const text = JSON.stringify(r);
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain(btoa(`test.user:${PASSWORD}`));
    expect(text).not.toContain("Authorization");
    expect(text).not.toContain("tenant.example.com");
  });
});

describe("runQuery: browser sign-in (session cookies)", () => {
  const session: BipConnection = {
    tenantUrl: "https://tenant.example.com",
    reportPath: "/Custom/Test/Report.xdo",
    username: "",
    auth: "session",
    getPassword: () => Promise.reject(new Error("the password must not be read")),
  };

  it("posts to the report's own address with no user name or password, and never reads a password", async () => {
    const t = reply(200, rows2);
    const r = await createBipClient(t, session).runQuery(opts);
    expect(r).toEqual({ ok: true, value: { columns: ["A", "B"], rows: [["1", "x"], ["2", "y"]], truncated: false } });
    const sent = t.requests[0];
    expect(sent?.url).toBe("https://tenant.example.com/xmlpserver/Custom/Test/Report.xdo");
    expect(sent?.headers).toEqual({ "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" });
    const form = new URLSearchParams(sent?.body);
    expect([...form.keys()]).toEqual(["_xpt", "_xmode", "_xf", "query1"]);
    expect(decodeBase64Utf8(form.get("query1") ?? "")).toBe("select a, b from t\nFETCH FIRST 101 ROWS ONLY");
  });

  it("refuses writes and wrong paths before any network call", async () => {
    const t = reply(200, rows2);
    expect(errorOf(await createBipClient(t, session).runQuery({ ...opts, sql: "delete from t" })).kind).toBe("validation");
    expect(errorOf(await createBipClient(t, { ...session, reportPath: "/Custom/../x.xdo" }).runQuery(opts)).kind).toBe("config");
    expect(errorOf(await createBipClient(t, { ...session, reportPath: "/My Folders/Team/Report.xdo" }).runQuery(opts)).message).toContain("/~");
    expect(t.requests).toHaveLength(0);
  });

  it("keeps the timeout and the Stop button", async () => {
    expect(errorOf(await createBipClient(hang(), session).runQuery({ ...opts, timeoutMs: 30 })).kind).toBe("timeout");
    const c = new AbortController();
    const pending = createBipClient(hang(), session).runQuery({ ...opts, signal: c.signal });
    c.abort();
    expect(errorOf(await pending).kind).toBe("cancelled");
  });

  it("tells a report without access from an expired sign-in", async () => {
    const t = new FakeTransport(() => Promise.resolve({ status: 302, body: "", redirectPath: "/xmlpserver/deny.jsp" }));
    expect(errorOf(await createBipClient(t, session).runQuery(opts)).kind).toBe("permission");
  });

  it.each([
    ["a redirect to the login page", 302, ""],
    ["a permanent redirect", 301, ""],
    ["an unauthorised answer", 401, ""],
    ["a login page with a success status", 200, "<!DOCTYPE html><html><head><title>Sign in</title></head></html>"],
    ["a login page without a doctype", 200, "  <html><body><input type=password></body></html>"],
  ])("reports %s as an expired sign-in", async (_name, status, body) => {
    const r = await createBipClient(reply(status, body), session).runQuery(opts);
    const e = errorOf(r);
    expect(e.kind).toBe("auth");
    expect(e.message).toContain("Sign in again");
  });

  it("still reports other failures as before", async () => {
    expect(errorOf(await createBipClient(reply(500, "<html><body>ORA-00942: table or view does not exist</body></html>"), session).runQuery(opts)).kind).toBe("database");
    expect(errorOf(await createBipClient(reply(500, "boom"), session).runQuery(opts)).kind).not.toBe("auth");
  });

  it("does not treat a normal answer as expired for password sign-in", async () => {
    const r = await createBipClient(reply(302, ""), connection).runQuery(opts);
    expect(errorOf(r).message).not.toContain("Sign in again");
  });
});
