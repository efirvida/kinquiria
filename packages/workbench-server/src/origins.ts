/**
 * Where the statements of an answer come from, and what the agent read for it (ADR-0014 decision 6, ADR-0035).
 *
 * The agent marks a paragraph that does not rest on the project with a line of its own, as its instructions say. The marks
 * become `origins`, and what they claim is checked against what the session did: "from the web" holds only for a database
 * that was asked; anything else is the agent's own knowledge, and says so.
 */
import { isPlainObject } from "@kinquiria/core/guards";
import type { AgentItem } from "./methods.js";

export type Origin = NonNullable<Extract<AgentItem, { kind: "agent_text" }>["origins"]>[number];
/** A passage's source, a note or a claim whose content the agent was given. */
export interface ReadItem {
  readonly id: string;
  readonly label: string;
  readonly kind: "source" | "note" | "claim";
}

const MARK =
  /^[ \t]*\{\{(web|own knowledge|not found|not read)(?::[ \t]*([^{}\n]{1,200}?))?[ \t]*\}\}[ \t]*$/i;
/** The same, at the end of the paragraph it is about. */
const TAIL = /\s*(\{\{(?:web|own knowledge|not found|not read)(?::[^{}\n]{1,200})?\}\})[ \t]*$/i;
const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The text without its marks, and where each stood in it. `asked`: the databases this session searched. */
export function readOrigins(
  raw: string,
  asked: ReadonlySet<string>,
): { text: string; origins: Origin[] } {
  const origins: Origin[] = [];
  let text = "";
  const lines = raw.split("\n").flatMap((line) => {
    const tail = TAIL.exec(line);
    return tail === null || MARK.test(line) ? [line] : [line.slice(0, tail.index), tail[1] ?? ""];
  });
  // A mark that is still being written is not shown.
  const last = lines.at(-1) ?? "";
  const open = last.lastIndexOf("{{");
  if (open >= 0 && !last.includes("}}", open)) lines[lines.length - 1] = last.slice(0, open);
  for (const line of lines) {
    const mark = MARK.exec(line);
    if (mark === null) {
      text += `${line}\n`;
      continue;
    }
    const at = text.trimEnd().length;
    const kind = (mark[1] ?? "").toLowerCase();
    const name = mark[2]?.trim() ?? "";
    if (kind === "web" && name !== "" && asked.has(plain(name)))
      origins.push({ at, from: "web", name });
    else if (kind === "web" || kind === "own knowledge") origins.push({ at, from: "own" });
    else if (name !== "")
      origins.push({ at, from: kind === "not found" ? "missing" : "unread", name });
  }
  return { text: text.slice(0, -1), origins };
}

const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const detailsOf = (result: unknown): Record<string, unknown> =>
  isPlainObject(result) && isPlainObject(result.details) ? result.details : {};

/** The databases a call asked: those that answered, or those it named when only the call is known. */
export function databasesOf(tool: string, input: unknown, result?: unknown): string[] {
  if (tool !== "discovery_search") return [];
  const answered = listOf(detailsOf(result).coverage).flatMap((one) =>
    isPlainObject(one) && typeof one.provider === "string" ? [one.provider] : [],
  );
  const named = isPlainObject(input) ? listOf(input.providers) : [];
  return [...answered, ...named.filter((one): one is string => typeof one === "string")].map(plain);
}

/** What a call gave the agent to read. A search that lists titles gives nothing to read. */
export function readBy(
  tool: string,
  input: unknown,
  result: unknown,
  /** The name of a source as a person says it, "Okonkwo 2019". */
  sourceName: (libraryRoot: string, sourceId: string) => string | undefined,
): ReadItem[] {
  const details = detailsOf(result);
  if (tool === "library_retrieve" || tool === "library_read") {
    const root =
      isPlainObject(input) && typeof input.libraryRoot === "string" ? input.libraryRoot : "";
    const ids = listOf(details.hits).flatMap((hit) =>
      isPlainObject(hit) && typeof hit.sourceId === "string" ? [hit.sourceId] : [],
    );
    return [...new Set(ids)].map((id) => ({
      id,
      label: sourceName(root, id) ?? id,
      kind: "source",
    }));
  }
  if (tool === "ledger_claims")
    return typeof details.id === "string"
      ? [{ id: details.id, label: details.id, kind: "claim" }]
      : [];
  if (tool === "workspace_read") {
    const { id, kind, title } = details;
    if (typeof id !== "string") return [];
    if (kind === "claim") return [{ id, label: id, kind }];
    if (kind === "note") return [{ id, label: typeof title === "string" ? title : id, kind }];
  }
  return [];
}

