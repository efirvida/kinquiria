/**
 * The first two steps of a review (ADR-0079 decision 5): what the reviewers will read, frozen with its version, and the
 * evidence that is nobody's opinion, prepared from that same reading.
 *
 * A reviewer has no tools, so what is not given here is not read: everything left out is named with its reason. The
 * work under review is given whole or the review does not start; the rest fits as far as the room goes. The evidence
 * only reports what a program of the application knows; what no program checks yet is listed as not checked.
 */

import { extname } from "node:path";
import {
  countQuoteMatches,
  type Evidence,
  type FrozenItem,
  type Reviewer,
  type ReviewSubject,
} from "@kinquiria/core";
import { isCodeFile } from "@kinquiria/formats";
import { type SourceText, sourceTexts } from "@kinquiria/harness";
import { ClaimBook, type ClaimDetail } from "@kinquiria/ledger";
import { type KeyMap, resolveKey } from "./citation-keys.js";
import { type createDocumentService, MAX_READ_BYTES, revisionOf } from "./documents.js";
import { refusal } from "./errors.js";
import type { Notebook } from "./ipynb.js";
import { listValues } from "./kq-values.js";
import type { Methods } from "./methods.js";
import { knownCaseOf, RUN_AGAIN, runsToItsEnd, type ToRun } from "./review-again.js";
import type { ScriptRunRecord } from "./scripts.js";

/** Characters: about 50,000 tokens for the work, 75,000 with its data, code and sources. */
const MAX_SUBJECT = 200_000;
const MAX_MATERIAL = 300_000;
/** What the works of one reviewer's profile may add for that reviewer. */
const MAX_READS = 60_000;
const MAX_RUN_FILES = 20;
export interface FreezeOptions {
  readonly documents: Pick<ReturnType<typeof createDocumentService>, "read">;
  structure(path: string): Promise<Methods["manuscript.structure"]["result"]>;
  lastCleanRun(path: string): ScriptRunRecord | undefined;
  /** The numbers of a manuscript done again, and beside those the project keeps (ADR-0023). */
  numbers(path: string): Promise<readonly NumberFinding[]>;
  /** The kept files that a manuscript names as its figures and tables. */
  keptOf(ids: readonly string[]): readonly string[];
  /** The libraries of the project, in path order; each may keep a ledger. */
  ledgers(): readonly { readonly id: string; readonly root: string }[];
  citable(): {
    readonly keys: KeyMap;
    readonly where: ReadonlyMap<
      string,
      { readonly libraryRoot: string; readonly sourceId: string }
    >;
    readonly labels: ReadonlyMap<string, string>;
  };
}
/** A finding on the numbers of a manuscript, with the words of the text it speaks of. */
interface NumberFinding {
  readonly kind: string;
  readonly values: Readonly<Record<string, string>>;
  readonly passages: readonly { readonly quote: string }[];
}
export interface Frozen {
  readonly title: string;
  /** Without `file`: the caller keeps the texts. */
  readonly items: readonly FrozenItem[];
  readonly texts: ReadonlyMap<string, string>;
  readonly evidence: readonly Evidence[];
  /** What has to be run for the rest of the evidence. */
  readonly toRun: ToRun;
}

interface Part extends Omit<FrozenItem, "id" | "given" | "file"> {
  readonly text?: string;
  /** It is only some of the thing: said although all of the text is given. */
  readonly partial?: boolean;
  /** An older reader made the text, so words that are on the page may not be found in it. */
  readonly older?: boolean;
}
type Fact = Omit<Evidence, "id">;

const hash = (text: string): string => revisionOf(Buffer.from(text, "utf8"));
const joined = (text: unknown): string =>
  Array.isArray(text) ? text.join("") : String(text ?? "");

