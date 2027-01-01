/** A fake BI Publisher server with made-up people. The query text chooses the answer. */

import { createServer } from "node:https";
import { strFromU8, unzipSync } from "fflate";
import type { AddressInfo } from "node:net";
import { createTestCertificate } from "./certificate";

const envelope = (body: string): string =>
  `<?xml version="1.0"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body>${body}</soapenv:Body></soapenv:Envelope>`;

/** The extra columns make a row about as large as one of a real query with ten columns. */
const WIDE = Array.from({ length: 8 }, (_, i) => `<COLUMN_${String(i)}>Made-up value ${String(i)}</COLUMN_${String(i)}>`).join("");

function rowset(count: number, wide: boolean): string {
  const rows = Array.from({ length: count }, (_, i) => `<ROW><PERSON_NUMBER>${String(10000 + i)}</PERSON_NUMBER><FULL_NAME>Synthetic Person ${String(i)}</FULL_NAME>${wide ? WIDE : ""}</ROW>`).join("");
  return `<ROWSET><QUERY1>q</QUERY1>${rows}</ROWSET>`;
}

function report(count: number, wide: boolean): string {
  const data = Buffer.from(rowset(count, wide)).toString("base64");
  return envelope(`<r:runReportResponse xmlns:r="x"><r:runReportReturn><r:reportBytes>${data}</r:reportBytes></r:runReportReturn></r:runReportResponse>`);
}

export interface ReportServer {
  readonly url: string;
  readonly keyHash: string;
  /** The SQL of every request so far. */
  readonly queries: readonly string[];
  /** The catalog paths of the objects that were uploaded, in order. */
  readonly uploads: readonly string[];
  /** Browser sign-in: the cookies given so far stop working. */
  endSessions(): void;
  /** How many requests arrived with SQL Sight's own mark, which must never leave the computer. */
  marks(): number;
  /** How many times the login page was opened. */
  logins(): number;
  close(): void;
}

