/**
 * What a person names with "@" in a message (ADR-0014 decision 2): each item is read when the message is sent, and the agent gets
 * its text and the revision that was read, under a cap for each item and for the message.
 */
import { basename } from "node:path";
import { contentHash } from "@kinquiria/core/content-hash";
import { dataMarks } from "./attachments.js";
import type { Methods } from "./methods.js";
import type { ReadItem } from "./origins.js";

export const MENTION_LIMITS = { itemChars: 8_000, messageChars: 32_000 } as const;

type Mention = NonNullable<Methods["agent.prompt"]["params"]["mentions"]>[number];
type Result<M extends keyof Methods> = Methods[M]["result"];

export interface MentionedItem {
  readonly revision: string;
  /** Absent when it is not text, or is better read with its own tool. */
  readonly text?: string;
}

/** A claim as the agent reads it: the sentence, what it rests on, and what speaks against it or was never looked for. */
export function claimFacts(claim: Result<"ledger.claim">): Record<string, unknown> {
  const { text, scope, status, states, evidence, findingList, falseIf, searches, plan } = claim;
  return {
    text,
    scope,
    status,
    wouldBeFalseIf: falseIf,
    studyPlan: plan,
    lookedForEvidenceAgainst: searches.length === 0 ? undefined : searches,
    // A field with words in the place of a value is read as the value.
    missing: [
      ...(falseIf === undefined ? ["what would show that the claim is false"] : []),
      ...(searches.length === 0 ? ["a search for evidence against the claim"] : []),
    ],
    checks: states,
    // What each check of the claim as it is now looked at, but for the passages: those are with the evidence.
    checked: claim.checks
      .filter(({ current, dimension }) => current && dimension !== "locator-validity")
      .map(({ dimension, outcome, reason, limitations, byAgent }) => ({
        dimension,
        outcome,
        reason,
        limitations,
        by: byAgent ? "the agent" : "a person",
      })),
    evidence: evidence.map(({ relation, target, page, quote, validity }) => ({
      relation,
      on: target,
      page,
      quote,
      located: validity.outcome,
    })),
    findings: findingList
      .filter((finding) => finding.status !== "confirmed")
      .map(({ dimension, reason, status }) => ({ dimension, reason, status })),
  };
}

/** Reads the item a mention names, each kind as its own page does. */
export function mentionReader(read: {
  readonly document: (path: string) => Promise<Result<"files.read2">>;
  readonly note: (path: string) => Promise<Result<"notes.read">>;
  readonly claim: (id: string) => Promise<Result<"ledger.claim">>;
  readonly reference: (qualifiedRef: string) => Promise<Result<"library.source">>;
  /** What the person marked of a reference, and what they take from it. */
  readonly reading: (qualifiedRef: string) => { state?: string; takeaway?: string } | undefined;
}) {
  return async ({ kind, ref }: Mention): Promise<MentionedItem> => {
    if (kind === "note") return read.note(ref);
    if (kind === "claim") {
      const claim = await read.claim(ref);
      return { revision: String(claim.revision), text: asText(claimFacts(claim)) };
    }
    if (kind === "reference") {
      const { metadata, fullText, qualifiedRef } = await read.reference(ref);
      const marked = read.reading(qualifiedRef);
      const { title, authors, year, venue, doi, abstract, retraction } = metadata;
      const text = asText({
        title,
        authors,
        year,
        venue,
        doi,
        retraction: retraction?.mark,
        notices: retraction?.notices,
        fullText: fullText === null ? "not in the library" : "in the library",
        reading: marked?.state === "to_read" ? "to read" : marked?.state,
        whatThePersonTakesFromIt: marked?.takeaway,
        abstract,
      });
      return { revision: contentHash(text), text };
    }
    const { revision, content } = await read.document(ref);
    return {
      revision,
      ...(content !== undefined && "text" in content ? { text: content.text } : {}),
    };
  };
}

/** What the agent was given with the message, as the conversation keeps what was read (origins.ts). A file is not kept there. */
export function readByMention({ kind, ref, name }: Mention): ReadItem | undefined {
  if (kind === "note")
    return { id: `note:${basename(ref).replace(/\.md$/i, "")}`, label: name, kind };
  if (kind === "claim") return { id: ref, label: ref, kind };
  if (kind === "reference")
    return { id: ref.slice(ref.indexOf(":") + 1), label: name, kind: "source" };
  return undefined;
}

const asText = (item: object): string => JSON.stringify(item, undefined, 1);

/** What the agent is told, and what of it was read. An item that cannot be read is named all the same, and the message is sent. */
export async function tellMentions(
  mentions: readonly Mention[],
  read: (mention: Mention) => Promise<MentionedItem>,
): Promise<{ readonly told: string; readonly read: readonly ReadItem[] }> {
  const marks = dataMarks("item");
  let left: number = MENTION_LIMITS.messageChars;
  const parts: string[] = [];
  const items: ReadItem[] = [];
  for (const mention of mentions) {
    const { name, kind, ref } = mention;
    // The name of a file can hold a line break: on one line it cannot pass for something the person wrote.
    const line = `- @${name}: ${kind} ${ref}`.replace(/\s+/g, " ");
    const item = await read(mention).catch(() => undefined);
    if (item === undefined) {
      parts.push(`${line}. It could not be read: say so if it matters.`);
      continue;
    }
    const { revision, text } = item;
    const given = text?.slice(0, Math.min(left, MENTION_LIMITS.itemChars)) ?? "";
    left -= given.length;
    const rest =
      text === undefined || given === ""
        ? " Its contents are not here: read it if you need it."
        : given.length < text.length
          ? ` Its first ${given.length} characters of ${text.length} are here: read the rest if you need it.`
          : "";
    const kept = given === "" ? undefined : readByMention(mention);
    if (kept !== undefined) items.push(kept);
    const about = `kind=${kind} id=${JSON.stringify(ref)}`;
    parts.push(
      `${line}, revision ${revision}.${rest}${given === "" ? "" : `\n${marks.around(about, given)}`}`,
    );
  }
  return {
    told: `Named in this message, as they are now. ${marks.rule("what an item of the project says")}\n${parts.join("\n")}`,
    read: items,
  };
}