/** Whether the answers name what was read: a claim or a source by its id, a note by its title, a source as people cite it. */
export function citedIn(item: ReadItem, answers: string): boolean {
  const escaped = (words: string) => words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const whole = (words: string) =>
    new RegExp(`(?<![\\p{L}\\p{N}-])${escaped(words)}(?![\\p{L}\\p{N}-])`, "iu").test(answers);
  if (whole(item.id) || (item.kind === "note" && whole(item.label))) return true;
  // "Okonkwo et al. 2019", "Okonkwo and Reyes (2019)".
  const cited =
    item.kind === "source" ? /^(.+?)[ ,]+(?:et al\.? )?(\d{4})$/.exec(item.label) : null;
  if (cited === null) return false;
  const [, name = "", year = ""] = cited;
  // "West, Brown and Enquist (1997)", "West, G. B., Brown, J. H., & Enquist, B. J. (1997)": names begin with a capital.
  const several = new RegExp(
    `(?<!\\p{L})${escaped(name)}(?:,?\\s+\\p{Lu}[\\p{L}.’'-]*){1,20},?\\s+(?:(?:and|y|&)\\s+\\p{Lu}[\\p{L}’'-]*(?:,(?:\\s\\p{Lu}\\.)+)?|et al\\.?)[\\s,(]*${year}(?!\\d)`,
    "u",
  );
  return (
    several.test(answers) ||
    new RegExp(
      `(?<!\\p{L})${escaped(name)}(?!\\p{L})(?:\\s+(?:et al\\.?|(?:and|y|&)\\s+[\\p{L}-]+))?[\\s,(]*${year}(?!\\d)`,
      "iu",
    ).test(answers)
  );
}

/** What only lists what there is, by its title: who reads the list has not read what it names. */
const LISTS: ReadonlySet<string> = new Set([
  "library_sources",
  "library_candidates",
  "workspace_search",
  "workspace_neighbors",
]);
/** How much of what the calls returned is kept to look for a name in: the last of it. */
const MAX_HEARD = 2_000_000;

/** What the session was given, with what this call returned: a name that is there was not said from memory. */
export function hearing(heard: string, tool: string, result: unknown): string {
  if (LISTS.has(tool)) return heard;
  // A line that ends is written `\n` in it, and its letter would be read as part of the name that begins the next one.
  const said = (JSON.stringify(result) ?? "").replaceAll(/\\+[nrt]/g, " ");
  return `${heard}\n${said}`.slice(-MAX_HEARD);
}

/** Words of a person as long as these can bring a passage with them; shorter ones only say its name. */
const BRINGS_A_PASSAGE = 400;

/**
 * What a message gives the agent to read. Asking what a work says is not giving it: the answer would come from memory.
 * `sent` is what the agent got, with what the application put beside the person's words.
 */
export function givenBy(words: string, sent: string = words): string {
  return words === "" || words.length >= BRINGS_A_PASSAGE ? sent : sent.replaceAll(words, " ");
}

/** At most these are named under an answer. */
const MAX_NAMED = 5;

/**
 * The mark of an answer that names sources of the project nobody gave the agent to read (ADR-0014, amendment of
 * 2026-12-10). A source is let pass when the agent read it, or its name was in what it was given: by the person with a passage, or by a
 * tool that says more than a list of titles.
 */
export function namedUnread(
  answer: { readonly text: string; readonly origins?: readonly Origin[] | undefined },
  known: readonly { readonly id: string; readonly ref: string; readonly label: string }[],
  given: { readonly read: readonly string[]; readonly heard: string },
): Origin | undefined {
  const said = (answer.origins ?? []).map(({ name }) => name ?? "").join("\n");
  const unread = known
    .map(({ id, ref, label }) => ({ id, ref, label, kind: "source" as const }))
    .filter(
      (one) =>
        citedIn(one, answer.text) &&
        !given.read.includes(one.label) &&
        !given.read.includes(one.id) &&
        !citedIn(one, said) &&
        !citedIn(one, given.heard),
    );
  // The first that has each name: the text does not say which of two it means.
  const once = [...new Map(unread.toReversed().map((one) => [one.label, one])).values()].reverse();
  if (once.length === 0) return undefined;
  const shown = once.slice(0, MAX_NAMED);
  return {
    at: answer.text.trimEnd().length,
    from: "unread",
    name: shown.map(({ label }) => label).join(", ") + (once.length > MAX_NAMED ? "…" : ""),
    sources: shown.map(({ ref, label }) => ({ ref, name: label })),
  };
}
