/**
 * Reading servers for Node (the ReadingServers port): one request to a household's Calibre, Kavita, Komga,
 * Audiobookshelf or OPDS feed, built like the Paperless adapter.
 *
 * Where it may connect: the public internet, or (connected by whoever runs this Ferret: `allowLocal`) the server's own
 * network too. Every address a name resolves to is checked when connecting, so a name can't point inside. Redirects
 * aren't followed (the sign-in would go with them): the answer comes back as it is. Answers are capped in size and
 * time. Certificates trusted in Settings → Server apply (Node's default authorities).
 */
import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { type ReadingServerAnswer, ReadingServerError, type ReadingServers, type ReadingServerTarget } from "../../ports";
import { isPublicAddress } from "./download";
import { unreachable } from "./paperless";

const TIMEOUT_MS = 30_000;
const MAX_BYTES = 8 * 1024 * 1024;
const PRIVATE = "That address is on a private network — only whoever runs this Ferret can connect Ferret to one there";

export class NodeReadingServers implements ReadingServers {
  constructor(private readonly opts: { isPublic?: (ip: string) => boolean } = {}) {}

  request(
    target: ReadingServerTarget,
    req: { method: "GET" | "POST" | "PATCH"; path: string; headers?: Record<string, string>; body?: string; maxBytes?: number },
  ): Promise<ReadingServerAnswer> {
    let base: URL;
    try {
      base = new URL(target.url);
    } catch {
      throw new ReadingServerError("That isn't a web address");
    }
    if (base.protocol !== "https:" && base.protocol !== "http:") throw new ReadingServerError("Only http and https addresses can be used");
    // A path from the address the household gave, or a full link a feed gave (on the same server).
    const url = /^https?:\/\//i.test(req.path) ? new URL(req.path) : new URL(req.path.replace(/^\//, ""), base.href.endsWith("/") ? base.href : `${base.href}/`);
    if (url.host !== base.host) throw new ReadingServerError("That link leads to another server");
    const isPublic = this.opts.isPublic ?? isPublicAddress;
    const allowLocal = target.allowLocal;
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!allowLocal && isIP(host) && !isPublic(host)) throw new ReadingServerError(PRIVATE);
    const lookup: LookupFunction = (hostname, options, callback) => {
      dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
        if (err) return callback(err, "", 0);
        const list = addresses as { address: string; family: number }[];
        if (!list.length || (!allowLocal && list.some((a) => !isPublic(a.address)))) return callback(new ReadingServerError(PRIVATE), "", 0);
        if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: typeof list) => void)(null, list);
        callback(null, list[0]!.address, list[0]!.family);
      });
    };
    const max = req.maxBytes ?? MAX_BYTES;
    const client = url.protocol === "https:" ? https : http;
    return new Promise<ReadingServerAnswer>((resolve, reject) => {
      const r = client.request(url, {
        method: req.method,
        lookup,
        timeout: TIMEOUT_MS,
        headers: { "User-Agent": "Ferret/1.0 (self-hosted home inventory)", ...req.headers },
      });
      r.on("response", (res) => {
        const chunks: Buffer[] = [];
        let read = 0;
        res.on("data", (chunk: Buffer) => {
          read += chunk.length;
          if (read > max) {
            res.destroy();
            reject(new ReadingServerError(`${url.host}'s answer was too big (over ${Math.round(max / 1024 / 1024)} MB)`));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : v;
          resolve({ status: res.statusCode ?? 0, headers, body: new Uint8Array(Buffer.concat(chunks)) });
        });
        res.on("error", (err) => reject(new ReadingServerError(`${url.host}'s answer broke off (${err.message})`)));
      });
      r.on("timeout", () => r.destroy(new ReadingServerError(`${url.host} took too long to answer`)));
      r.on("error", (err) => reject(err instanceof ReadingServerError ? err : new ReadingServerError(`Couldn't reach ${url.host} (${unreachable(err)})`)));
      if (req.body !== undefined) r.write(req.body);
      r.end();
    });
  }
}
