/**
 * Notes made from an agent's answer (ADR-0029 decision 8 and its 2026-11-04 amendment, ADR-0063 decision 10).
 *
 * A person selects text in a grounded answer, edits it in the dialog and creates the note: this writes the
 * file. The note is a reference of the project (ADR-0063): type `answer` (anchored on the message and the
 * quoted text), `source-passage` (anchored on the one cited passage) or `note` (free). The agent wrote the
 * text, so `origin.by` stays `agent`, with the session the answer came from; making the note is the person's
 * act and is not a claim. A note made twice from the same text of the same answer is one note.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, open } from "node:fs/promises";
import { join } from "node:path";
import {
  formatNote,
  type Locator,
  parseNote,
  type Reference,
  referenceIdentity,
  validateReference,
} from "@kinquiria/core";
import { WRITE_ACTOR } from "@kinquiria/harness";
import { domainAsync, InvalidParams, MethodError } from "./errors.js";
import type { AgentItem, GroundedCitation, Methods } from "./methods.js";
import { noteOrigin, slug } from "./notebook-notes.js";

type Params = Methods["references.create"]["params"];
type Result = Methods["references.create"]["result"];

/** Whitespace folded, so a quote still matches text the browser or the model wrapped differently. */
const plain = (text: string): string => text.replace(/\s+/g, " ").trim();
/** Text as the person reads it: the answer is Markdown, and a selection of it has no `code` or *emphasis* marks. */
const shown = (text: string): string => plain(text.replace(/[`*_~\\]/g, ""));

export function createReferencesService(options: {
  projectDir: string;
  now: () => Date;
  /** The session's items, citations checked against the texts they were read from (`agent.transcript`). */
  transcript(sessionId: string): Promise<readonly AgentItem[]>;
}) {
  const notesDir = join(options.projectDir, "notes");

  /** The citation `n` of the turn the message belongs to: its `grounded_turn` follows the turn's last text. */
  function citationOf(
    items: readonly AgentItem[],
    at: number,
    n: number | undefined,
  ): GroundedCitation {
    if (n === undefined)
      throw new InvalidParams("params.citation: a note on a source passage names the citation");
    for (let i = at + 1; i < items.length; i++) {
      const item = items[i];
      if (item === undefined || item.kind === "user_text") break;
      if (item.kind === "grounded_turn") {
        const found = item.citations.find((c) => c.n === n);
        if (found !== undefined) return found;
        break;
      }
    }
    throw new MethodError("not_found", `this answer has no citation ${n}`);
  }

  function referenceOf(
    params: Params,
    items: readonly AgentItem[],
    at: number,
    message: Extract<AgentItem, { kind: "agent_text" }>,
  ): Omit<Reference, "id" | "created"> & { type: Reference["type"] } {
    const common = {
      origin: {
        by: "agent" as const,
        actor: { id: WRITE_ACTOR, session: params.sessionId },
        project: noteOrigin(options.projectDir).project,
        from: "agent",
      },
      title: params.title.trim(),
      ...(params.tags.length === 0 ? {} : { tags: params.tags }),
    };
    if (params.type === "note") return { ...common, type: "note", anchor: {} } as never;
    if (params.type === "answer") {
      const quote = params.quote === undefined ? "" : plain(params.quote);
      if (quote === "") throw new InvalidParams("params.quote: a note on an answer quotes it");
      if (!shown(message.text).includes(shown(quote)))
        throw new MethodError("rejected", "The selected text is not in this answer.");
      return {
        ...common,
        type: "answer",
        anchor: {
          session: params.sessionId,
          turn: params.messageId,
          quote: { type: "TextQuoteSelector", exact: quote },
        },
      } as never;
    }
    const cited = citationOf(items, at, params.citation);
    if (cited.kind !== "passage" || cited.qualifiedRef === undefined || cited.locator === undefined)
      throw new MethodError(
        "rejected",
        "Only a passage of a library source can be a note's anchor.",
      );
    if (cited.stale)
      throw new MethodError(
        "rejected",
        "The source's text changed since this answer; the passage can no longer be anchored.",
      );
    return {
      ...common,
      type: "source-passage",
      anchor: { target: { source: cited.qualifiedRef }, locator: cited.locator as Locator },
    } as never;
  }

  /** The note this person already made from this text of this answer, if any. */
  function existing(
    candidate: Reference,
    body: string,
    params: Params,
  ): { id: string; path: string; title: string } | undefined {
    if (!existsSync(notesDir)) return undefined;
    const wanted = referenceIdentity(candidate);
    for (const name of readdirSync(notesDir).filter((n) => n.endsWith(".md"))) {
      let parsed: ReturnType<typeof parseNote>;
      try {
        parsed = parseNote(readFileSync(join(notesDir, name), "utf8"));
      } catch {
        continue;
      }
      if (!("note" in parsed)) continue;
      const { reference, body: held } = parsed.note;
      if (reference.origin.actor.session !== params.sessionId) continue;
      if (reference.type !== candidate.type) continue;
      if (plain(held.replace(/^# .*\n/, "")) !== plain(body)) continue;
      // An answer note is the same note when it quotes the same text of the same message.
      if (reference.type === "answer" && reference.anchor.turn !== params.messageId) continue;
      if (referenceIdentity(reference) !== wanted) continue;
      return { id: reference.id, path: `notes/${name}`, title: reference.title ?? name };
    }
    return undefined;
  }

  async function write(markdown: string, title: string): Promise<string> {
    await mkdir(notesDir, { recursive: true });
    const base = slug(title, "note");
    for (let attempt = 1; attempt < 1000; attempt++) {
      const name = `${attempt === 1 ? base : `${base}-${attempt}`}.md`;
      if (existsSync(join(notesDir, name))) continue;
      let handle: Awaited<ReturnType<typeof open>> | undefined;
      try {
        handle = await open(join(notesDir, name), "wx");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
        throw error;
      }
      try {
        await handle.writeFile(markdown, "utf8");
      } finally {
        await handle.close();
      }
      return `notes/${name}`;
    }
    throw new MethodError("rejected", "too many notes of that title");
  }

  return {
    create(params: Params): Promise<Result> {
      return domainAsync(async () => {
        if (params.title.trim() === "") throw new MethodError("rejected", "a note needs a title");
        const items = await options.transcript(params.sessionId);
        const at = items.findIndex((item) => item.id === params.messageId);
        const message = items[at];
        if (message === undefined || message.kind !== "agent_text")
          throw new MethodError("not_found", "no such message in this session");
        const made = referenceOf(params, items, at, message);
        const reference = {
          ...made,
          id: `R-${randomBytes(4).toString("hex")}`,
          created: options.now().toISOString(),
        } as Reference;
        const problems = validateReference(reference);
        if (problems.length > 0)
          throw new MethodError(
            "rejected",
            `The note cannot be written: ${problems.map((p) => `${p.path} ${p.message}`).join("; ")}`,
          );
        const body = params.text.trim();
        const found = existing(reference, body, params);
        if (found !== undefined) return { ...found, existing: true };
        const title = params.title.trim();
        const path = await write(
          formatNote({
            reference,
            body: [`# ${title}`, "", ...(body === "" ? [] : [body])].join("\n"),
          }),
          title,
        );
        return { id: reference.id, path, title, existing: false };
      });
    },
  };
}