/** A notebook as a person reads it: the cells in order with what they printed; images are named, not given. */
function notebookText(notebook: Notebook): string {
  return notebook.cells
    .map((cell, index) => {
      const outputs =
        cell.cell_type !== "code"
          ? []
          : cell.outputs.map((output) => {
              if (output.output_type === "stream") return joined(output.text);
              if (output.output_type === "error") return `${output.ename}: ${output.evalue}`;
              const data = output.data as Record<string, unknown>;
              const others = Object.keys(data).filter((type) => type.startsWith("image/"));
              return `${joined(data["text/plain"])}${others.length > 0 ? ` [${others.join(", ")}: not given]` : ""}`;
            });
      const ran = cell.cell_type === "code" ? `, run ${cell.execution_count ?? "never"}` : "";
      return `[cell ${index + 1}, ${cell.cell_type}${ran}]\n${joined(cell.source)}${outputs.length > 0 ? `\n[output]\n${outputs.join("\n")}` : ""}`;
    })
    .join("\n\n");
}

const TO_RUN = "It is run again in a copy of the project, before anyone reads.";

/** Arithmetic that is wrong whatever the author meant; the others are questions, and are given as not settled. */
const WRONG = new Set(["test_differs", "percent_differs", "parts_differ"]);
const ASKED: Readonly<Record<string, (values: Readonly<Record<string, string>>) => string>> = {
  test_differs: ({ reported, again }) =>
    `the text says p ${reported}, and the statistic gives ${again}`,
  percent_differs: ({ part, whole, again, written }) =>
    `${part} of ${whole} is ${again} %, and the text says ${written} %`,
  parts_differ: ({ table, total }) => `the parts of Table ${table} add up to ${total} %`,
  mean_impossible: ({ mean, n }) =>
    `a mean of ${mean} is not possible with n = ${n} if the answers are whole numbers`,
  sizes_differ: ({ abstract, place, number, other }) =>
    `the abstract says ${abstract}, and ${place === "table" ? `Table ${number}` : place === "figure" ? `Figure ${number}` : "the methods"} ${place === "table" || place === "figure" ? "says" : "say"} ${other}`,
};
const MOST_SAID = 8;
const withWords = (said: string, one: NumberFinding): string =>
  one.passages[0] === undefined ? said : `${said} (“${one.passages[0].quote.slice(0, 200)}”)`;

/** What the numbers of a manuscript say: those done again, those typed by hand, and the units beside them. */
export function numberFacts(found: readonly NumberFinding[]): Fact[] {
  const count = (kind: string) => Number(found.find((one) => one.kind === kind)?.values["n"] ?? 0);
  const facts: Fact[] = [];
  const typed = (what: string, how: string, outcome: Fact["outcome"]) =>
    facts.push({ kind: "typed_numbers", what, how, outcome });
  const asked = (wrong: boolean) =>
    found.flatMap((one) => {
      const words = ASKED[one.kind];
      return words === undefined || WRONG.has(one.kind) !== wrong
        ? []
        : [withWords(words(one.values), one)];
    });
  const [bad, open] = [asked(true), asked(false)];
  if (bad.length > 0)
    typed("The arithmetic of the text", `${bad.slice(0, MOST_SAID).join("; ")}.`, "failed");
  const again = count("tests_agree") + count("percents_agree");
  if (again > 0)
    typed(
      "The arithmetic of the text",
      `${again} p-values and percentages were done again and are the ones their statistics and counts give.`,
      "passed",
    );
  if (open.length > 0)
    typed(
      "Numbers of the text to ask about",
      `${open.slice(0, MOST_SAID).join("; ")}.`,
      "not_checked",
    );
  const same = count("typed_same");
  if (same > 0)
    typed(
      "Numbers typed by hand agree with the results",
      `${same} are values of the claims or of the tables that the project keeps.`,
      "passed",
    );
  const alone = count("typed_unlinked");
  if (alone > 0)
    typed(
      "Numbers typed by hand that nothing in the project stands for",
      `${alone} numbers of the text are in no claim and no kept table, so nothing says where they come from.`,
      "not_checked",
    );
  const figures = count("figures_unread");
  if (figures > 0)
    typed(
      "Numbers of the text and of the figures",
      "What a figure shows is not read, so it was not compared with the text.",
      "not_checked",
    );
  const units = found.filter((one) => one.kind === "unit_differs");
  const unit = (how: string, outcome: Fact["outcome"]) =>
    facts.push({ kind: "units", what: "The units agree with those of the tables", how, outcome });
  if (units.length > 0)
    unit(
      `${units
        .slice(0, MOST_SAID)
        .map((one) =>
          withWords(
            `${one.values["value"]} is in ${one.values["unit"]}, and the text says ${one.values["said"]}`,
            one,
          ),
        )
        .join("; ")}.`,
      "failed",
    );
  else if (count("units_same") > 0)
    unit(`${count("units_same")} numbers have in the text the unit their table gives.`, "passed");
  else unit("No number of the text comes from a kept table that gives its unit.", "not_checked");
  return facts;
}

