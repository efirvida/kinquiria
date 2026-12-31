/**
 * Reading an article's landing page by published conventions — ADR-0028 decision 2.
 *
 * Publishers advertise their full texts in the page's own metadata (Highwire `citation_*` tags,
 * which Google Scholar asks for; bepress, eprints and Dublin Core; `<link rel=alternate>`;
 * schema.org JSON-LD). This reads them whatever the attribute order, notices redirect pages and
 * anti-bot checks, and returns absolute addresses. It fetches nothing.
 */

export interface LandingPage {
  /** PDF addresses, best first. */
  readonly pdf: readonly string[];
  /** Full-text XML (JATS or the publisher's) addresses. */
  readonly xml: readonly string[];
  /** Where a redirect page sends the reader, when this page is one. */
  readonly redirect?: string;
  /** The page is an anti-bot check, a captcha or a login wall: stop, do not get past it. */
  readonly blocked?: string;
}

const PDF_META = [
  "citation_pdf_url",
  "fulltext_pdf_url",
  "bepress_citation_pdf_url",
  "wkhealth_pdf_url",
  "eprints.document_url",
];
const XML_META = ["citation_xml_url", "fulltext_xml_url"];

/** Attributes of every tag with this name, lower-cased keys, entities decoded. */
function tags(html: string, name: string): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  const tag = new RegExp(`<${name}\\b([^>]*)>`, "gi");
  for (const match of html.matchAll(tag)) {
    const attributes: Record<string, string> = {};
    const attr = /([a-zA-Z_:.-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
    for (const a of (match[1] ?? "").matchAll(attr))
      attributes[(a[1] ?? "").toLowerCase()] = decode(a[3] ?? a[4] ?? a[5] ?? "");
    out.push(attributes);
  }
  return out;
}

function decode(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&#x2F;/gi, "/")
    .replace(/&#47;/g, "/")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function absolute(url: string, base: string): string | undefined {
  try {
    const resolved = new URL(url, base);
    return resolved.protocol === "http:" || resolved.protocol === "https:"
      ? resolved.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Pages that are a check and nothing else. Only markers that appear on the check page itself:
 * Cloudflare also loads its `challenge-platform` script on ordinary pages (a bot beacon), so that
 * alone is not a check; neither is a captcha widget on a large page (a comment form).
 */
const BLOCKS: readonly [RegExp, string][] = [
  [/<title>\s*Just a moment\.\.\.\s*<\/title>/i, "an anti-bot check (Cloudflare)"],
  [/_cf_chl_opt|id=["']challenge-form["']|cf-chl-widget/i, "an anti-bot check (Cloudflare)"],
  [/<title>[^<]*Attention Required[^<]*Cloudflare/i, "an anti-bot check (Cloudflare)"],
  [/<title>\s*Client Challenge\s*<\/title>/i, "an anti-bot check (Fastly)"],
  [/captcha-delivery\.com|px-captcha|perimeterx/i, "a captcha"],
  [
    /<title>[^<]*(?:access denied|are you a robot|bot verification|access to this page has been denied)[^<]*<\/title>/i,
    "an access check",
  ],
];
/** A captcha or Turnstile widget counts only on a small page, which is then the check itself. */
const SMALL_PAGE = 30_000;
const WIDGETS = /g-recaptcha|h-captcha|hcaptcha\.com|cf-turnstile/i;

/** Direct PDF links a repository page shows, when it declares none: same host only, at most this many. */
const MOST_ANCHORS = 3;

/**
 * Read a page. `base` is the address the page came from, for relative links. With `anchors`, a page
 * that declares no PDF address in its metadata (a DSpace, Pure, EPrints or Zenodo record page) may
 * still show its files as plain links: those ending in `.pdf` on the page's own host count. A
 * publisher's article page is not read this way, since its PDF links are often supplements.
 */
export function readLandingPage(
  html: string,
  base: string,
  options: { readonly anchors?: boolean } = {},
): LandingPage {
  const metas = tags(html, "meta");
  const pdf: string[] = [];
  const xml: string[] = [];
  const add = (list: string[], url: string | undefined) => {
    const resolved = url === undefined ? undefined : absolute(url, base);
    if (resolved !== undefined && !list.includes(resolved)) list.push(resolved);
  };
  for (const wanted of PDF_META)
    for (const meta of metas)
      if ((meta.name ?? meta.property)?.toLowerCase() === wanted) add(pdf, meta.content);
  for (const wanted of XML_META)
    for (const meta of metas)
      if ((meta.name ?? meta.property)?.toLowerCase() === wanted) add(xml, meta.content);
  for (const meta of metas) {
    const name = (meta.name ?? "").toLowerCase();
    if (
      (name === "dc.identifier" || name === "dc.relation") &&
      /\.pdf(?:$|[?#])/i.test(meta.content ?? "")
    )
      add(pdf, meta.content);
  }
  for (const link of tags(html, "link")) {
    const rel = (link.rel ?? "").toLowerCase().split(/\s+/);
    const type = (link.type ?? "").toLowerCase();
    if (rel.includes("alternate") && type === "application/pdf") add(pdf, link.href);
    if (rel.includes("alternate") && /(?:^|\/)(?:jats\+)?xml$/.test(type)) add(xml, link.href);
  }
  for (const block of html.matchAll(
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      collectJsonLd(JSON.parse(block[1] ?? ""), (url) => add(pdf, url));
    } catch {
      // A malformed JSON-LD block says nothing; the rest of the page still counts.
    }
  }

  if (options.anchors === true && pdf.length === 0) {
    const host = new URL(base).host;
    for (const anchor of tags(html, "a")) {
      const target = anchor.href === undefined ? undefined : absolute(anchor.href, base);
      if (
        target !== undefined &&
        new URL(target).host === host &&
        /\.pdf$/i.test(new URL(target).pathname) &&
        pdf.length < MOST_ANCHORS
      )
        add(pdf, target);
    }
  }

  const blocked =
    BLOCKS.find(([pattern]) => pattern.test(html))?.[1] ??
    (html.length < SMALL_PAGE && WIDGETS.test(html) ? "a captcha" : undefined);
  const refresh = metas.find((m) => (m["http-equiv"] ?? "").toLowerCase() === "refresh")?.content;
  const refreshUrl =
    refresh === undefined ? undefined : /url\s*=\s*['"]?([^'";]+)/i.exec(refresh)?.[1];
  const elsevier = tags(html, "input").find(
    (i) => (i.name ?? "").toLowerCase() === "redirecturl",
  )?.value;
  const script =
    /(?:window\.|document\.|top\.)?location(?:\.href)?\s*(?:=|\.replace\(|\.assign\()\s*["']([^"']+)["']/i.exec(
      html,
    )?.[1];
  const redirectRaw =
    refreshUrl ?? (elsevier === undefined ? undefined : safeDecodeUri(elsevier)) ?? script;
  // A page with its own full-text links is the article page, whatever scripts it also runs.
  const redirect =
    pdf.length === 0 && xml.length === 0 && redirectRaw !== undefined
      ? absolute(redirectRaw, base)
      : undefined;
  return {
    pdf,
    xml,
    ...(redirect !== undefined && redirect !== base ? { redirect } : {}),
    ...(blocked !== undefined && pdf.length === 0 && xml.length === 0 ? { blocked } : {}),
  };
}

function safeDecodeUri(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function collectJsonLd(node: unknown, found: (url: string) => void): void {
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLd(item, found);
    return;
  }
  if (typeof node !== "object" || node === null) return;
  const record = node as Record<string, unknown>;
  const format = String(record.encodingFormat ?? record.fileFormat ?? "").toLowerCase();
  const url = record.contentUrl ?? record.url;
  if (format === "application/pdf" && typeof url === "string") found(url);
  for (const value of Object.values(record))
    if (typeof value === "object") collectJsonLd(value, found);
}
