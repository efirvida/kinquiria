import type { DepositedReference } from "./lookup.js";

interface XmlNode {
  name: string;
  attributes: Record<string, string>;
  children: XmlNode[];
  content: string;
}

function decodeXml(value: string): string {
  const entities: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
  };
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, key: string) => {
    if (!key.startsWith("#")) return entities[key] ?? entity;
    const code = key.startsWith("#x")
      ? Number.parseInt(key.slice(2), 16)
      : Number.parseInt(key.slice(1), 10);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
      ? String.fromCodePoint(code)
      : entity;
  });
}

const clean = (value: string): string => value.replace(/\s+/g, " ").trim();

/** Small non-resolving XML reader: never fetches DTDs or expands external entities. */
function readTei(xml: string): XmlNode | undefined {
  const document: XmlNode = { name: "", attributes: {}, children: [], content: "" };
  const stack = [document];
  const tokens =
    xml.match(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]*>|[^<]+/g) ?? [];
  if (tokens.join("") !== xml) return undefined;
  for (const token of tokens) {
    const parent = stack[stack.length - 1];
    if (!parent) return undefined;
    if (token.startsWith("<!--") || token.startsWith("<?")) continue;
    if (token.startsWith("<![CDATA[")) {
      parent.content += token.slice(9, -3);
    } else if (token.startsWith("</")) {
      if (stack.length === 1 || token !== `</${parent.name}>`) return undefined;
      stack.pop();
      const ancestor = stack[stack.length - 1];
      if (ancestor && ancestor !== document) ancestor.content += parent.content;
    } else if (token.startsWith("<")) {
      const opening = /^<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*\/?>$/.exec(
        token,
      );
      if (!opening) return undefined;
      const attributes: Record<string, string> = {};
      for (const attr of (opening[2] ?? "").matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        attributes[attr[1] ?? ""] = decodeXml(attr[2] ?? attr[3] ?? "");
      }
      const node: XmlNode = { name: opening[1] ?? "", attributes, children: [], content: "" };
      parent.children.push(node);
      if (!token.endsWith("/>")) stack.push(node);
    } else {
      parent.content += decodeXml(token);
    }
  }
  const root = document.children[0];
  return stack.length === 1 &&
    document.children.length === 1 &&
    !clean(document.content) &&
    root?.name === "TEI"
    ? root
    : undefined;
}

function descendants(node: XmlNode, name: string): XmlNode[] {
  return node.children.flatMap((child) => [
    ...(child.name === name ? [child] : []),
    ...descendants(child, name),
  ]);
}

/** Convert a TEI answer to the library's extracted-reference shape, retaining source text. */
export function parseGrobidReferences(tei: string): DepositedReference[] {
  const root = readTei(tei);
  if (!root) return [];
  return descendants(root, "biblStruct").map((entry, position) => {
    const titleIn = (name: string): string | undefined => {
      const section = entry.children.find((node) => node.name === name);
      return (
        (section && clean(section.children.find((node) => node.name === "title")?.content ?? "")) ||
        undefined
      );
    };
    const title = titleIn("analytic") ?? titleIn("monogr");
    const authors =
      descendants(entry, "persName")
        .map((person) => {
          const surname = clean(descendants(person, "surname")[0]?.content ?? "");
          const initials = descendants(person, "forename")
            .flatMap((node) =>
              clean(node.content)
                .split(/[\s.-]+/)
                .filter(Boolean)
                .map((part) => `${Array.from(part)[0]}.`),
            )
            .join(" ");
          return [surname, initials].filter(Boolean).join(", ");
        })
        .filter(Boolean)
        .join(" and ") || undefined;
    const when = descendants(entry, "date").find((node) => node.attributes.when !== undefined)
      ?.attributes.when;
    const year = when?.match(/^(\d{4})(?:\D|$)/)?.[1];
    const candidate = clean(
      descendants(entry, "idno").find((node) => node.attributes.type === "DOI")?.content ?? "",
    ).toLowerCase();
    const doi = /^10\.\d{4,9}\/\S+$/.test(candidate) ? candidate : undefined;
    const written = clean(
      descendants(entry, "note").find((node) => node.attributes.type === "raw_reference")
        ?.content ?? "",
    );
    const rawText = written
      ? doi && !written.toLowerCase().includes(doi)
        ? `${written} doi:${doi}`
        : written
      : [authors, year && `(${year})`, title, doi && `doi:${doi}`].filter(Boolean).join(" ") ||
        `reference ${position + 1} (no text deposited)`;
    const key = entry.attributes["xml:id"];
    return {
      position,
      rawText,
      ...(key ? { key } : {}),
      ...(title ? { title } : {}),
      ...(authors ? { authors } : {}),
      ...(year ? { year } : {}),
      ...(doi ? { doi } : {}),
    };
  });
}

export interface GrobidForm {
  /** A list value is sent as the same field repeated, as GROBID expects for `teiCoordinates`. */
  readonly fields: Readonly<Record<string, string | readonly string[]>>;
  readonly file: { readonly name: string; readonly bytes: Uint8Array; readonly field: string };
}

