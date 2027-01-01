import { describe, expect, it } from "vitest";
import { isPersonalFolder, readCatalogPage, readCatalogReply, readUploadFormReply, uploadForm, uploadMessage } from "../../../src/core/bip/catalog";
import type { HttpRequest, HttpResponse, HttpTransport } from "../../../src/core/bip/client";
import { publishReport } from "../../../src/core/bip/publish";
import { readXml } from "../../../src/core/bip/xmlSafe";

const PAGE = '<html><input type="hidden" value="abc123" id="_sTkn"/><li value="/~first.last%40example.com"></li></html>';
const ROWS = "<ROWSET><ROW><SQLSIGHT_TEST>1</SQLSIGHT_TEST></ROW></ROWSET>";
const DENIED: HttpResponse = { status: 302, body: "", redirectPath: "/xmlpserver/deny.jsp" };
const answered = (operation: string): string => `<e:Envelope xmlns:e="x"><e:Body><${operation}Response><${operation}Return>ok</${operation}Return></${operation}Response></e:Body></e:Envelope>`;
const uploaded = answered("uploadObject");
const fault = (text: string): string => `<e:Envelope xmlns:e="x"><e:Body><e:Fault><faultstring>${text}</faultstring></e:Fault></e:Body></e:Envelope>`;
const soapRows = `<e:Envelope xmlns:e="x"><e:Body><runReportResponse><reportBytes>${btoa(ROWS)}</reportBytes></runReportResponse></e:Body></e:Envelope>`;

/** A server where the report exists after both uploads. */
function server(options: { readonly page?: HttpResponse; readonly folder?: HttpResponse; readonly remove?: HttpResponse; readonly upload?: (n: number) => HttpResponse; readonly brokenReport?: boolean } = {}) {
  const requests: HttpRequest[] = [];
  let uploads = 0;
  const transport: HttpTransport = {
    post: (r) => {
      requests.push(r);
      const ready = uploads >= 2;
      if (r.url.endsWith("/servlet/catalog")) return Promise.resolve(options.page ?? { status: 200, body: PAGE });
      if (r.body.includes("<v2:createFolder>")) return Promise.resolve(options.folder ?? { status: 200, body: answered("createFolder") });
      if (r.body.includes("<v2:deleteObject>")) return Promise.resolve(options.remove ?? { status: 200, body: answered("deleteObject") });
      if (r.url.includes("/servlet/res?") || r.url.endsWith("/CatalogService")) {
        uploads += 1;
        return Promise.resolve(options.upload?.(uploads) ?? { status: 200, body: r.url.includes("/servlet/") ? "<ok/>" : uploaded });
      }
      if (r.url.endsWith("/ExternalReportWSSService")) return Promise.resolve(ready ? { status: 200, body: soapRows } : { status: 500, body: fault("Report definition not found") });
      if (!ready) return Promise.resolve(DENIED);
      return Promise.resolve(options.brokenReport === true ? { status: 302, body: "", redirectPath: "/xmlpserver/viewer/oom.jsp" } : { status: 200, body: ROWS });
    },
  };
  return { transport, requests, uploads: () => uploads };
}
const base = { tenantUrl: "https://tenant.example.com", username: "first.last", getPassword: () => Promise.resolve("PW-SECRET") };
const sso = { ...base, username: "", auth: "session" as const, getPassword: () => Promise.reject(new Error("must not be read")) };
const basic = { ...base, auth: "basic" as const };
const mine = "my_folders" as const;
const custom = "custom" as const;
const go = (s: ReturnType<typeof server>, connection: typeof sso | typeof basic, place: typeof mine | typeof custom, signal = new AbortController().signal, wait: (ms: number) => Promise<void> = () => Promise.resolve()) => publishReport(s.transport, connection, place, signal, wait);

