// Node-only reference list recovery from the text blocks of a PDF engine (pdfjs / liteparse):
// find the reference section, then split it into entries (numbered or author-year).

const HEADING = /^\s*(?:\d+[.)]?\s*|[IVX]+[.)]?\s+)?(references?|bibliography|referencias|reference list|literature cited|works cited|literature|bibliograf[ií]a)\s*:?\s*$/i;
const FURNITURE = /^\s*(?:\d{1,4}|page \d+ of \d+|\d+\s*\/\s*\d+)\s*$/i;

/** Clean text of a block: single spaces, no soft hyphens. */
export const clean = (t) => t.replace(/­/g, "").replace(/\s+/g, " ").trim();

/**
 * Blocks of the reference section, or a fallback tail when no heading exists.
 * Returns {blocks (the section), body (the blocks before it), how} where how is "heading" | "numbered-tail" | "none".
 */
export function locateSection(blocks) {
  let idx = -1;
  blocks.forEach((b, i) => {
    if (HEADING.test(b.text)) idx = i; // the last exact heading wins (running headers/tables repeat the word)
  });
  if (idx >= 0) return { blocks: stripFurniture(blocks.slice(idx + 1)), body: blocks.slice(0, idx), how: "heading" };
  // No heading: the latest block from which a sequential numbered chain of >= 5 entries runs to the end.
  const tailFrom = Math.floor(blocks.length * 0.5);
  for (let i = blocks.length - 1; i >= tailFrom; i--) {
    const text = blocks.slice(i).map((b) => clean(b.text)).join(" ");
    if (!/(?:^|\s)\[?1[\].]/.test(text.slice(0, 400))) continue;
    for (const style of ["bracket", "dot"]) {
      if (chain(text, style).length >= 5) return { blocks: stripFurniture(blocks.slice(i)), body: blocks.slice(0, i), how: "numbered-tail" };
    }
  }
  return { blocks: [], body: blocks, how: "none" };
}

/** Drop page numbers and text that repeats on several pages (running headers/footers). */
function stripFurniture(blocks) {
  const pagesOf = new Map();
  for (const b of blocks) {
    const key = clean(b.text).replace(/\d+/g, "#");
    if (!pagesOf.has(key)) pagesOf.set(key, new Set());
    pagesOf.get(key).add(b.page);
  }
  return blocks.filter((b) => {
    const t = clean(b.text);
    return t && !FURNITURE.test(t) && !(t.length < 120 && pagesOf.get(t.replace(/\d+/g, "#")).size >= (t.length < 60 ? 2 : 3));
  });
}

const MARK = {
  bracket: /\[(\d{1,3})\]/g,
  dot: /(?:^|\s)(\d{1,3})\.\s+(?=[A-Z\p{Lu}"“«(])/gu,
};

/** Markers 1,2,3,... in order, each searched after the previous one; the chain stops when a number is missing. */
function chain(text, style) {
  const found = [];
  let from = 0;
  let want = 1;
  for (;;) {
    const re = new RegExp(MARK[style].source, MARK[style].flags);
    re.lastIndex = from;
    let hit;
    while ((hit = re.exec(text))) {
      if (Number(hit[1]) === want) break;
    }
    if (!hit) break;
    found.push({ n: want, start: hit.index + (hit[0].startsWith(" ") ? 1 : 0), end: hit.index + hit[0].length });
    from = hit.index + hit[0].length;
    want++;
  }
  return found;
}

/**
 * Split the section blocks into entries.
 * @returns {{style:"numeric-bracket"|"numeric-dot"|"author-year"|"none", entries:{label?:number,text:string}[]}}
 */
export function splitEntries(blocks) {
  const text = blocks.map((b) => clean(b.text)).join(" ");
  if (!text) return { style: "none", entries: [] };
  for (const [style, name] of [["bracket", "numeric-bracket"], ["dot", "numeric-dot"]]) {
    const marks = chain(text, style);
    if (marks.length >= 3) {
      const entries = marks.map((m, i) => ({
        label: m.n,
        text: text.slice(m.end, i + 1 < marks.length ? marks[i + 1].start : undefined).trim(),
      }));
      return { style: name, entries: entries.filter((e) => e.text) };
    }
  }
  return { style: "author-year", entries: splitAuthorYear(blocks.map((b) => clean(b.text))) };
}

// "Smith, J." / "Smith J," / "J. Smith" / "Smith, John" opening an entry.
const START =
  /^(?:(?:de|van|von|der|den|la|le|del|di|da|dos)\s)?(?:[A-ZÀ-ÖØ-Þ][A-Za-z&\-]{1,30}:\s|[A-ZÀ-ÖØ-Þ][\p{L}'’\-]+(?:\s(?:de|van|von|der|den|la|le|del|di|da|dos|bin|al)?\s?[A-ZÀ-ÖØ-Þ][\p{L}'’\-]+){0,2},?\s+(?:[A-Z]\.?|[A-Z][a-z]+)|[A-Z]\.\s?(?:[A-Z]\.\s?)?[A-ZÀ-ÖØ-Þ][\p{L}'’\-]+|[A-Z][A-Za-z&.\- ]{2,40}\.\s)/u;
const YEAR = /\b(19|20)\d\d[a-z]?\b/;
// A year closing one entry followed by the author of the next: "... (2019). Lee, K. ..."
const AUTHOR = String.raw`[\p{Lu}][\p{L}'’\-]+(?:\s(?:de|van|von|der|den|la|le|del|di|da|dos)?\s?[\p{Lu}][\p{L}'’\-]+){0,2},\s(?:\p{Lu}\.[\s-]?){1,3}(?:[,.;:(]|and\b|&)`;
// the end of one entry (a period or a parenthesis) followed by "Surname, I.," opening the next
const ORG = String.raw`(?:\p{Lu}[\p{L}&'’\-]*\s){0,4}\p{Lu}[\p{L}&'’\-]+,\s(?:19|20)\d\d[a-z]?\.`; // "Principle Power, 2024a."
const BOUNDARY = new RegExp(String.raw`(?<=[.)\]])\s+(?=${AUTHOR}|${ORG})`, "u");

/** Manuscript line numbers glued to the text: "665 Baqersad, J." at a block start, "... mea- 680 Sensors" inside. */
const stripLineNumbers = (t) => t.replace(/^\d{3}\s+(?=\p{Lu})/u, "").replace(/\s(?:[1-9]\d{2})(?<=[05])\s(?=\p{Lu})/gu, " ");

function splitAuthorYear(texts) {
  const entries = [];
  for (const raw0 of texts) {
    const raw = stripLineNumbers(raw0);
    // A block may hold several entries glued together (engines merge hanging-indent lines).
    const parts = raw.length > 150 ? raw.split(BOUNDARY) : [raw];
    for (const part of parts) {
      const starts = START.test(part) && (YEAR.test(part) || part.length > 60);
      if (!starts && entries.length > 0) entries[entries.length - 1].text += ` ${part}`;
      else entries.push({ text: part });
    }
  }
  return entries.filter((e) => e.text.length >= 25 && YEAR.test(e.text));
}
