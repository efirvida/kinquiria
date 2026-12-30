/**
 * How a Markdown manuscript renders the references of the project (ADR-0063 decision 4): `{{cite:R-xxxxxxxx}}` by the
 * type of the reference. A passage is a citation of its source with the page; a figure and a table are the kept file, only
 * while its bytes are those that were kept; an answer is quoted, and said to be the agent's. Every other note is its own
 * words or, without them, what it quotes; a link has its address too.
 */

import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { isReferenceId, pdfPageOf, printedOf, type Reference } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import type { RenderProblem } from "./writing.js";

/** A reference of the project, with the words of the note it is. */
export type NoteOf = (
  id: string,
) => { readonly reference: Reference; readonly body: string } | undefined;

export interface KeptFile {
  readonly id: string;
  readonly file: string;
  readonly byteHash: string;
  readonly target: string;
  readonly from: string;
}

const CITE = /\{\{cite:([^{}]*)\}\}/g;
/** Words that go into the text are not read again for placeholders. */
const inert = (text: string) => text.replaceAll("{{", "\\{\\{");

/** The words of a note without its title, which the text around it has no place for. */
const wordsOf = (body: string) => body.replace(/^\s*#\s+.*(?:\n|$)/, "").trim();

/** Words of a file as a quote of Markdown, where its signs are signs; the lines of a program stay as they are. */
function asQuoted(quote: string, code: boolean): string {
  const lines = quote.split(/\r?\n/);
  if (!code)
    return lines
      .map((line) =>
        line
          .trim()
          .replace(/[\\`*_<[\]#|~$&]/g, "\\$&")
          .replace(/^[-+=]/, "\\$&")
          .replace(/^(\d+)([.)])/, "$1\\$2"),
      )
      .filter((line, at, all) => line !== "" || (at > 0 && all[at - 1] !== ""))
      .map((line) => (line === "" ? ">" : `> ${line}`))
      .join("\n");
  const longest = Math.max(2, ...(quote.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return [fence, ...lines, fence].map((line) => `> ${line}`.trimEnd()).join("\n");
}

type Passage = Extract<Reference, { type: "source-passage" }>;
/** What the page of a passage prints as its number: `null` for none of the work, and nothing when it is not known. */
export type PrintedPage = (reference: Passage) => string | null | undefined;

function pageOf(reference: Passage, printedPage: PrintedPage | undefined): string {
  const printed = printedPage?.(reference);
  if (printed === null) return "";
  if (printed !== undefined) return `, p. ${printed}`;
  const page = pdfPageOf(reference.anchor.locator.selectors);
  return page === undefined ? "" : `, p. ${page}`;
}

export function renderReferences(
  template: string,
  options: {
    readonly projectDir: string;
    readonly noteOf: NoteOf;
    readonly printedPage?: PrintedPage;
    table(csv: string, caption: string | undefined): string;
  },
): { readonly text: string; readonly problems: RenderProblem[]; readonly files: KeptFile[] } {
  const problems: RenderProblem[] = [];
  const files: KeptFile[] = [];
  const text = template.replace(CITE, (placeholder, raw: string) => {
    const id = raw.trim();
    if (!isReferenceId(id)) return placeholder;
    const fail = (code: RenderProblem["code"], detail: string) => {
      problems.push({ placeholder, code, detail });
      return placeholder;
    };
    const held = options.noteOf(id);
    if (held === undefined) return fail("entity_unknown", `no reference ${id} in the project`);
    const { reference, body } = held;
    switch (reference.type) {
      case "source-passage": {
        const { source } = reference.anchor.target;
        if (source === undefined) break;
        return `{{cite:${source.split(":").pop()}${pageOf(reference, options.printedPage)}}}`;
      }
      case "figure":
      case "table": {
        const { artifact, hash } = reference.anchor;
        const from = join(options.projectDir, artifact);
        if (!existsSync(from)) return fail("artifact_missing", `${artifact} not found`);
        const bytes = readFileSync(from);
        const actual = contentHash(bytes);
        if (actual !== hash)
          return fail("artifact_drifted", `${artifact} changed since it was kept`);
        const target = `figures/${id}${extname(artifact)}`;
        if (reference.type === "table") {
          if (extname(artifact).toLowerCase() !== ".csv")
            return fail("reference_unrenderable", `${artifact} is not a CSV table`);
          files.push({ id, file: artifact, byteHash: hash, target, from: "" });
          return inert(options.table(bytes.toString("utf8"), reference.title));
        }
        files.push({ id, file: artifact, byteHash: hash, target, from });
        return inert(`![${(reference.title ?? id).replace(/[[\]\\]/g, "\\$&")}](${target})`);
      }
      case "answer": {
        const said = reference.anchor.quote?.exact.trim() ?? "";
        if (said === "") return fail("field_missing", `${id} quotes no words of the answer`);
        return inert(
          `\n\n> ${said.replace(/\s*\n\s*/g, "\n> ")}\n>\n> (An answer of the agent. It is not evidence.)\n\n`,
        );
      }
    }
    const words = wordsOf(body);
    const { quote, code, url } = printedOf(reference) ?? {};
    if (url !== undefined) {
      const address = `<${url.replace(/[<>\s]/g, encodeURIComponent)}>`;
      return inert(words === "" ? address : `${words} (${address})`);
    }
    if (words !== "") return inert(words);
    return quote === undefined
      ? fail("field_missing", `${id} is a note without words`)
      : inert(`\n\n${asQuoted(quote, code === true)}\n\n`);
  });
  return { text, problems, files };
}