describe("creating the report with browser sign-in", () => {
  it("finds My Folders, uploads the data model and then the report, and runs it", async () => {
    const s = server();
    expect(await go(s, sso, mine)).toEqual({ ok: true, value: { reportPath: "/~first.last@example.com/SQL Sight/SQLSight_Report_v2.xdo" } });
    const sent = s.requests.filter((r) => r.url.includes("/servlet/res?"));
    expect(sent.map((r) => r.url)).toEqual(Array(2).fill("https://tenant.example.com/xmlpserver/servlet/res?cmd=upCatalogObject&_sTkn=abc123"));
    const forms = sent.map((r) => new TextDecoder("latin1").decode(r.bytes));
    expect(forms[0]).toContain('name="f"\r\n\r\n/~first.last%40example.com/SQL Sight\r\n');
    expect(forms[0]).toContain('filename="SQLSight_DM_v2.xdmz"');
    expect(forms[1]).toContain('filename="SQLSight_Report_v2.xdoz"');
    for (const form of forms) expect(form).toContain('name="overwrite"\r\n\r\ny\r\n');
    expect(s.requests[0]).toMatchObject({ method: "GET" });
  });
  it.each(["/~user%2F..%2F..%2FCustom", "/~user%5C..%5CCustom", "/~..", "/~user%252F..", "/~user%0A"])("writes nothing when the catalog names the personal folder %s", async (home) => {
    const page = { status: 200, body: PAGE.replace("/~first.last%40example.com", home) };
    const s = server({ page });
    expect(await go(s, sso, mine)).toMatchObject({ ok: false, error: { kind: "config" } });
    expect(s.requests).toHaveLength(1);
    // Custom does not use that folder.
    expect((await go(server({ page }), sso, custom)).ok).toBe(true);
  });
  it("asks to sign in again when a login page comes instead of the upload's answer", async () => {
    const s = server({ upload: () => ({ status: 200, body: '<html><input type="password"></html>' }) });
    expect(await go(s, sso, custom)).toMatchObject({ ok: false, error: { kind: "auth" } });
    expect(s.uploads()).toBe(1);
  });
  it("writes to the SQL Sight folder under Custom", async () => {
    const s = server();
    expect(await go(s, sso, custom)).toEqual({ ok: true, value: { reportPath: "/Custom/SQL Sight/SQLSight_Report_v2.xdo" } });
    expect(new TextDecoder("latin1").decode(s.requests.find((r) => r.bytes !== undefined)?.bytes)).toContain('name="f"\r\n\r\n/Custom/SQL Sight\r\n');
  });
  it.each([[{ status: 302, body: "" }], [{ status: 401, body: "" }]])("asks to sign in again when the catalog answers %j", async (page) => {
    const s = server({ page });
    expect(await go(s, sso, mine)).toMatchObject({ ok: false, error: { kind: "auth" } });
    expect(s.requests).toHaveLength(1);
  });
  it("stops before it writes when the catalog page is not the expected one", async () => {
    const s = server({ page: { status: 200, body: "<html>Something else</html>" } });
    expect(await go(s, sso, mine)).toMatchObject({ ok: false, error: { kind: "fault" } });
    expect(s.requests).toHaveLength(1);
  });
  it("stops after a refused data model, and says what is left after a refused report", async () => {
    const refusedFirst = server({ upload: () => ({ status: 200, body: "<error>No access</error>" }) });
    expect(await go(refusedFirst, sso, custom)).toMatchObject({ ok: false });
    expect(refusedFirst.uploads()).toBe(1);
    const refusedSecond = server({ upload: (n) => (n === 1 ? { status: 200, body: "" } : { status: 500, body: "" }) });
    const r = await go(refusedSecond, sso, custom);
    expect(!r.ok && r.error.message).toContain("SQLSight_DM_v2 was already added");
  });
  it("says so when the uploaded report does not run", async () => {
    const r = await go(server({ brokenReport: true }), sso, custom);
    expect(!r.ok && r.error.message).toContain("does not run");
  });
  it("sends nothing after Cancel", async () => {
    const c = new AbortController();
    c.abort();
    const transport: HttpTransport = { post: (r) => (r.signal.aborted ? Promise.reject(new Error("aborted")) : Promise.resolve({ status: 200, body: PAGE })) };
    expect(await publishReport(transport, sso, mine, c.signal)).toMatchObject({ ok: false, error: { kind: "cancelled" } });
  });
});

