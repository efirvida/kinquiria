/**
 * A manuscript as a Word document, for a coauthor who writes in Word (ADR-0089). It starts from the one `.tex` that is made for
 * a journal (`flat-manuscript.ts`), so the references of the project are already text and the figures are beside it. What a
 * converter does not know is written before: the numbers and what refers to them (`withNumbers`), the columns of numbers, who
 * is of which institution. The figures that Word cannot show become pictures. Then Pandoc writes the document, in a process
 * that sees one temporary folder.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";
import {
  argumentsOf,
  bodyOf,
  declaredLanguage,
  maskHidden,
  scanLatex,
  withNumbers,
  withPlainColumns,
} from "@kinquiria/formats";
import { PICTURE_DPI, pictureOfPage } from "@kinquiria/harness";
import { ingestBibtex } from "@kinquiria/library";
import { refusal } from "./errors.js";
import type { FlatManuscript } from "./flat-manuscript.js";
import { convertSvg } from "./kq-svg.js";

export const WORD_TIMEOUT_MS = 180_000;
const WORKER = fileURLToPath(new URL("./pandoc-worker.js", import.meta.url));

/** What the list of works is called; any other language takes the English word. */
const WORKS: Readonly<Record<string, string>> = {
  es: "Referencias",
  pt: "Referências",
  fr: "Références",
  de: "Literatur",
  it: "Riferimenti bibliografici",
};

/** Citations by number, in the order they come: what the numbered styles of journals share. Ours, so that none is fetched. */
const NUMBERED = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0" default-locale="en-US">
  <info><title>Numbered</title><id>kinquiria-numbered</id><updated>2026-12-26T00:00:00+00:00</updated></info>
  <macro name="who"><names variable="author"><name initialize-with=". " delimiter=", " delimiter-precedes-last="always"/><substitute><names variable="editor"/></substitute></names></macro>
  <citation collapse="citation-number"><sort><key variable="citation-number"/></sort>
    <layout prefix="[" suffix="]" delimiter=", "><group delimiter=", "><text variable="citation-number"/><group><label variable="locator" form="short" suffix=" "/><text variable="locator"/></group></group></layout>
  </citation>
  <bibliography second-field-align="flush"><layout suffix=".">
    <text variable="citation-number" prefix="[" suffix="] "/>
    <group delimiter=", ">
      <text macro="who"/><text variable="title"/>
      <group delimiter=" "><text variable="container-title" font-style="italic"/><text variable="volume"/><group prefix="(" suffix=")"><date variable="issued"><date-part name="year"/></date></group></group>
      <text variable="publisher"/><text variable="page"/><text variable="DOI" prefix="https://doi.org/"/>
    </group>
  </layout></bibliography>