export interface GrobidOptions {
  readonly baseUrl?: string;
  readonly post?: (url: string, form: GrobidForm) => Promise<{ status: number; body: string }>;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export type GrobidResult =
  | { readonly status: "ok"; readonly references: DepositedReference[] }
  | { readonly status: "unavailable" | "failed"; readonly detail: string };

/** Local service only: unpublished PDFs must never be sent to a remote host or redirect. */
export async function grobidReferences(
  pdf: Uint8Array,
  options: GrobidOptions = {},
): Promise<GrobidResult> {
  let endpoint: URL;
  try {
    endpoint = new URL(options.baseUrl ?? "http://127.0.0.1:8070");
    if (
      !["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname) ||
      !["http:", "https:"].includes(endpoint.protocol) ||
      endpoint.username ||
      endpoint.password
    ) {
      return { status: "failed", detail: "GROBID requires a loopback HTTP URL" };
    }
    endpoint = new URL("/api/processReferences", endpoint);
  } catch {
    return { status: "failed", detail: "GROBID requires a loopback HTTP URL" };
  }
  if (pdf.byteLength > 50 * 1024 * 1024) {
    return { status: "failed", detail: "PDF exceeds 50 MiB" };
  }
  if (![37, 80, 68, 70, 45].every((byte, index) => pdf[index] === byte)) {
    return { status: "failed", detail: "Input is not a PDF" };
  }
  try {
    const post =
      options.post ??
      (async (url: string, form: GrobidForm) => {
        const body = new FormData();
        for (const [name, value] of Object.entries(form.fields))
          for (const item of Array.isArray(value) ? value : [value]) body.append(name, item);
        body.set(
          form.file.field,
          new Blob([new Uint8Array(form.file.bytes)], { type: "application/pdf" }),
          form.file.name,
        );
        const timeout = AbortSignal.timeout(options.timeoutMs ?? 120_000);
        const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
        const response = await fetch(url, { method: "POST", body, signal, redirect: "error" });
        return { status: response.status, body: await response.text() };
      });
    const response = await post(endpoint.toString(), {
      fields: { includeRawCitations: "1" },
      file: { name: "document.pdf", bytes: pdf, field: "input" },
    });
    if (response.status === 503) return { status: "unavailable", detail: "HTTP 503" };
    if (response.status !== 200) return { status: "failed", detail: `HTTP ${response.status}` };
    return { status: "ok", references: parseGrobidReferences(response.body) };
  } catch {
    // Transport errors can echo request data; never expose their messages.
    return { status: "unavailable", detail: "GROBID request unavailable" };
  }
}

export type GrobidFulltextResult =
  | { readonly status: "ok"; readonly tei: string; readonly consolidated: boolean }
  | { readonly status: "unavailable" | "failed"; readonly detail: string };

/**
 * The full text as GROBID's TEI: sections, sentences, figures, tables and formulas with page
 * coordinates (#30, #153). Local service only, like `grobidReferences`. Consolidation is off by
 * default because it makes GROBID send the parsed header and references to Crossref; turn it on
 * only on purpose.
 */
export async function grobidFulltext(
  pdf: Uint8Array,
  options: GrobidOptions & { readonly consolidate?: boolean } = {},
): Promise<GrobidFulltextResult> {
  let endpoint: URL;
  try {
    endpoint = new URL(options.baseUrl ?? "http://127.0.0.1:8070");
    if (
      !["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname) ||
      !["http:", "https:"].includes(endpoint.protocol) ||
      endpoint.username ||
      endpoint.password
    )
      return { status: "failed", detail: "GROBID requires a loopback HTTP URL" };
    endpoint = new URL("/api/processFulltextDocument", endpoint);
  } catch {
    return { status: "failed", detail: "GROBID requires a loopback HTTP URL" };
  }
  if (pdf.byteLength > 50 * 1024 * 1024) return { status: "failed", detail: "PDF exceeds 50 MiB" };
  if (![37, 80, 68, 70, 45].every((byte, index) => pdf[index] === byte))
    return { status: "failed", detail: "Input is not a PDF" };
  const consolidate = options.consolidate === true ? "1" : "0";
  try {
    const post =
      options.post ??
      (async (url: string, form: GrobidForm) => {
        const body = new FormData();
        for (const [name, value] of Object.entries(form.fields))
          for (const item of Array.isArray(value) ? value : [value]) body.append(name, item);
        body.set(
          form.file.field,
          new Blob([new Uint8Array(form.file.bytes)], { type: "application/pdf" }),
          form.file.name,
        );
        const timeout = AbortSignal.timeout(options.timeoutMs ?? 300_000);
        const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
        const response = await fetch(url, { method: "POST", body, signal, redirect: "error" });
        return { status: response.status, body: await response.text() };
      });
    const response = await post(endpoint.toString(), {
      fields: {
        segmentSentences: "1",
        teiCoordinates: ["head", "s", "figure", "formula"],
        consolidateHeader: consolidate,
        consolidateCitations: consolidate,
      },
      file: { name: "document.pdf", bytes: pdf, field: "input" },
    });
    if (response.status === 503) return { status: "unavailable", detail: "HTTP 503" };
    if (response.status !== 200) return { status: "failed", detail: `HTTP ${response.status}` };
    if (!/<TEI[\s>]/.test(response.body))
      return { status: "failed", detail: "the answer is not TEI" };
    return { status: "ok", tei: response.body, consolidated: consolidate === "1" };
  } catch {
    // Transport errors can echo request data; never expose their messages.
    return { status: "unavailable", detail: "GROBID request unavailable" };
  }
}
