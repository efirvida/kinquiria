/**
 * The two things about a note's tag that wait for a person (ADR-0030 decisions 3, 4 and 9).
 *
 * - A tag the agent suggests for a note: a line in the project's `proposals/note-tags.jsonl`, bound to the words of the
 *   note the agent read. The note is not touched; when its words change, the suggestion no longer asks anything.
 * - A free tag a person offers as a keyword: a line in `<library root>/vocabulary/tag-proposals.jsonl`. It becomes a
 *   keyword of that library only when a person accepts it in the review queue.
 *
 * Both files are append-only: what was decided is folded from the lines, and what was rejected is not asked again.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { layoutPath, layoutRelative } from "@kinquiria/core";
import { readTagsField, tagKey, tagLabel, tagsProblem } from "@kinquiria/library";
import { normalizeKeyword } from "@kinquiria/library/keywords";
import { workspacePath } from "./pdf.js";

export const TAG_PROPOSALS_FILE = "vocabulary/tag-proposals.jsonl";
/** Project-relative: the tags the agent suggested for the project's notes. */
export const NOTE_SUGGESTIONS_FILE = `${layoutRelative("proposals")}/note-tags.jsonl`;
/** The most tags one call may suggest for a note. */
export const MAX_SUGGESTED_TAGS = 5;

type State = "pending" | "accepted" | "rejected";
interface Decision {
  readonly state: State;
  readonly decidedBy?: string;
  readonly decidedTs?: string;
}
type Line<Facts> =
  | (Facts & { readonly id: string; readonly type: "proposed" })
  | {
      readonly type: "decided";
      readonly id: string;
      readonly state: Exclude<State, "pending">;
      readonly by: string;
      readonly ts: string;
    }
  /** The person undid the decision: it waits again. */
  | { readonly type: "reopened"; readonly id: string; readonly by: string; readonly ts: string };

/** An append-only list of questions, each with what a person decided. */
function questions<Facts extends object>(path: string, prefix: string) {
  const lines = (): Line<Facts>[] =>
    existsSync(path)
      ? readFileSync(path, "utf8")
          .split("\n")
          .filter((line) => line.trim() !== "")
          .map((line) => JSON.parse(line) as Line<Facts>) // Corrupt storage must never read as empty.
      : [];
  const append = (line: Line<Facts>) => {
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, `${JSON.stringify(line)}\n`, { mode: 0o600 });
  };
  const list = (): (Facts & Decision & { readonly id: string })[] => {
    const held = new Map<string, Facts & Decision & { readonly id: string }>();
    for (const line of lines()) {
      if (line.type === "proposed") {
        const { type: _, ...facts } = line;
        held.set(line.id, { ...(facts as unknown as Facts), id: line.id, state: "pending" });
        continue;
      }
      const target = held.get(line.id);
      if (target === undefined) continue;
      const { decidedBy: _by, decidedTs: _ts, ...waiting } = target;
      held.set(
        line.id,
        line.type === "reopened"
          ? ({ ...waiting, state: "pending" } as typeof target)
          : { ...target, state: line.state, decidedBy: line.by, decidedTs: line.ts },
      );
    }
    return [...held.values()];
  };
  return {
    list,
    propose(facts: Facts): string {
      const id = `${prefix}-${String(list().length + 1).padStart(4, "0")}`;
      append({ ...facts, id, type: "proposed" });
      return id;
    },
    decide(id: string, state: Exclude<State, "pending">, by: string, ts: string) {
      const held = list().find((one) => one.id === id);
      if (held === undefined) throw new Error(`${id} does not exist`);
      if (held.state !== "pending") throw new Error(`${id} is already ${held.state}`);
      append({ type: "decided", id, state, by, ts });
      return held;
    },
    reopen(id: string, by: string, ts: string) {
      const held = list().find((one) => one.id === id);
      if (held === undefined) throw new Error(`${id} does not exist`);
      if (held.state === "pending") throw new Error(`${id} has no decision to undo`);
      append({ type: "reopened", id, by, ts });
      return held;
    },
  };
}

// ---- a free tag offered as a keyword of a library ----

export interface TagProposalFacts {
  /** The tag as the person wrote it, and its normal form: what the keyword would be. */
  readonly label: string;
  readonly form: string;
  readonly proposedBy: string;
  readonly ts: string;
}
export type TagProposal = TagProposalFacts & Decision & { readonly id: string };

