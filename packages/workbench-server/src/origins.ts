/**
 * Where the statements of an answer come from, and what the agent read for it (ADR-0014 decision 6, ADR-0035).
 *
 * The agent marks a paragraph that does not rest on the project with a line of its own, as its instructions say. The marks
 * become `origins`, and what they claim is checked against what the session did: "from the web" holds only for a database
 * that was asked; anything else is the agent's own knowledge, and says so.
 */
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const detailsOf = (result: unknown): Record<string, unknown> =>
  isRecord(result) && isRecord(result.details) ? result.details : {};

/** The databases a call asked: those that answered, or those it named when only the call is known. */
export function databasesOf(tool: string, input: unknown, result?: unknown): string[] {
  if (tool !== "discovery_search") return [];
  const answered = listOf(detailsOf(result).coverage).flatMap((one) =>
    isRecord(one) && typeof one.provider === "string" ? [one.provider] : [],
  );
  const named = isRecord(input) ? listOf(input.providers) : [];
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
    const root = isRecord(input) && typeof input.libraryRoot === "string" ? input.libraryRoot : "";
    const ids = listOf(details.hits).flatMap((hit) =>
      isRecord(hit) && typeof hit.sourceId === "string" ? [hit.sourceId] : [],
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
  return (
    cited !== null &&
    new RegExp(
      `(?<!\\p{L})${escaped(cited[1] ?? "")}(?!\\p{L})(?:\\s+(?:et al\\.?|(?:and|y|&)\\s+[\\p{L}-]+))?[\\s,(]*${cited[2]}(?!\\d)`,
      "iu",
    ).test(answers)
  );
}