</style>
`;

/** Whether the manuscript cites by number: its package says it, or the name of its style. */
export function citesByNumber(visible: string): boolean {
  const options = (name: string) =>
    new RegExp(`\\\\usepackage\\s*\\[([^\\]]*)\\]\\s*\\{${name}\\}`).exec(visible)?.[1] ?? "";
  if (/\\usepackage\s*(?:\[[^\]]*\]\s*)?\{biblatex\}/.test(visible)) {
    const style = /(?:^|,)\s*(?:cite|bib)?style\s*=\s*\{?([\w.-]+)/.exec(options("biblatex"))?.[1];
    return style === undefined || /num|ieee|nature|science|phys|chem|vanc/.test(style);
  }
  if (/\b(?:numbers|super)\b/.test(options("natbib"))) return true;
  const style = /\\bibliographystyle\s*\{([^{}]*)\}/.exec(visible)?.[1] ?? "";
  return /num|^(?:plain|unsrt|abbrv|ieee|siam|acm|vanc|splncs|aip|aps)|alpha$/i.test(style);
}

/** "Okonkwo and Selvaggi", as a sentence names the authors of a work; `and` in the language of the text. */
function namesIn(authors: readonly string[], and: string): string {
  const families = authors.map((name) => {
    if (name.includes(",")) return name.slice(0, name.indexOf(","));
    const words = name.split(/\s+/);
    // "Jan van der Berg": the family begins at its first particle.
    const particle = words.findIndex((word, at) => at > 0 && /^\p{Ll}/u.test(word));
    return (particle > 0 ? words.slice(particle) : words.slice(-1)).join(" ");
  });
  const [first = "", second] = families.map((name) =>
    name.replace(/[{}]/g, "").replace(/[&%#_$]/g, "\\$&"),
  );
  return families.length > 2
    ? `${first} et al.`
    : second === undefined
      ? first
      : `${first} ${and} ${second}`;
}

/** Where works are cited by number, a sentence that names their authors has them written: the number alone does not say them. */
export function withAuthorsNamed(tex: string, bibliographies: readonly string[]): string {
  const authors = new Map<string, readonly string[]>();
  for (const text of bibliographies)
    for (const { key, fields } of ingestBibtex(text).entries)
      if (key !== undefined && Array.isArray(fields.authors))
        authors.set(key, fields.authors as string[]);
  const and = { es: "y", pt: "e", fr: "et", de: "und", it: "e" }[
    (declaredLanguage(tex) ?? "").slice(0, 2)
  ];
  const visible = maskHidden(tex);
  let out = "";
  let at = 0;
  for (const match of visible.matchAll(
    /\\([cC]itet|[tT]extcite|[cC]iteauthor)\*?\s*((?:\[[^\]]*\]\s*){0,2})\{([^{}]*)\}/g,
  )) {
    const keys = (match[3] ?? "").split(",").map((one) => one.trim());
    if (!keys.every((key) => (authors.get(key)?.length ?? 0) > 0)) continue;
    const alone = /author$/.test(match[1] ?? "");
    out +=
      tex.slice(at, match.index) +
      keys
        .map((key) => {
          const named = namesIn(authors.get(key) ?? [], and ?? "and");
          return alone ? named : `${named}~\\citep${match[2]}{${key}}`;
        })
        .join(", ");
    at = match.index + match[0].length;
  }
  return out + tex.slice(at);
}

/** Says how big a PNG is on paper: without it a program takes each of its points for one of the screen. */
export function atItsSize(png: Buffer, dpi = PICTURE_DPI): Buffer {
  const HEAD = 33; // The signature and the first chunk, which is always the size in points.
  const body = Buffer.alloc(13);
  body.write("pHYs", 0, "latin1");
  body.writeUInt32BE(Math.round(dpi / 0.0254), 4);
  body.writeUInt32BE(Math.round(dpi / 0.0254), 8);
  body[12] = 1;
  const chunk = Buffer.alloc(21);
  chunk.writeUInt32BE(9, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body), 17);
  return Buffer.concat([png.subarray(0, HEAD), chunk, png.subarray(HEAD)]);
}

/** Each author with the mark of their institution, and the institutions after them: the converter keeps only the names. */
function withInstitutions(text: string): string {
  const visible = maskHidden(text);
  const places = argumentsOf(visible, ["affiliation", "address", "affil", "institute"]);
  if (places.length === 0) return text;
  const markOf = (at: number, to: number) => /\[([^\]]*)\]/.exec(visible.slice(at, to))?.[1] ?? "";
  const lines = places.map(({ at, from, to }) => {
    const written = text.slice(from, to);
    const named = [...written.matchAll(/\w+\s*=\s*\{([^{}]*)\}/g)].map((one) => one[1] ?? "");
    const mark = markOf(at, from);
    const place = (named.length > 0 ? named.join(", ") : written).replace(/\\\\/g, ", ").trim();
    return `${mark === "" ? "" : `\\textsuperscript{${mark}}`}${place}`;
  });
  const edits = argumentsOf(visible, ["author"]).flatMap(({ at, from, to }) => {
    const mark = markOf(at, from);
    return mark === "" ? [] : [{ at: to, text: `\\textsuperscript{${mark}}` }];
  });
  // After what stands before the text of the article.
  const front = /\\end\s*\{frontmatter\}|\\maketitle(?![A-Za-z])/.exec(visible);
  const start = front === null ? bodyOf(visible).from : front.index + front[0].length;
  edits.push({ at: start, text: `\n\n${lines.join("\n\n")}\n\n` });
  let out = text;
  for (const edit of edits.sort((a, b) => b.at - a.at))
    out = out.slice(0, edit.at) + edit.text + out.slice(edit.at);
  return out;
}

/** The text as Pandoc is given it. `pictures`: the name in the folder of each figure that is there. */
export function textForWord(tex: string, pictures: ReadonlyMap<string, string>): string {
  let text = withPlainColumns(withInstitutions(withNumbers(tex)));
  const replace = (pattern: RegExp, by: (match: RegExpMatchArray) => string) => {
    const visible = maskHidden(text);
    for (const match of [...visible.matchAll(pattern)].reverse())
      text =
        text.slice(0, match.index) + by(match) + text.slice((match.index ?? 0) + match[0].length);
  };
  replace(/\\(?:includegraphics|includesvg)\*?\s*(\[[^\]]*\])?\s*\{([^{}]*)\}/g, (match) => {
    const name = pictures.get((match[2] ?? "").trim());
    // A figure that is not there leaves its name in its place, and nothing is looked for by it.
    return name === undefined
      ? `[\\texttt{${(match[2] ?? "").replace(/[^\w./ -]/g, "").replaceAll("_", "\\_")}}]`
      : `\\includegraphics${match[1] ?? ""}{${name}}`;
  });
  replace(/\s*\\sep(?![A-Za-z])\s*/g, () => ", ");
  // The works are given apart, and no other file is read.
  replace(
    /\\(?:bibliography|bibliographystyle|addbibresource|printbibliography|input|include|subfile|lstinputlisting|verbatiminput|VerbatimInput|includepdf)\*?(?![A-Za-z])\s*(?:\[[^\]]*\]\s*)?(?:\{[^{}]*\})?/g,
    () => "",
  );
  return text;
}

interface Ran {
  readonly exit: number | null;
  readonly said: string;
}
/** Runs Pandoc over a folder. */
export type RunPandoc = (folder: string, asked: readonly string[]) => Promise<Ran>;

export const pandocAt =
  (program: string, timeoutMs = WORD_TIMEOUT_MS): RunPandoc =>
  (folder, asked) =>
    new Promise((resolve) => {
      // Nothing of the application's environment goes in; `ELECTRON_RUN_AS_NODE` makes an Electron binary behave as Node.
      const child = spawn(process.execPath, ["--no-warnings", WORKER, program, folder, ...asked], {
        env: { ELECTRON_RUN_AS_NODE: "1" },
        stdio: ["ignore", "ignore", "pipe"],
      });
      let said = "";
      child.stderr.on("data", (chunk: Buffer) => {
        said = (said + chunk.toString("utf8")).slice(-20_000);
      });
      const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
      const end = (exit: number | null) => {
        clearTimeout(timer);
        resolve({ exit, said });
      };
      child.on("error", () => end(null));
      child.on("close", end);
    });

export async function makeWord(options: {
  readonly flat: FlatManuscript;
  /** The file of the manuscript, `main.tex`: what Pandoc names when it cannot read a line. */
  readonly name: string;
  /** A Word document whose styles, margins and headers the new one takes. */
  readonly model?: Buffer;
  readonly run: RunPandoc;
}): Promise<{ readonly file: Buffer; readonly missing: readonly string[] }> {
  const { flat, name, model } = options;
  if (model !== undefined && model.readUInt32BE(0) !== 0x504b0304)
    throw refusal("rejected", "the model is not a Word document (.docx)");
  const folder = await mkdtemp(join(tmpdir(), "kinquiria-word-"));
  try {
    const missing = new Set(flat.missing);
    const pictures = new Map<string, string>();
    const works: string[] = [];
    for (const { name: own, bytes } of flat.files) {
      const end = extname(own).toLowerCase();
      if (end === ".bib") works.push(own);
      if (![".bib", ".png", ".jpg", ".jpeg", ".pdf", ".svg"].includes(end)) {
        // Styles are of LaTeX. A drawing in PostScript has nothing here that draws it.
        if (end === ".eps") missing.add(own);
        continue;
      }
      await writeFile(join(folder, own), bytes);
      if (/^\.(?:png|jpe?g)$/.test(end)) pictures.set(own, own);
      if (end !== ".pdf" && end !== ".svg") continue;
      const svg = end === ".svg" ? await convertSvg(Buffer.from(bytes)) : undefined;
      const png = svg?.ok ? svg.png : svg ? undefined : await pictureOfPage(join(folder, own));
      if (png === undefined) {
        missing.add(own);
        continue;
      }
      const drawn = `${own.replaceAll(".", "-")}.png`;
      await writeFile(join(folder, drawn), atItsSize(png));
      pictures.set(own, drawn);
    }
    const language = declaredLanguage(flat.tex) ?? "en-US";
    const asked = [
      name,
      ...["--from", "latex", "--to", "docx", "--output", "made.docx", "--citeproc"],
      ...["--metadata", `lang=${language}`],
    ];
    const cited = scanLatex(flat.tex).cites.length > 0 || /\\nocite/.test(flat.tex);
    let tex = flat.tex;
    if (works.length > 0 && cited) {
      asked.push(...works.map((one) => `--bibliography=${one}`));
      asked.push(
        "--metadata",
        `reference-section-title=${WORKS[language.slice(0, 2)] ?? "References"}`,
      );
      if (citesByNumber(maskHidden(flat.tex))) {
        await writeFile(join(folder, "numbered.csl"), NUMBERED);
        asked.push("--csl=numbered.csl");
        tex = withAuthorsNamed(
          tex,
          flat.files
            .filter(({ name: own }) => works.includes(own))
            .map(({ bytes }) => String(bytes)),
        );
      }
    }
    await writeFile(join(folder, name), textForWord(tex, pictures));
    if (model !== undefined) {
      await writeFile(join(folder, "model.docx"), model);
      asked.push("--reference-doc=model.docx");
    }
    const { exit, said } = await options.run(folder, asked);
    const file =
      exit === 0 ? await readFile(join(folder, "made.docx")).catch(() => undefined) : undefined;
    if (file === undefined) {
      const what = said
        .split("\n")
        .filter((line) => line.trim() !== "" && !/^\[(?:WARNING|INFO)\]/.test(line))
        .slice(0, 3)
        .join(" ")
        .slice(0, 400);
      throw what === ""
        ? refusal("rejected", "the Word document was not made: the program stopped")
        : refusal("rejected", "the Word document was not made: {what}", { what });
    }
    for (const [, key = ""] of said.matchAll(/citation (\S+) not found/g)) missing.add(key);
    return { file, missing: [...missing] };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export const wordNameOf = (main: string): string => `${basename(main).replace(/\.tex$/i, "")}.docx`;
