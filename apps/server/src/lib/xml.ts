/**
 * A small, forgiving XML reader for OPDS feeds (lib/reading-kinds.ts): other runtimes and web-standard APIs have no XML
 * parser on the server, and `node:*` is off limits here. It builds a tree of elements (names with their prefix as
 * written: "dc:identifier"), their attributes and their text, unescaping entities and CDATA. No DTDs, no external
 * entities, nothing fetched: anything it doesn't understand is skipped. Depth and size are capped.
 */

export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  /** Its own text and its children's, as read (whitespace kept). */
  text: string;
}

const MAX_DEPTH = 64;
const MAX_CHARS = 16 * 1024 * 1024;

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** `&amp;`, `&#39;`, `&#x2019;` → the characters. Unknown names stay as written. */
export function unescapeXml(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? Number.parseInt(ref.slice(2), 16) : Number.parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return NAMED[ref.toLowerCase()] ?? whole;
  });
}

/** The document's root element, or null when it isn't XML at all. */
export function parseXml(source: string): XmlElement | null {
  const xml = source.length > MAX_CHARS ? source.slice(0, MAX_CHARS) : source;
  const root: XmlElement = { name: "#document", attrs: {}, children: [], text: "" };
  const stack: XmlElement[] = [root];
  let i = 0;
  const addText = (t: string) => {
    for (const el of stack) el.text += t;
  };
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    if (lt < 0) {
      addText(unescapeXml(xml.slice(i)));
      break;
    }
    if (lt > i) addText(unescapeXml(xml.slice(i, lt)));
    if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt + 4);
      i = end < 0 ? xml.length : end + 3;
    } else if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt + 9);
      addText(xml.slice(lt + 9, end < 0 ? xml.length : end));
      i = end < 0 ? xml.length : end + 3;
    } else if (xml[lt + 1] === "?" || xml[lt + 1] === "!") {
      // <?xml …?>, <!DOCTYPE …>: skipped (no DTDs, no entities from them).
      const end = xml.indexOf(">", lt);
      i = end < 0 ? xml.length : end + 1;
    } else if (xml[lt + 1] === "/") {
      const end = xml.indexOf(">", lt);
      const name = xml.slice(lt + 2, end < 0 ? xml.length : end).trim();
      // Close up to the matching open element; a stray close is ignored.
      const at = stack.map((e) => e.name).lastIndexOf(name);
      if (at > 0) stack.length = at;
      i = end < 0 ? xml.length : end + 1;
    } else {
      const end = tagEnd(xml, lt);
      const inner = xml.slice(lt + 1, end);
      const selfClosing = inner.endsWith("/");
      const body = selfClosing ? inner.slice(0, -1) : inner;
      const name = /^[^\s/>]+/.exec(body)?.[0] ?? "";
      const el: XmlElement = { name, attrs: attributes(body.slice(name.length)), children: [], text: "" };
      if (name) {
        stack.at(-1)!.children.push(el);
        if (!selfClosing && stack.length < MAX_DEPTH) stack.push(el);
      }
      i = end + 1;
    }
  }
  return root.children.find((c) => c.name) ?? null;
}

/** Where a start tag ends: its `>`, not one inside a quoted attribute. */
function tagEnd(xml: string, from: number) {
  let quote: string | null = null;
  for (let j = from + 1; j < xml.length; j++) {
    const ch = xml[j];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === ">") return j;
  }
  return xml.length;
}

function attributes(s: string) {
  const attrs: Record<string, string> = {};
  for (const m of s.matchAll(/([^\s=/]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) attrs[m[1]!] = unescapeXml(m[3] ?? m[4] ?? "");
  return attrs;
}

/** Its name without the prefix: "dc:identifier" → "identifier". */
export const localName = (el: XmlElement) => el.name.slice(el.name.indexOf(":") + 1);

/** Its children with this local name. */
export const childrenNamed = (el: XmlElement, name: string) => el.children.filter((c) => localName(c) === name);

/** Its first child with this local name. */
export const childNamed = (el: XmlElement, name: string) => el.children.find((c) => localName(c) === name);
