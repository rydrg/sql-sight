/** A fake BI Publisher server with made-up people. The query text chooses the answer. */

import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { createTestCertificate } from "./certificate";

const envelope = (body: string): string =>
  `<?xml version="1.0"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body>${body}</soapenv:Body></soapenv:Envelope>`;

/** The extra columns make a row about as large as one of a real query with ten columns. */
const WIDE = Array.from({ length: 8 }, (_, i) => `<COLUMN_${String(i)}>Made-up value ${String(i)}</COLUMN_${String(i)}>`).join("");

function report(count: number, wide: boolean): string {
  const rows = Array.from({ length: count }, (_, i) => `<ROW><PERSON_NUMBER>${String(10000 + i)}</PERSON_NUMBER><FULL_NAME>Synthetic Person ${String(i)}</FULL_NAME>${wide ? WIDE : ""}</ROW>`).join("");
  const data = Buffer.from(`<ROWSET><QUERY1>q</QUERY1>${rows}</ROWSET>`).toString("base64");
  return envelope(`<r:runReportResponse xmlns:r="x"><r:runReportReturn><r:reportBytes>${data}</r:reportBytes></r:runReportReturn></r:runReportResponse>`);
}

export interface ReportServer {
  readonly url: string;
  readonly keyHash: string;
  /** The SQL of every request so far. */
  readonly queries: readonly string[];
  close(): void;
}

/** `rows_<n>` in the query gives n rows (of ten columns with `wide`), `no_answer` never answers, `bad_table` gives an Oracle error. Anything else gives one row. */
export async function startReportServer(): Promise<ReportServer> {
  const certificate = createTestCertificate();
  const queries: string[] = [];
  const server = createServer({ key: certificate.key, cert: certificate.cert }, (request, response) => {
    let body = "";
    request.on("data", (part: Buffer) => { body += part.toString("utf8"); });
    request.on("end", () => {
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
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
