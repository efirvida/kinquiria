/**
 * The words of a file a person was sent: a text, a Word document or a PDF (ADR-0023, amendment of 2026-12-26). They go into the
 * box of the dialog, where the person reads and corrects them before anything is asked. Nothing of the file is kept.
 */
import { linesOfPdf } from "../../pdf/pdf";

/** Why a file gave no words: the dialog says it. */
export type NoWords = "kind" | "large" | "damaged" | "empty";
export class NoWordsError extends Error {
  constructor(readonly why: NoWords) {
    super(why);
  }
}
export const COMMENT_FILES = ".txt,.md,.docx,.pdf";
const MOST_BYTES = 20 * 1024 * 1024;

export async function wordsOfFile(file: File): Promise<string> {
  const kind = /\.(txt|text|md|markdown|docx|pdf)$/i.exec(file.name)?.[1]?.toLowerCase();
  if (kind === undefined) throw new NoWordsError("kind");
  if (file.size > MOST_BYTES) throw new NoWordsError("large");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const read = kind === "docx" ? wordsOfWord : kind === "pdf" ? linesOfPdf : wordsOfText;
  const words = await Promise.resolve(read(bytes)).catch((error: unknown) => {
    throw error instanceof NoWordsError ? error : new NoWordsError("damaged");
  });
  const kept = words.replace(/\r\n?/g, "\n").trim();
  if (kept === "") throw new NoWordsError("empty");
  return kept;
}

/** UTF-8 or UTF-16 as it says it is; what is neither was written by an old Windows. */
async function wordsOfText(bytes: Uint8Array): Promise<string> {
  const [first, second] = bytes;
  if (first === 0xff && second === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (first === 0xfe && second === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** The files of a zip by name, each unpacked when it is asked for. */
function filesOfZip(bytes: Uint8Array): (name: string) => Promise<string | undefined> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new NoWordsError("damaged");
  const files = new Map<string, { at: number; size: number; packed: boolean }>();
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new NoWordsError("damaged");
    const length = view.getUint16(at + 28, true);
    files.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length)), {
      at: view.getUint32(at + 42, true),
      size: view.getUint32(at + 20, true),
      packed: view.getUint16(at + 10, true) !== 0,
    });
    at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return async (name) => {
    const file = files.get(name);
    if (file === undefined) return undefined;
    const start =
      file.at + 30 + view.getUint16(file.at + 26, true) + view.getUint16(file.at + 28, true);
    const body = bytes.slice(start, start + file.size);
    return file.packed ? unpacked(body) : new TextDecoder().decode(body);
  };
}

/** A small file can say that it is enormous once unpacked: it is read only up to what a document has. */
async function unpacked(body: Uint8Array<ArrayBuffer>): Promise<string> {
  const reader = new Blob([body])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"))
    .getReader();
  const decoder = new TextDecoder();
  let [text, size] = ["", 0];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > 4 * MOST_BYTES) {
      await reader.cancel();
      throw new NoWordsError("large");
    }
    text += decoder.decode(value, { stream: true });
  }
}

const xml = (text: string | undefined): Document | undefined => {
  if (text === undefined) return undefined;
  const document = new DOMParser().parseFromString(text, "application/xml");
  if (document.getElementsByTagName("parsererror").length > 0) throw new NoWordsError("damaged");
  return document;
};
const all = (node: Document | Element, name: string): Element[] => [
  ...node.getElementsByTagNameNS("*", name),
];
const inside = (node: Element | undefined, name: string): Element | undefined =>
  node && [...node.children].find((child) => child.localName === name);
const valOf = (node: Element | undefined): string | undefined =>
  node && [...node.attributes].find(({ localName }) => localName === "val")?.value;
const idOf = (node: Element, name: string): string =>
  [...node.attributes].find(({ localName }) => localName === name)?.value ?? "";

/**
 * The paragraphs of a Word document as they read. Word keeps the numbers of a list apart from its text, and the points of a
 * reviewer are told by them: they are counted here again. What a tracked change took away is not there.
 */
async function wordsOfWord(bytes: Uint8Array): Promise<string> {
  const open = filesOfZip(bytes);
  // Nearly always word/document.xml, but the package says it, and some programs name it otherwise.
  const main = all(xml(await open("_rels/.rels")) ?? new Document(), "Relationship")
    .find((one) => idOf(one, "Type").endsWith("/officeDocument"))
    ?.getAttribute("Target")
    ?.replace(/^\//, "");
  const [document, numbering, styles] = (
    await Promise.all(
      [main ?? "word/document.xml", "word/numbering.xml", "word/styles.xml"].map(open),
    )
  ).map(xml);
  if (document === undefined) throw new NoWordsError("damaged");
  const lists = numbering === undefined ? [] : all(numbering, "abstractNum");
  /** Lists that share a pattern go on counting together, unless one says that it begins again. */
  const listOf = new Map(
    (numbering === undefined ? [] : all(numbering, "num")).map((num) => {
      const pattern = valOf(inside(num, "abstractNumId")) ?? "";
      const levels = lists.find((one) => idOf(one, "abstractNumId") === pattern);
      const first = all(num, "lvlOverride").find((one) => idOf(one, "ilvl") === "0");
      const formatAt = (level: string) =>
        valOf(
          inside(levels && all(levels, "lvl").find((one) => idOf(one, "ilvl") === level), "numFmt"),
        );
      return [
        idOf(num, "numId"),
        { pattern, formatAt, from: valOf(inside(first, "startOverride")) },
      ] as const;
    }),
  );
  const styleOf = new Map(
    (styles === undefined ? [] : all(styles, "style")).map((one) => [idOf(one, "styleId"), one]),
  );
  const counted = new Map<string, number>();
  const begun = new Set<string>();
  const mark = (paragraph: Element): string => {
    const about = inside(paragraph, "pPr");
    const style = styleOf.get(valOf(inside(about, "pStyle")) ?? "");
    const list = inside(about, "numPr") ?? inside(inside(style, "pPr"), "numPr");
    const id = valOf(inside(list, "numId"));
    const known = id === undefined ? undefined : listOf.get(id);
    if (id === undefined || known === undefined) return "";
    const level = valOf(inside(list, "ilvl")) ?? "0";
    const kind = known.formatAt(level);
    if (kind === "none") return "";
    if (level !== "0") return `${"  ".repeat(Number(level))}- `;
    if (kind === "bullet") return "- ";
    const again = known.from !== undefined && !begun.has(id);
    const number = again ? Number(known.from) : (counted.get(known.pattern) ?? 0) + 1;
    begun.add(id);
    counted.set(known.pattern, number);
    return `${number}. `;
  };
  const words = (node: Element): string =>
    [...node.children]
      .map((child) => {
        const { localName } = child;
        if (localName === "t") return child.textContent ?? "";
        if (localName === "tab") return "\t";
        if (localName === "br" || localName === "cr") return "\n";
        if (localName === "noBreakHyphen") return "-";
        // A box of text is written twice, and a paragraph inside another one comes by itself. What a tracked change
        // took away, or moved to another place, is still written where it was.
        if (
          localName === "del" ||
          localName === "moveFrom" ||
          localName === "p" ||
          localName === "Fallback" ||
          localName === "pPr" ||
          localName === "rPr"
        )
          return "";
        return words(child);
      })
      .join("");
  return all(document, "p")
    .filter(
      (one) => one.namespaceURI?.includes("wordprocessingml") && one.closest("Fallback") === null,
    )
    .map((one) => {
      const text = words(one);
      return text.trim() === "" ? "" : mark(one) + text;
    })
    .join("\n");
}