/** The tags offered as keywords of the library at `root`. */
export function tagProposals(root: string) {
  const held = questions<TagProposalFacts>(workspacePath(root, TAG_PROPOSALS_FILE), "TK");
  return {
    ...held,
    /** Offers a tag; one that was offered before is asked again only when a person offers it again. */
    offer(input: { label: string; by: string; ts: string }): TagProposal {
      const form = normalizeKeyword(input.label);
      if (form === "") throw new Error("label: the tag has no letters or digits");
      const before = held.list().find((one) => one.form === form);
      if (before !== undefined && before.state !== "pending")
        held.reopen(before.id, input.by, input.ts);
      const id =
        before?.id ??
        held.propose({ label: input.label, form, proposedBy: input.by, ts: input.ts });
      return held.list().find((one) => one.id === id) as TagProposal;
    },
  };
}

// ---- a tag the agent suggests for a note ----

export interface SuggestedTagFacts {
  /** The file name of the note in the project's notes folder, and the fingerprint of its words when it was read. */
  readonly note: string;
  readonly words: string;
  readonly label: string;
  readonly reason?: string;
  readonly model: string;
  readonly ts: string;
}
export type SuggestedTag = SuggestedTagFacts & Decision & { readonly id: string };

/** The fingerprint of a note's words: its text without the front matter, which holds the tags. */
export const noteWords = (text: string): string =>
  `sha256:${createHash("sha256")
    .update(
      text
        .replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .digest("hex")}`;

export const suggestedTags = (workspace: string) =>
  questions<SuggestedTagFacts>(workspacePath(workspace, NOTE_SUGGESTIONS_FILE), "NT");

/** The tags of a note's front matter, in words. */
const tagsIn = (text: string): string[] =>
  readTagsField(/^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "").map(tagLabel);

/**
 * Records the tags the agent suggests for a note. Nothing is written in the note. A tag the note has, one that waits and
 * one a person rejected for it are refused, each with its reason.
 */
export function suggestNoteTags(
  workspace: string,
  input: {
    /** `note:<name>`, as `workspace_search` gives it, or the name of its file. */
    readonly note: string;
    readonly tags: readonly { readonly label: string; readonly reason?: string }[];
    readonly model: string;
    readonly ts: string;
  },
): {
  readonly suggested: readonly { readonly id: string; readonly label: string }[];
  readonly refused: readonly { readonly label: string; readonly reason: string }[];
} {
  if (input.model.trim() === "") throw new Error("model: an agent suggestion names its model");
  if (input.tags.length > MAX_SUGGESTED_TAGS)
    throw new Error(`tags: at most ${MAX_SUGGESTED_TAGS} at once`);
  const name = `${input.note.replace(/^note:/, "").replace(/\.md$/i, "")}.md`;
  if (/[\\/]/.test(name)) throw new Error("note: not a note of this project");
  const file = layoutPath(workspacePath(workspace, "."), "notes", name);
  if (!existsSync(file)) throw new Error(`note: ${input.note} is not a note of this project`);
  const text = readFileSync(file, "utf8");
  const log = suggestedTags(workspace);
  const taken = new Set([
    ...tagsIn(text).map(tagKey),
    ...log
      .list()
      .filter((one) => one.note === name && one.state !== "accepted")
      .filter((one) => one.state === "rejected" || one.words === noteWords(text))
      .map((one) => tagKey(one.label)),
  ]);
  const suggested: { id: string; label: string }[] = [];
  const refused: { label: string; reason: string }[] = [];
  for (const tag of input.tags) {
    const label = tag.label.replace(/\s+/g, " ").trim();
    const problem =
      label === ""
        ? "a tag has words"
        : /[[\]|,;]/.test(label)
          ? "a tag has no brackets, bars, commas or semicolons"
          : (tagsProblem([label]) ??
            (taken.has(tagKey(label))
              ? "the note has it, it waits already, or a person rejected it"
              : undefined));
    if (problem !== undefined) {
      refused.push({ label, reason: problem });
      continue;
    }
    taken.add(tagKey(label));
    const reason = (tag.reason ?? "").replace(/\s+/g, " ").trim();
    const id = log.propose({
      note: name,
      words: noteWords(text),
      label,
      ...(reason === "" ? {} : { reason: reason.slice(0, 300) }),
      model: input.model,
      ts: input.ts,
    });
    suggested.push({ id, label });
  }
  return { suggested, refused };
}
