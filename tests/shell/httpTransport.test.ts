import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { bodyText } from "../../src/core/bip/client";
import type { HttpResponse } from "../../src/core/bip/client";
import { createHttpTransport } from "../../src/shell/httpTransport";

let server: Server | null = null;
afterEach(async () => {
  const s = server;
  server = null;
  if (s !== null) await new Promise<void>((resolve) => s.close(() => { resolve(); }));
});

async function serve(handler: (req: IncomingMessage, res: ServerResponse, body: string) => void): Promise<string> {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => { handler(req, res, Buffer.concat(chunks).toString("utf8")); });
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/x`;
}
const text = async (reply: Promise<HttpResponse>) => { const r = await reply; return { status: r.status, body: bodyText(r) }; };
const post = (url: string, extra: { signal?: AbortSignal; body?: string } = {}) =>
  createHttpTransport({ maxBytes: 1000, allowLoopbackHttp: true }).post({
    url,
    headers: { "Content-Type": "text/xml", Authorization: "Basic abc" },
    body: extra.body ?? "<a/>",
    signal: extra.signal ?? new AbortController().signal,
  });

describe("http transport", () => {
  it("posts the body and headers and returns status and text", async () => {
    let seen = { method: "", auth: "", type: "", body: "" };
    const url = await serve((req, res, body) => {
      seen = { method: req.method ?? "", auth: req.headers.authorization ?? "", type: req.headers["content-type"] ?? "", body };
      res.writeHead(200).end("héllo");
    });
    const r = await text(post(url));
    expect(r).toEqual({ status: 200, body: "héllo" });
    expect(seen).toEqual({ method: "POST", auth: "Basic abc", type: "text/xml", body: "<a/>" });
  });
  it("returns error statuses with their body", async () => {
    const url = await serve((_q, res) => res.writeHead(500).end("fault"));
    expect(await text(post(url))).toEqual({ status: 500, body: "fault" });
  });
  it("does not follow redirects", async () => {
    const url = await serve((_q, res) => res.writeHead(302, { Location: "http://127.0.0.1:1/other" }).end());
    expect((await post(url)).status).toBe(302);
  });
  it("rejects a response larger than the cap", async () => {
    const url = await serve((_q, res) => res.writeHead(200).end("x".repeat(5000)));
    await expect(post(url)).rejects.toThrow(/larger/);
  });
  it("rejects a streamed response that grows past the cap", async () => {
    const url = await serve((_q, res) => {
      res.writeHead(200);
      res.write("x".repeat(600));
      res.write("x".repeat(600));
      res.end();
    });
    await expect(post(url)).rejects.toThrow(/larger/);
  });
  it("stops when aborted", async () => {
    const url = await serve(() => undefined);
    const c = new AbortController();
    const pending = post(url, { signal: c.signal });
    setTimeout(() => { c.abort(); }, 50);
    await expect(pending).rejects.toThrow();
  });
  it.each([
    "http://example.com/x",
    "ftp://example.com/x",
    "file:///C:/x",
    "https://user:pw@example.com/x",
    "not a url",
    "http://localhost.evil.com/x",
    "http://localhost/x",
    "http://127.0.0.1:8080/x",
    "http://[::1]/x",
  ])("refuses %s before any request", async (url) => {
    let called = false;
    const t = createHttpTransport({ fetchImpl: () => { called = true; return Promise.resolve(new Response("")); } });
    await expect(t.post({ url, headers: {}, body: "", signal: new AbortController().signal })).rejects.toThrow(/not allowed/);
    expect(called).toBe(false);
  });
  it("allows http only to the local machine, also in tests", async () => {
    const t = createHttpTransport({ allowLoopbackHttp: true, fetchImpl: () => Promise.resolve(new Response("ok")) });
    const send = (url: string) => t.post({ url, headers: {}, body: "", signal: new AbortController().signal });
    expect((await send("http://[::1]/x")).status).toBe(200);
    for (const url of ["http://example.com/x", "http://localhost.evil.com/x", "http://u:p@localhost/x"]) await expect(send(url)).rejects.toThrow(/not allowed/);
  });
  it("sends no cookies or cache and asks for manual redirects", async () => {
    let init: RequestInit | undefined;
    const t = createHttpTransport({ fetchImpl: (_u, i) => { init = i; return Promise.resolve(new Response("ok")); } });
    await t.post({ url: "https://tenant.example.com/x", headers: {}, body: "b", signal: new AbortController().signal });
    expect(init).toMatchObject({ redirect: "manual", credentials: "omit", cache: "no-store", method: "POST" });
  });
  it("does not put the address or headers in its errors", async () => {
    const t = createHttpTransport({ fetchImpl: () => Promise.reject(new Error("boom")) });
    await expect(t.post({ url: "https://tenant.example.com/x", headers: { Authorization: "Basic SECRET" }, body: "", signal: new AbortController().signal })).rejects.toThrow("boom");
  });
});

describe("http transport: text decoding", () => {
  it("rebuilds multi-byte characters split across network chunks", async () => {
    const bytes = Buffer.from("日本語é😀", "utf8");
    const url = await serve((_q, res) => {
      res.writeHead(200);
      for (const b of bytes) res.write(Buffer.from([b]));
      res.end();
    });
    expect((await text(post(url))).body).toBe("日本語é😀");
  });
});

describe("http transport: browser sign-in cookies", () => {
  it("sends and keeps cookies only when asked to", async () => {
    let init: RequestInit | undefined;
    const t = createHttpTransport({ credentials: "include", fetchImpl: (_u, i) => { init = i; return Promise.resolve(new Response("ok")); } });
    await t.post({ url: "https://tenant.example.com/x", headers: {}, body: "b", signal: new AbortController().signal });
    expect(init).toMatchObject({ redirect: "manual", credentials: "include", cache: "no-store" });
  });
});

/** A request that is followed, whose redirect points to `target`. */
const tracked = (target: string | undefined, onDone: () => void = () => undefined) => ({ headers: { Mark: "m1" }, target: () => target, done: onDone });

describe("http transport: redirects", () => {
  it("marks each request, and stops following it however it ends", async () => {
    let done = 0;
    const sent: unknown[] = [];
    const answers = [() => Promise.resolve(new Response("ok")), () => Promise.reject(new Error("Redirect was cancelled")), () => Promise.reject(new Error("aborted"))];
    for (const answer of answers) {
      await createHttpTransport({ fetchImpl: (_url, init) => { sent.push(init.headers); return answer(); }, trackRequest: () => tracked(undefined, () => { done += 1; }) })
        .post({ url: "https://tenant.example.com/x", headers: { A: "b" }, body: "", signal: new AbortController().signal }).catch(() => undefined);
    }
    expect(sent).toEqual(Array(3).fill({ A: "b", Mark: "m1" }));
    expect(done).toBe(3);
  });
  it("reports a refused redirect as a redirect answer, not a network failure, without following it", async () => {
    const t = createHttpTransport({ fetchImpl: () => Promise.reject(new Error("Redirect was cancelled")) });
    expect(await t.post({ url: "https://tenant.example.com/x", headers: {}, body: "", signal: new AbortController().signal })).toEqual({ status: 302, body: "" });
  });
  it("gives the path of a redirect on the same server, without its query, and logs it", async () => {
    const events: string[] = [];
    const answer = (target: string | undefined) =>
      createHttpTransport({
        fetchImpl: () => Promise.reject(new Error("Redirect was cancelled")),
        trackRequest: () => tracked(target),
        diagnostics: (event, fields) => { events.push(`${event} ${JSON.stringify(fields)}`); },
      }).post({ url: "https://tenant.example.com/x", headers: {}, body: "", signal: new AbortController().signal });
    expect(await answer("https://tenant.example.com/xmlpserver/deny.jsp?token=SECRET")).toEqual({ status: 302, body: "", redirectPath: "/xmlpserver/deny.jsp" });
    expect(await answer("https://idp.example.com/xmlpserver/deny.jsp")).toEqual({ status: 302, body: "" });
    expect(await answer("https://")).toEqual({ status: 302, body: "" });
    expect(await answer(undefined)).toEqual({ status: 302, body: "" });
    expect(events.join()).toContain("https://tenant.example.com/xmlpserver/deny.jsp");
    expect(events.join()).not.toContain("SECRET");
  });
  it("reads only the allowed page after a redirect, with GET and without the request's body", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const answer = (target: string, second: () => Promise<Response> = () => Promise.resolve(new Response("ORA-00942: no table"))) =>
      createHttpTransport({
        credentials: "include",
        fetchImpl: (url, init) => { calls.push({ url, init }); return init.method === "POST" ? Promise.reject(new Error("Redirect was cancelled")) : second(); },
        trackRequest: () => tracked(target),
        readRedirectPage: (path) => path === "/failed.jsp",
      }).post({ url: "https://tenant.example.com/x", headers: { A: "b" }, body: "SECRET", signal: new AbortController().signal });
    expect(await answer("https://tenant.example.com/failed.jsp?id=1")).toEqual({ status: 302, body: "ORA-00942: no table", redirectPath: "/failed.jsp" });
    expect(calls[1]).toMatchObject({ url: "https://tenant.example.com/failed.jsp?id=1", init: { method: "GET", redirect: "manual", credentials: "include" } });
    expect(calls[1]?.init).not.toHaveProperty("body");
    expect(calls[1]?.init).not.toHaveProperty("headers");
    calls.length = 0;
    await answer("https://tenant.example.com/other.jsp");
    await answer("https://other.example.com/failed.jsp");
    expect(calls.map((c) => c.init.method)).toEqual(["POST", "POST"]);
    expect(await answer("https://tenant.example.com/failed.jsp", () => Promise.reject(new Error("gone")))).toEqual({ status: 302, body: "", redirectPath: "/failed.jsp" });
  });
  it("treats a redirect that comes back as an answer like one that was refused", async () => {
    const calls: string[] = [];
    const answer = (location: string | null, status = 302) =>
      createHttpTransport({
        fetchImpl: (url, init) => {
          calls.push(`${String(init.method)} ${url}`);
          return Promise.resolve(init.method === "POST" ? new Response("SECRET page", { status, headers: location === null ? {} : { Location: location } }) : new Response("ORA-00942: no table"));
        },
        readRedirectPage: (path) => path === "/failed.jsp",
      }).post({ url: "https://tenant.example.com/x", headers: {}, body: "", signal: new AbortController().signal });
    expect(await answer("/xmlpserver/deny.jsp?x=1", 303)).toEqual({ status: 303, body: "", redirectPath: "/xmlpserver/deny.jsp" });
    expect(await answer("https://idp.example.com/login")).toEqual({ status: 302, body: "" });
    expect(await answer(null)).toEqual({ status: 302, body: "" });
    expect(await answer("https://")).toEqual({ status: 302, body: "" });
    expect(calls).toEqual(Array(4).fill("POST https://tenant.example.com/x"));
    expect(await answer("/failed.jsp?id=1")).toEqual({ status: 302, body: "ORA-00942: no table", redirectPath: "/failed.jsp" });
    expect(calls.at(-1)).toBe("GET https://tenant.example.com/failed.jsp?id=1");
  });
  it("still passes on other failures", async () => {
    const t = createHttpTransport({ fetchImpl: () => Promise.reject(new Error("net::ERR_CONNECTION_REFUSED")) });
    await expect(t.post({ url: "https://tenant.example.com/x", headers: {}, body: "", signal: new AbortController().signal })).rejects.toThrow("ERR_CONNECTION_REFUSED");
  });
});

describe("http transport diagnostics", () => {
  const collect = () => {
    const events: { event: string; fields: Record<string, unknown> }[] = [];
    return { events, sink: (event: string, fields: Record<string, unknown> = {}) => { events.push({ event, fields }); } };
  };
  const send = (url: string, sink: ReturnType<typeof collect>["sink"]) =>
    createHttpTransport({ diagnostics: sink, label: "test", allowLoopbackHttp: true }).post({ url, headers: { Authorization: "Basic SECRETVALUE" }, body: "<a/>", signal: new AbortController().signal });

  it("logs the request and a login page reply, with the page title but not the body or headers", async () => {
    const url = await serve((_req, res) => { res.writeHead(200).end("<html><head><title>Sign In</title></head><body>token=SECRETBODY</body></html>"); });
    const { events, sink } = collect();
    await send(url, sink);
    expect(events.map((e) => e.event)).toEqual(["http.request", "http.response"]);
    expect(events[0]?.fields).toMatchObject({ transport: "test", authorization: true, cookies: false });
    expect(events[1]?.fields).toMatchObject({ status: 200, bodyKind: "html", pageTitle: "Sign In" });
    expect(JSON.stringify(events)).not.toMatch(/SECRET/);
  });
  it("logs only the ORA codes of a server error, never its text", async () => {
    const url = await serve((_req, res) => { res.writeHead(500).end("<Fault><faultstring>ORA-01722: unable to convert string value containing SECRETROWVALUE to a number</faultstring></Fault>"); });
    const { events, sink } = collect();
    await send(url, sink);
    expect(events[1]?.fields).toMatchObject({ status: 500, bodyKind: "xml", oracleCodes: "ORA-01722" });
    expect(JSON.stringify(events)).not.toMatch(/SECRET/);
  });
  it("logs a failure to connect with its code, and still throws", async () => {
    const { events, sink } = collect();
    await expect(send("http://127.0.0.1:1/x", sink)).rejects.toThrow();
    expect(events.map((e) => e.event)).toEqual(["http.request", "http.error"]);
    expect(events[1]?.fields).toMatchObject({ stage: "send", errorName: expect.any(String) as unknown });
  });
  it("logs a refused address without throwing away the refusal", async () => {
    const { events, sink } = collect();
    await expect(send("http://example.com/x?token=SECRET", sink)).rejects.toThrow("not allowed");
    expect(events[0]?.event).toBe("http.refused");
    expect(JSON.stringify(events)).not.toMatch(/SECRET/);
  });
});
