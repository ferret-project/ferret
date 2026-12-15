/**
 * iFixit's API: its device search, asked with a thing's brand and model only. Since 2027 it needs a key (free for
 * non-commercial use, made at ifixit.com/User/api_keys), sent as a Bearer token; with none saved nothing is asked.
 * Ferret links to the device's page and never copies its guides (they're CC BY-NC-SA). Plain fetch to a fixed address.
 */
import type { RepairGuides } from "../../ports";

const API = "https://www.ifixit.com/api/2.0/search/";

export class IfixitGuides implements RepairGuides {
  constructor(
    private readonly key: () => Promise<string | null>,
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  private ask(key: string, query: string) {
    return this.fetcher(`${API}${encodeURIComponent(query)}?filter=device&limit=5`, {
      headers: { Accept: "application/json", Authorization: `Bearer ${key}`, "User-Agent": "Ferret home inventory (repair guides)" },
      signal: AbortSignal.timeout(20_000),
    });
  }

  /** Whether iFixit takes this key (before it's saved). */
  async check(key: string) {
    const res = await this.ask(key, "iPhone 12");
    if (res.status === 401 || res.status === 403) return false;
    if (!res.ok) throw new Error(`iFixit search: HTTP ${res.status}`);
    return true;
  }

  async searchDevices(query: string) {
    const key = await this.key();
    if (!key) return [];
    const res = await this.ask(key, query);
    if (!res.ok) throw new Error(`iFixit search: HTTP ${res.status}`);
    const body = (await res.json()) as { results?: { title?: unknown; display_title?: unknown; url?: unknown }[] };
    if (!Array.isArray(body.results)) throw new Error("iFixit search: unexpected answer");
    return body.results.flatMap((r) => {
      const title = typeof r.display_title === "string" && r.display_title.trim() ? r.display_title.trim() : typeof r.title === "string" ? r.title.trim() : "";
      // Only links to iFixit's own pages are ever shown.
      const link = typeof r.url === "string" && r.url.startsWith("https://www.ifixit.com/") ? r.url : null;
      return title && link ? [{ title, url: link }] : [];
    });
  }
}
