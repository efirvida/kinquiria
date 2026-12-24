/**
 * How a Markdown manuscript renders the references of the project (ADR-0063 decision 4): `{{cite:R-xxxxxxxx}}` by the
 * type of the reference. A passage is a citation of its source with the page; a figure and a table are the kept file, only
 * while its bytes are those that were kept; a note is its own words; an answer is quoted, and said to be the agent's.
 * The other types have no rendering decided, so they are a problem by name and never a guess.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { FRAGMENT_SPEC, isReferenceId, type Reference } from "@kinquiria/core";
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

function pageOf(reference: Extract<Reference, { type: "source-passage" }>): string {
  for (const one of reference.anchor.locator.selectors) {
    if (one.type !== "FragmentSelector" || one.conformsTo !== FRAGMENT_SPEC.pdf) continue;
    const page = /(?:^|&)page=([1-9]\d*)(?:&|$)/.exec(one.value)?.[1];
    if (page !== undefined) return `, p. ${page}`;
  }
  return "";
}

export function renderReferences(
  template: string,
  options: {
    readonly projectDir: string;
    readonly noteOf: NoteOf;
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
        return source === undefined
          ? fail("reference_unrenderable", `${id} is a passage of a project file, not of a source`)
          : `{{cite:${source.split(":").pop()}${pageOf(reference)}}}`;
      }
      case "figure":
      case "table": {
        const { artifact, hash } = reference.anchor;
        const from = join(options.projectDir, artifact);
        if (!existsSync(from)) return fail("artifact_missing", `${artifact} not found`);
        const bytes = readFileSync(from);
        const actual = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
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
      case "note": {
        const words = wordsOf(body);
        return words === "" ? fail("field_missing", `${id} is a note without words`) : inert(words);
      }
      case "answer": {
        const said = reference.anchor.quote?.exact.trim() ?? "";
        if (said === "") return fail("field_missing", `${id} quotes no words of the answer`);
        return inert(
          `\n\n> ${said.replace(/\s*\n\s*/g, "\n> ")}\n>\n> (An answer of the agent. It is not evidence.)\n\n`,
        );
      }
      default:
        return fail(
          "reference_unrenderable",
          `${id} is a ${reference.type}: how a manuscript shows one is not decided`,
        );
    }
  });
  return { text, problems, files };
}