describe("creating the report with Basic Auth", () => {
  const exists: HttpResponse = { status: 500, body: fault("Object already exists PW-SECRET") };
  const steps = (s: ReturnType<typeof server>): string[] => s.requests.filter((r) => r.url.endsWith("/CatalogService")).map((r) => {
    const path = /AbsolutePath(?:URL)?>([^<]*)</.exec(r.body)?.[1] ?? "";
    return `${/<v2:(createFolder|deleteObject|uploadObject)>/.exec(r.body)?.[1] ?? ""} ${path}`;
  });
  const DM = "/~first.last/SQL Sight/SQLSight_DM_v2.xdm";
  const REPORT = "/~first.last/SQL Sight/SQLSight_Report_v2.xdo";

  it("creates the folder, then both objects, and never puts the password in a result", async () => {
    const s = server();
    const r = await go(s, basic, mine);
    expect(r).toEqual({ ok: true, value: { reportPath: REPORT } });
    expect(steps(s)).toEqual(["createFolder /~first.last/SQL Sight", `uploadObject ${DM}`, `uploadObject ${REPORT}`]);
    expect(s.requests[1]?.body).toContain("<v2:objectType>xdmz</v2:objectType>");
  });
  it.each(["a/../../Custom", "..", "a\\b", "a%2Fb", " "])("sends nothing for My Folders when the user name is %j", async (username) => {
    const s = server();
    expect(await go(s, { ...basic, username }, mine)).toMatchObject({ ok: false, error: { kind: "config" } });
    expect(s.requests).toHaveLength(0);
  });
  it("writes nothing when the user name has a colon, also under Custom", async () => {
    const s = server();
    expect(await go(s, { ...basic, username: "first:last" }, custom)).toMatchObject({ ok: false, error: { kind: "config" } });
    expect(s.requests).toHaveLength(0);
  });
  it("goes on when the folder is there already, and stops when the sign-in is refused", async () => {
    expect((await go(server({ folder: exists }), basic, custom)).ok).toBe(true);
    const refused = server({ folder: { status: 401, body: "" } });
    expect(await go(refused, basic, custom)).toMatchObject({ ok: false, error: { kind: "auth" } });
    expect(refused.uploads()).toBe(0);
  });
  it("replaces only its own two objects", async () => {
    const s = server({ upload: (n) => (n % 2 === 1 ? exists : { status: 200, body: uploaded }) });
    expect((await go(s, basic, mine)).ok).toBe(true);
    expect(steps(s).filter((step) => step.startsWith("deleteObject"))).toEqual([`deleteObject ${DM}`, `deleteObject ${REPORT}`]);
  });
  it("names the path as the service's WSDL does, and says so when the object is still there", async () => {
    const s = server({ upload: () => exists });
    const r = await go(s, basic, mine);
    expect(s.requests.find((q) => q.body.includes("<v2:deleteObject>"))?.body).toContain(`<v2:deleteObject><v2:objectAbsolutePath>${DM}</v2:objectAbsolutePath><v2:userID>`);
    expect(!r.ok && r.error.message).toContain(`has not finished deleting the old SQLSight_DM_v2. Wait a minute, then try again. If it is still at ${DM}`);
    expect(steps(s).filter((step) => step.startsWith("deleteObject"))).toHaveLength(1);
  });
  it("waits when BI Publisher is slow to delete", async () => {
    // The data model: there, then still there twice, then gone. The report is new.
    const s = server({ upload: (n) => (n <= 3 ? exists : { status: 200, body: uploaded }) });
    const waits: number[] = [];
    const r = await go(s, basic, mine, undefined, (ms) => { waits.push(ms); return Promise.resolve(); });
    expect(r.ok).toBe(true);
    expect(waits).toEqual([1000, 2000]);
  });
  it("stops waiting when the person cancels", async () => {
    const c = new AbortController();
    const s = server({ upload: () => exists });
    const transport: HttpTransport = { post: (r) => (r.signal.aborted ? Promise.reject(new Error("aborted")) : s.transport.post(r)) };
    setTimeout(() => { c.abort(); }, 50);
    expect(await publishReport(transport, basic, mine, c.signal)).toMatchObject({ ok: false, error: { kind: "cancelled" } });
  });
  it("does not read the password again after Cancel, and says that the old object is gone", async () => {
    const c = new AbortController();
    const s = server({ upload: () => exists });
    let reads = 0;
    const counted = { ...basic, getPassword: () => { reads += 1; return Promise.resolve("PW-SECRET"); } };
    const r = await go(s, counted, mine, c.signal, () => { c.abort(); return Promise.resolve(); });
    expect(r).toMatchObject({ ok: false, error: { kind: "cancelled" } });
    expect(!r.ok && r.error.message).toContain("The old SQLSight_DM_v2 was deleted");
    // The folder, the upload, the delete and the upload after it.
    expect([reads, s.requests.length]).toEqual([4, 4]);
  });
  it("deletes nothing when an upload fails for another reason", async () => {
    const s = server({ upload: () => ({ status: 500, body: fault("No access") }) });
    expect((await go(s, basic, mine)).ok).toBe(false);
    expect(steps(s).some((step) => step.startsWith("deleteObject"))).toBe(false);
  });
  it("says what happened when it cannot replace, and keeps the password out of it", async () => {
    const kept = await go(server({ upload: () => exists, remove: { status: 500, body: fault("PW-SECRET") } }), basic, mine);
    expect(!kept.ok && kept.error.message).toContain("could not replace SQLSight_DM_v2");
    const lost = await go(server({ upload: (n) => (n === 1 ? exists : { status: 500, body: fault("PW-SECRET") }) }), basic, mine);
    expect(!lost.ok && lost.error.message).toContain("The old SQLSight_DM_v2 was deleted, but the new one was not added");
    expect(JSON.stringify([kept, lost])).not.toContain("PW-SECRET");
  });
});