/** `rows_<n>` in the query gives n rows (of ten columns with `wide`), `no_answer` never answers, `bad_table` gives an Oracle error. Anything else gives one row. */
export async function startReportServer(): Promise<ReportServer> {
  const certificate = createTestCertificate();
  const queries: string[] = [];
  const uploads: string[] = [];
  /** Keep an uploaded object, when it is a zip with the right file in it. */
  const folders = new Set<string>();
  const keep = (path: string, zip: Uint8Array): void => {
    const files = unzipSync(zip);
    const xml = files[path.endsWith(".xdm") ? "_datamodel.xdm" : "_report.xdo"];
    if (xml === undefined) return;
    // A report is good only when its data model is there.
    const model = /<dataModel url="([^"]+)"/.exec(strFromU8(xml))?.[1];
    if (path.endsWith(".xdm") || (model !== undefined && uploads.includes(model))) uploads.push(path);
  };
  const missing = (path: string): boolean => path.includes("_v2.xdo") && !uploads.includes(path);
  let session = 1;
  let logins = 0;
  let marks = 0;
  const server = createServer({ key: certificate.key, cert: certificate.cert }, (request, response) => {
    if (request.headers["x-sqlsight-request"] !== undefined) marks += 1;
    const parts: Buffer[] = [];
    request.on("data", (part: Buffer) => { parts.push(part); });
    request.on("end", () => {
      const raw = Buffer.concat(parts);
      const body = raw.toString("utf8");
      const path = request.url ?? "";
      if (path === "/xmlpserver/services/v2/CatalogService") {
        const value = (name: string): string => new RegExp(`<v2:${name}>([^<]*)<`).exec(body)?.[1] ?? "";
        const operation = /<v2:(createFolder|deleteObject|uploadObject)>/.exec(body)?.[1] ?? "";
        const target = value("reportObjectAbsolutePathURL");
        let problem = "";
        if (operation === "createFolder") {
          if (folders.has(value("folderAbsolutePath"))) problem = "The folder already exists";
          folders.add(value("folderAbsolutePath"));
        } else if (operation === "deleteObject") {
          const at = uploads.indexOf(value("objectAbsolutePath"));
          if (at < 0) problem = "Object not found";
          else uploads.splice(at, 1);
        } else if (!folders.has(target.slice(0, target.lastIndexOf("/")))) problem = "No such folder";
        else if (uploads.includes(target)) problem = "The object already exists";
        else keep(target, Buffer.from(value("objectZippedData"), "base64"));
        response.writeHead(problem === "" ? 200 : 500, { "content-type": "text/xml" });
        response.end(envelope(problem === "" ? `<${operation}Response><${operation}Return>true</${operation}Return></${operation}Response>` : `<soapenv:Fault><faultstring>${problem}</faultstring></soapenv:Fault>`));
        return;
      }
      if (path === "/xmlpserver/servlet/catalog") {
        response.writeHead(200, { "content-type": "text/html" });
        response.end('<html><input type="hidden" id="_sTkn" value="fakeToken1"><li value="/~test.person"></li></html>');
        return;
      }
      if (path.startsWith("/xmlpserver/servlet/res?")) {
        const binary = raw.toString("latin1");
        const folder = /name="f"\r\n\r\n([^\r]*)/.exec(binary)?.[1] ?? "";
        const name = /filename="([^"]+)z"\r\n[^\r]*\r\n\r\n/.exec(binary);
        if (path.includes("_sTkn=fakeToken1") && name !== null) keep(`${folder}/${name[1] ?? ""}`, raw.subarray(name.index + name[0].length, binary.lastIndexOf("\r\n--")));
        response.writeHead(200);
        response.end();
        return;
      }
      const soapPath = /<pub:reportAbsolutePath>([^<]*)</.exec(body)?.[1] ?? "";
      if (missing(soapPath)) {
        response.writeHead(500, { "content-type": "text/xml" });
        response.end(envelope("<soapenv:Fault><faultstring>Report definition not found</faultstring></soapenv:Fault>"));
        return;
      }
      if (!path.startsWith("/xmlpserver/services/")) {
        // Browser sign-in: the home page is the login page, and a report runs at its own address.
        const cookie = `fake-session=${String(session)}`;
        if (request.method === "GET" && path.startsWith("/xmlpserver/viewer/oom.jsp")) {
          response.writeHead(200, { "content-type": "text/html" });
          response.end(`<!DOCTYPE html><html><head><title>Error</title></head><body>${path.includes("silent") ? "The report cannot be rendered." : "ORA-00942: table or view does not exist"}</body></html>`);
          return;
        }
        // A frame of the login page that is sent to an address that is not allowed.
        if (path === "/fake-frame") {
          response.writeHead(302, { location: "http://frame.example.invalid/" });
          response.end();
          return;
        }
        if (request.method === "GET") {
          logins += 1;
          response.writeHead(200, { "content-type": "text/html", "set-cookie": `${cookie}; Path=/; Secure; HttpOnly` });
          response.end('<!DOCTYPE html><title>Login</title><iframe src="/fake-frame"></iframe>');
          return;
        }
        const allowed = (request.headers.cookie ?? "").split("; ").includes(cookie);
        if (!allowed || path.includes("/Denied/") || missing(decodeURIComponent(path).replace("/xmlpserver", ""))) {
          response.writeHead(302, { location: allowed ? "/xmlpserver/deny.jsp?report=x" : "/fake-login?code=x" });
          response.end();
          return;
        }
        const form = new URLSearchParams(body);
        const parts = [...form].filter(([name]) => /^part\d$/.test(name)).map(([, value]) => Buffer.from(value, "base64").toString("utf8")).join("");
        const query = form.has("length1") && String(parts.length) === form.get("length1") ? parts : Buffer.from(form.get("query1") ?? "", "base64").toString("utf8");
        queries.push(query);
        // As the real one does: a failed report leads to a page about it.
        if (query.includes("bad_table")) {
          response.writeHead(302, { location: `/xmlpserver/viewer/oom.jsp?${query.includes("silent") ? "silent" : "x"}=1` });
          response.end();
          return;
        }
        response.writeHead(200, { "content-type": "text/xml" });
        response.end(rowset(Number(/rows_(\d+)/.exec(query)?.[1] ?? "1"), false));
        return;
      }
      const items = [...body.matchAll(/<pub:item>([A-Za-z0-9+/=]+)<\/pub:item>/g)].map((m) => Buffer.from(m[1] ?? "", "base64").toString("utf8"));
      const sql = items.find((item) => /\bselect\b/i.test(item)) ?? "";
      queries.push(sql);
      if (sql.includes("no_answer")) return;
      const failed = sql.includes("bad_table");
      response.writeHead(failed ? 500 : 200, { "content-type": "text/xml" });
      response.end(failed ? envelope("<soapenv:Fault><faultstring>ORA-00942: table or view does not exist</faultstring></soapenv:Fault>") : report(Number(/rows_(\d+)/.exec(sql)?.[1] ?? "1"), sql.includes("wide")));
    });
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  return {
    url: `https://localhost:${String((server.address() as AddressInfo).port)}`,
    keyHash: certificate.keyHash,
    queries,
    uploads,
    endSessions: () => { session += 1; },
    marks: () => marks,
    logins: () => logins,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