export async function freezeSubject(
  options: FreezeOptions,
  subject: Pick<ReviewSubject, "kind" | "id">,
  files: readonly string[],
  reviewers: readonly Reviewer[],
  knownCase?: string,
): Promise<Frozen> {
  const facts: Fact[] = [];
  /** Kept files, and calculations, that have to come out again. */
  const kept = new Set<string>();
  const analyses: string[] = [];
  const { keys, where, labels } = options.citable();

  /** A file of the project as text. A file that is not there is said when it is the subject and listed otherwise. */
  const readFile = async (
    path: string,
    role: FrozenItem["role"],
  ): Promise<Part & { notebook?: Notebook }> => {
    const read = await options.documents.read({ path, maxBytes: MAX_READ_BYTES });
    const base = { role, title: read.path, revision: read.revision };
    if (read.format === "ipynb" && read.content !== undefined) {
      const notebook = (read.content as { json: Notebook }).json;
      return { ...base, text: notebookText(notebook), notebook };
    }
    const text =
      read.format === "canvas"
        ? undefined
        : (read.content as { readonly text?: string } | undefined)?.text;
    return text === undefined
      ? { ...base, reason: "It is not a text that can be given to a reviewer." }
      : { ...base, text };
  };
  const other = async (path: string): Promise<Part> => {
    const role = isCodeFile(path) ? "code" : "data";
    try {
      const { notebook: _notebook, ...part } = await readFile(path, role);
      return part;
    } catch {
      return { role, title: path, revision: "absent", reason: "It is not in the project now." };
    }
  };
  /** Works of the libraries, each library read once. `abstracts`: only what the abstract says, for a long list. */
  const readSources = async (
    refs: readonly string[],
    given: { readonly only?: readonly string[]; readonly abstracts?: boolean } = {},
  ): Promise<Map<string, Part>> => {
    const byRoot = new Map<string, string[]>();
    for (const ref of refs) {
      const place = where.get(ref);
      if (place !== undefined)
        byRoot.set(place.libraryRoot, [...(byRoot.get(place.libraryRoot) ?? []), place.sourceId]);
    }
    const texts = new Map<string, Map<string, SourceText>>();
    for (const [root, ids] of byRoot)
      texts.set(root, await sourceTexts(root, ids, given.abstracts ? { abstracts: true } : {}));
    return new Map(
      refs.map((ref): [string, Part] => {
        const place = where.get(ref);
        const found =
          place === undefined ? undefined : texts.get(place.libraryRoot)?.get(place.sourceId);
        const base = {
          role: "source" as const,
          title: `${labels.get(ref) ?? "Work"} (${ref})`,
          ...(given.only === undefined ? {} : { only: given.only }),
        };
        if (found === undefined)
          return [
            ref,
            {
              ...base,
              revision: "absent",
              reason:
                place === undefined
                  ? "It is not in a library of the project."
                  : given.abstracts
                    ? "The library holds no abstract of it."
                    : "The library holds no text of it.",
            },
          ];
        return [
          ref,
          {
            ...base,
            revision: found.textHash,
            text: found.text,
            ...(found.older ? { older: true } : {}),
            ...(found.abstractOnly
              ? {
                  partial: true,
                  reason: given.abstracts
                    ? "Only its abstract is given."
                    : "The library holds only its abstract.",
                }
              : {}),
          },
        ];
      }),
    );
  };

  /** Whether this version of a script ran whole and from clean, as the project's record says. */
  const execution = (path: string, revision: string): ScriptRunRecord | undefined => {
    if (extname(path).toLowerCase() !== ".py") return undefined;
    const run = options.lastCleanRun(path);
    const same = run?.source === revision;
    facts.push({
      kind: "execution",
      what: runsToItsEnd(path),
      how: !same
        ? "This version has not been run whole in a clean session, so nothing says that it runs."
        : `The project's record of runs: this version, whole, in a clean session, on ${run.at.slice(0, 10)} (${run.status}).`,
      outcome:
        !same || run.status === "cancelled"
          ? "not_checked"
          : run.status === "ok"
            ? "passed"
            : "failed",
    });
    return run;
  };

  const claimParts = async (): Promise<{ title: string; parts: Part[] }> => {
    let found: { library: string; root: string; book: ClaimBook; claim: ClaimDetail } | undefined;
    for (const { id: library, root } of options.ledgers()) {
      const book = await ClaimBook.open(root);
      const claim = await book?.claim(subject.id);
      if (book === undefined || claim === undefined) continue;
      found = { library, root, book, claim };
      break;
    }
    if (found === undefined) throw refusal("not_found", "no claim {id}", { id: subject.id });
    const { library, book, claim } = found;
    const text = [
      `Claim ${claim.id}${claim.status === "draft" ? " (draft)" : ""}: ${claim.text}`,
      ...(claim.scope === undefined ? [] : [`Scope: ${claim.scope}`]),
      ...(claim.falseIf === undefined ? [] : [`It would be false if: ${claim.falseIf}`]),
      "",
      claim.evidence.length === 0 ? "The claim has no evidence recorded." : "Evidence recorded:",
      ...claim.evidence.map(
        (line) =>
          `- ${line.id}: ${line.relation} · ${line.target.kind} ${line.target.id}${line.target.title === undefined ? "" : ` “${line.target.title}”`}${line.page === undefined ? "" : `, page ${line.page}`}${line.quote === undefined ? "" : `: “${line.quote}”`}`,
      ),
    ].join("\n");
    const revision = book.revisionOf("claim", claim.id);
    const parts: Part[] = [
      {
        role: "subject",
        title: claim.id,
        revision: revision ?? hash(text),
        text,
        ...(revision === undefined || claim.status === "draft"
          ? {}
          : { entity: { kind: "claim" as const, id: claim.id, revision } }),
      },
    ];
    const onSources = claim.evidence.filter((line) => line.target.kind === "source");
    const refOf = (sourceId: string) => `${library}:${sourceId}`;
    const sources = await readSources([...new Set(onSources.map((one) => refOf(one.target.id)))]);
    for (const line of onSources) {
      const ref = refOf(line.target.id);
      const source = sources.get(ref) as Part;
      const admitted = book.revisionOf("source", line.target.id);
      if (admitted !== undefined)
        sources.set(ref, {
          ...source,
          entity: { kind: "source", id: line.target.id, revision: admitted },
        });
      if (line.quote !== undefined) {
        const whole = source.text !== undefined && source.partial !== true && !source.older;
        const there = source.text !== undefined && countQuoteMatches(source.text, line.quote) > 0;
        facts.push({
          kind: "quotation",
          what: `The quotation of ${line.id} is in ${line.target.title ?? line.target.id}`,
          how: there
            ? "Found in the text that the library holds."
            : whole
              ? "Not found in the text that the library holds."
              : source.older
                ? "Not found in the text that the library holds, which an older version read from the PDF: it may have other signs than the page."
                : "The library holds no full text to look in.",
          outcome: there ? "passed" : whole ? "failed" : "not_checked",
        });
      }
      const { outcome, reason } = line.validity;
      facts.push({
        kind: "locator",
        what: `${line.id} points at the place it says`,
        how:
          outcome === "not_run"
            ? "No check of the place is recorded for this version."
            : `The ledger's check of the place: ${reason ?? outcome}`,
        outcome: outcome === "pass" ? "passed" : outcome === "fail" ? "failed" : "not_checked",
      });
    }
    for (const { target } of claim.evidence)
      if (target.file !== undefined && target.proof === undefined) kept.add(target.file);
    const reproduced = claim.checks.find(
      (check) => check.current && check.dimension === "execution-reproduction",
    );
    facts.push({
      kind: "reproduction",
      what: RUN_AGAIN,
      how:
        reproduced === undefined
          ? kept.size > 0
            ? TO_RUN
            : "The claim rests on no result that an analysis of the project made, and no reproduction is recorded for this version."
          : `Recorded in the ledger by ${reproduced.by}: ${reproduced.reason}`,
      outcome:
        reproduced?.outcome === "pass"
          ? "passed"
          : reproduced?.outcome === "fail"
            ? "failed"
            : "not_checked",
    });
    return { title: claim.text, parts: [...parts, ...sources.values()] };
  };

  const manuscriptParts = async (): Promise<{ title: string; parts: Part[] }> => {
    const { root, files: texts, outline, uses } = await options.structure(subject.id);
    const parts: Part[] = [];
    for (const file of texts) parts.push(await readFile(file, "subject"));
    const missing: string[] = [];
    const cited = new Set<string>();
    for (const { argument } of uses.filter(({ macro }) => macro === "cite" || macro === "kqcite")) {
      const ref = where.has(argument) ? argument : resolveKey(keys, argument);
      if (ref === undefined) missing.push(argument);
      else cited.add(ref);
    }
    if (cited.size > 0)
      facts.push({
        kind: "citation",
        what: `${cited.size} of the works cited are in the project's library`,
        how: "The keys of the citations, looked up in the library.",
        outcome: "passed",
      });
    if (missing.length > 0)
      facts.push({
        kind: "citation",
        what: `Works cited that nobody looked up: ${[...new Set(missing)].slice(0, 20).join(", ")}`,
        how: "They are not in a library of the project; the manuscript's own list may hold them.",
        outcome: "not_checked",
      });
    const names = new Set(
      uses.filter(({ macro }) => macro === "kqvalue").map((one) => one.argument),
    );
    const ownFiles = new Set<string>();
    if (names.size > 0) {
      const values = new Map(
        (await listValues(() => options.ledgers().map((one) => one.root))).map((one) => [
          `${one.entity}/${one.field}`,
          one,
        ]),
      );
      for (const name of names) {
        const file = values.get(name)?.own?.file;
        if (file !== undefined) ownFiles.add(file);
      }
      const bad = [...names].filter((name) => values.get(name)?.ok !== true);
      if (names.size > bad.length)
        facts.push({
          kind: "value",
          what: `${names.size - bad.length} values in the text are the ones of the ledger`,
          how: "They are written from the ledger, at their admitted version.",
          outcome: "passed",
        });
      for (const name of bad)
        facts.push({
          kind: "value",
          what: `The value ${name} is in the ledger`,
          how: values.get(name)?.reason ?? "The ledger has no such value.",
          outcome: "failed",
        });
    }
    facts.push(...numberFacts(await options.numbers(root)));
    for (const path of options.keptOf(
      uses
        .filter(({ macro }) => macro === "kqfigure" || macro === "kqtable")
        .map((one) => one.argument),
    ))
      kept.add(path);
    for (const file of ownFiles) kept.add(file);
    if (kept.size > 0)
      facts.push({ kind: "reproduction", what: RUN_AGAIN, how: TO_RUN, outcome: "not_checked" });
    // Every work cited, by its abstract; a reviewer who needs one whole has it in their profile.
    parts.push(...(await readSources([...cited], { abstracts: true })).values());
    return { title: outline.find((one) => one.level === 0)?.title || root, parts };
  };

  const fileParts = async (): Promise<{ title: string; parts: Part[] }> => {
    const { notebook, ...own } = await readFile(subject.id, "subject");
    const parts: Part[] = [own];
    if (subject.kind === "calculation") {
      if (notebook !== undefined) {
        const broken = notebook.cells.flatMap((cell, index) =>
          cell.cell_type === "code" && cell.outputs.some((one) => one.output_type === "error")
            ? [index + 1]
            : [],
        );
        facts.push({
          kind: "execution",
          what: runsToItsEnd(own.title),
          how:
            broken.length > 0
              ? `The saved result of ${broken.length === 1 ? "cell" : "cells"} ${broken.join(", ")} is an error.`
              : "No cell shows an error, but nothing says that the cells were run in order from clean.",
          outcome: broken.length > 0 ? "failed" : "not_checked",
        });
      }
      const run = execution(own.title, own.revision);
      for (const { path } of (run?.files?.entries ?? []).slice(0, MAX_RUN_FILES))
        if (path !== own.title && !files.includes(path)) parts.push(await other(path));
      const runs = [".py", ".ipynb"].includes(extname(own.title).toLowerCase());
      if (runs) analyses.push(own.title);
      facts.push({
        kind: "reproduction",
        what: RUN_AGAIN,
        how: runs ? TO_RUN : "Only Python scripts and notebooks are run again.",
        outcome: "not_checked",
      });
    }
    return { title: own.title, parts };
  };

  const { title, parts } =
    subject.kind === "claim"
      ? await claimParts()
      : subject.kind === "manuscript"
        ? await manuscriptParts()
        : await fileParts();
  for (const path of new Set(files)) {
    if (parts.some((part) => part.title === path)) continue;
    const part = await other(path);
    if (part.role === "code" && part.text !== undefined) execution(part.title, part.revision);
    parts.push(part);
  }
  if (knownCase !== undefined && !parts.some((part) => part.title === knownCase))
    parts.push(await other(knownCase));
  if (subject.kind === "claim" || subject.kind === "calculation")
    facts.push(
      knownCase === undefined
        ? {
            kind: "known_case",
            what: "The calculation gives the known result of a known case",
            how: "The author named no script or notebook that repeats a case whose result is known.",
            outcome: "not_checked",
          }
        : {
            kind: "known_case",
            what: knownCaseOf(knownCase),
            how: TO_RUN,
            outcome: "not_checked",
          },
    );
  if (subject.kind !== "manuscript")
    facts.push({
      kind: "units",
      what: "The units agree",
      how: "Units are compared between the text of a manuscript and the tables that the project keeps; this is not a manuscript.",
      outcome: "not_checked",
    });

  // ---- what fits -------------------------------------------------------------------------------------------
  const own = parts.filter((part) => part.role === "subject");
  const size = own.reduce((total, part) => total + (part.text?.length ?? 0), 0);
  if (own.some((part) => part.text === undefined) || size === 0)
    throw refusal("rejected", "What is to be reviewed has no text that a reviewer can read.");
  if (size > MAX_SUBJECT)
    throw refusal(
      "rejected",
      "What is to be reviewed is too long to be read whole ({size} characters, at most {most}). Review a part of it.",
      { size, most: MAX_SUBJECT },
    );
  const order = ["subject", "data", "code", "source"];
  const items: FrozenItem[] = [];
  const texts = new Map<string, string>();
  const place = (part: Part, room: number): number => {
    const { text, partial, older: _older, reason, ...rest } = part;
    const id = `i${items.length + 1}`;
    const given = text === undefined || room <= 0 ? "" : text.slice(0, room);
    const cut = text !== undefined && given.length < text.length;
    items.push({
      ...rest,
      id,
      given: given === "" ? "not" : cut || partial ? "part" : "whole",
      ...(given === ""
        ? { reason: reason ?? (text === "" ? "It is empty." : "There was no room for it.") }
        : cut
          ? { reason: `Only its first ${given.length} characters fit.` }
          : reason === undefined
            ? {}
            : { reason }),
    });
    if (given !== "") texts.set(id, given);
    return given.length;
  };
  let used = 0;
  for (const part of [...parts].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role)))
    used += place(part, MAX_MATERIAL - used);
  for (const reviewer of reviewers) {
    let room = MAX_READS;
    for (const read of (await readSources(reviewer.reads, { only: [reviewer.id] })).values()) {
      if (items.some((item) => item.title === read.title && item.given === "whole" && !item.only))
        continue;
      // Two reviewers who read the same text read one item.
      const same = items.findIndex(
        (item) =>
          item.only !== undefined &&
          item.title === read.title &&
          item.revision === read.revision &&
          (item.given === "not" || (texts.get(item.id)?.length ?? 0) <= room),
      );
      const before = items[same];
      if (before?.only !== undefined) {
        items[same] = { ...before, only: [...before.only, reviewer.id] };
        room -= texts.get(before.id)?.length ?? 0;
      } else room -= place(read, room);
    }
  }
  return {
    title,
    items,
    texts,
    evidence: facts.map((fact, index) => ({ id: `e${index + 1}`, ...fact })),
    toRun: {
      analyses,
      kept: [...kept],
      ...(knownCase === undefined ? {} : { knownCase }),
    },
  };
}