describe("catalog requests and replies", () => {
  it("escapes every value of the message", () => {
    const xml = uploadMessage("/Custom/a&b.xdm", "xdm", new Uint8Array([1, 2]), "<u>", "p&<");
    expect(readXml(xml, { onOpen: () => undefined, onText: () => undefined, onClose: () => undefined }, () => false).ok).toBe(true);
    expect(xml).toContain("<v2:password>p&amp;&lt;</v2:password>");
  });
  it("cannot be tricked into another form field", () => {
    const form = new TextDecoder().decode(uploadForm("t", '/Custom/a"\r\n--b\r\nContent-Disposition: form-data; name="overwrite"', "x", new Uint8Array(), "b").bytes);
    expect(form.match(/\r\n--b\r\n|^--b\r\n/g)).toHaveLength(4);
  });
  it("reads the code and the folder however the page writes them", () => {
    expect(readCatalogPage(PAGE)).toEqual({ token: "abc123", home: "/~first.last%40example.com" });
    expect(readCatalogPage("<script>var u='x?_sTkn=Zz9'; userHomeDir = \"/~me\";</script>")).toEqual({ token: "Zz9", home: "/~me" });
    expect(readCatalogPage("<html></html>")).toBeNull();
  });
  it("takes only a clear success as success", () => {
    expect(readCatalogReply("uploadObject", 200, uploaded).ok).toBe(true);
    for (const [status, body] of [[200, ""], [200, "<html>"], [500, uploaded], [401, ""], [200, fault("no")]] as const) expect(readCatalogReply("uploadObject", status, body).ok).toBe(false);
    expect(readUploadFormReply({ status: 200, text: "" }).ok).toBe(true);
    expect(readUploadFormReply({ status: 200, text: "<html><title>Catalog</title></html>" }).ok).toBe(true);
    for (const reply of [{ status: 200, text: "<error>x</error>" }, { status: 403, text: "" }, { status: 302, text: "", redirectPath: "/xmlpserver/deny.jsp" }]) expect(readUploadFormReply(reply)).toMatchObject({ ok: false, error: { kind: "fault" } });
  });
  it.each([
    { status: 401, text: "" },
    { status: 302, text: "" },
    { status: 302, text: "", redirectPath: "/oam/server/sign-in" },
    { status: 200, text: '<html><input type="password"></html>' },
    { status: 200, text: "<!DOCTYPE html><html><title>Sign In</title></html>" },
  ])("does not take a login page as a successful upload: %j", (reply) => {
    expect(readUploadFormReply(reply)).toMatchObject({ ok: false, error: { kind: "auth" } });
  });
  it("knows a personal folder from any other path", () => {
    for (const good of ["/~first.last", "/~first.last@example.com", "/~o'neil", "/~a b"]) expect(isPersonalFolder(good)).toBe(true);
    for (const bad of ["/~", "/~.", "/~..", "/~a/../../Custom", "/~a/b", "/~a\\..\\b", "/~a%2Fb", "/~a\nb", "/~a\u0000b", "/Custom", "~a", ""]) expect(isPersonalFolder(bad)).toBe(false);
  });
});

it("runs the new report at an encoded address, because the folder name has a space", async () => {
  const s = server();
  await go(s, sso, custom);
  expect(s.requests.at(-1)?.url).toBe("https://tenant.example.com/xmlpserver/Custom/SQL%20Sight/SQLSight_Report_v2.xdo");
});
