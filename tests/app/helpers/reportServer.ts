/** A fake BI Publisher server with made-up people. The query text chooses the answer. */

import { createServer } from "node:https";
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
  /** Browser sign-in: the cookies given so far stop working. */
  endSessions(): void;
  /** How many times the login page was opened. */
  logins(): number;
  close(): void;
}

/** `rows_<n>` in the query gives n rows (of ten columns with `wide`), `no_answer` never answers, `bad_table` gives an Oracle error. Anything else gives one row. */
export async function startReportServer(): Promise<ReportServer> {
  const certificate = createTestCertificate();
  const queries: string[] = [];
  let session = 1;
  let logins = 0;
  const server = createServer({ key: certificate.key, cert: certificate.cert }, (request, response) => {
    let body = "";
    request.on("data", (part: Buffer) => { body += part.toString("utf8"); });
    request.on("end", () => {
      const path = request.url ?? "";
      if (!path.startsWith("/xmlpserver/services/")) {
        // Browser sign-in: the home page is the login page, and a report runs at its own address.
        const cookie = `fake-session=${String(session)}`;
        if (request.method === "GET" && path.startsWith("/xmlpserver/viewer/oom.jsp")) {
          response.writeHead(200, { "content-type": "text/html" });
          response.end(`<!DOCTYPE html><html><head><title>Error</title></head><body>${path.includes("silent") ? "The report cannot be rendered." : "ORA-00942: table or view does not exist"}</body></html>`);
          return;
        }
        if (request.method === "GET") {
          logins += 1;
          response.writeHead(200, { "content-type": "text/html", "set-cookie": `${cookie}; Path=/; Secure; HttpOnly` });
          response.end("<!DOCTYPE html><title>Login</title>");
          return;
        }
        const allowed = (request.headers.cookie ?? "").split("; ").includes(cookie);
        if (!allowed || path.includes("/Denied/")) {
          response.writeHead(302, { location: allowed ? "/xmlpserver/deny.jsp?report=x" : "/fake-login?code=x" });
          response.end();
          return;
        }
        const query = Buffer.from(new URLSearchParams(body).get("query1") ?? "", "base64").toString("utf8");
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
    endSessions: () => { session += 1; },
    logins: () => logins,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
