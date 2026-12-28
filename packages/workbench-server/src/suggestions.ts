/**
 * What waits to be accepted or rejected, on any file of the project (ADR-0013 decision 4, ADR-0014 decision 5, ADR-0035): the
 * proposals the harness records, as a person sees them, and the person's decision. The manuscripts read theirs from here too.
 * A decision is asked for by the window with the person's confirmation; the agent has no way to give it.
 */

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { normalize } from "node:path";
import {
  formatNote,
  isInsideApplicationFolder,
  layoutRelative,
  type ProposalRecord,
  parseNote,
} from "@kinquiria/core";
import { slashed } from "@kinquiria/core/slashes";
import { placeOfReplacement } from "@kinquiria/formats";
import {
  decideProposal,
  isBlocked,
  listProposals,
  type ProposalView,
  proposeChange,
  receiveSuggestion,
  type SuggestionPort,
  undoDecision,
  WRITE_ACTOR,
  workspacePath,
} from "@kinquiria/harness";
import { tagLabel } from "@kinquiria/library";
import type { DocumentService } from "./documents.js";
import { reviewCopy, revisionOf } from "./documents.js";
import { domainAsync, refusal } from "./errors.js";
import type { History } from "./history.js";
import type { HistoryService } from "./history-service.js";
import type { createMapSuggestions } from "./map-suggestions.js";
import type { Methods } from "./methods.js";
import { noteOrigin, slug } from "./notebook-notes.js";
import { type Originals, originalData } from "./originals.js";
import { isGuest, type Signer } from "./person.js";
import type { SharedSuggestion } from "./review-file.js";

/** The directory of `proposals/` and `decisions/` the harness reads and writes by default. */
export const DEFAULT_PROPOSALS_ROOT = layoutRelative("proposals");

export type ProposalRow = Methods["manuscript.proposals"]["result"]["proposals"][number];
type Suggestion = Methods["agent.suggestions"]["result"]["suggestions"][number];

export interface SuggestionsOptions {
  readonly projectDir: string;
  readonly proposalsRoot?: string;
  readonly now: () => Date;
  readonly documents: Pick<DocumentService, "announce">;
  /** Who is at the keyboard, and the names of people. */
  readonly signer: Signer;
  /** The versions of the texts (ADR-0086): one is kept before the agent's changes are written, and each change is one more. */
  readonly history?: Pick<History, "wrote" | "list"> & Pick<HistoryService, "keep">;
  /** The tags the project's notes have. */
  readonly usedTags?: () => Promise<ReadonlySet<string>>;
  /** The names of the project's notes that are in a library: a new note takes none of them. */
  readonly takenNotes?: () => ReadonlySet<string>;
  /** The tags of a new note, each as a note writes it (`notes-tags.ts`). */
  readonly bind?: (labels: readonly string[]) => string[];
  /** The maps a suggested card can go on; without them no card is suggested. */
  readonly maps?: Pick<ReturnType<typeof createMapSuggestions>, "cardNamed" | "placeOf" | "put">;
  /** Whether this file is not the person's to change: the text of a copy to review (ADR-0086 decision 9). */
  readonly locked?: (path: string) => boolean;
  /** The files kept as they came: a suggestion to change one cannot be accepted. */
  readonly originals?: Pick<Originals, "of">;
  /** What a new file leaves out of the comments of reviewers that this conversation was asked to answer in it. */
  readonly quotes?: (
    session: string,
    path: string,
    content: string,
  ) => ProposalRecord["quotes"] | undefined;
  /** A suggestion on this file was made or decided. */
  readonly changed: (path: string) => void;
}

const confirmed = { hasUI: true, confirm: async () => true };

/** The lines that differ, before and after, the line above them, and how many other lines the file has. */
export function changedLines(
  before: string,
  after: string,
): { above?: string; before: string; after: string; unchanged: number } {
  const a = before.split("\n");
  const b = after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  // A file ends with a line break, and what comes after it is not one more line.
  const ending = end > 0 && before.endsWith("\n") ? 1 : 0;
  const above = a[start - 1];
  return {
    ...(above === undefined ? {} : { above }),
    before: a.slice(start, a.length - end).join("\n"),
    after: b.slice(start, b.length - end).join("\n"),
    unchanged: start + end - ending - (above === undefined ? 0 : 1),
  };
}

export function createSuggestionsService(options: SuggestionsOptions) {
  const where = {
    workspace: options.projectDir,
    proposalsRoot: options.proposalsRoot ?? DEFAULT_PROPOSALS_ROOT,
  };
  // Saves and decisions touch the same files: take them one at a time.
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(operation: () => Promise<T>): Promise<T> => {
    const run = tail.then(operation, operation);
    tail = run.catch(() => undefined);
    return run;
  };
  const pathOf = (view: ProposalView) => slashed(normalize(view.proposal.target.path));
  const textOf = (path: string): string | undefined => {
    try {
      return readFileSync(workspacePath(options.projectDir, path), "utf8");
    } catch {
      return undefined;
    }
  };

  const rowOf = (view: ProposalView): ProposalRow => {
    const { proposal, decision } = view;
    const { author } = proposal;
    return {
      id: proposal.id,
      path: pathOf(view),
      status: view.status,
      inputsChanged: view.inputsChanged ?? view.status === "stale",
      ts: proposal.ts,
      by:
        author.kind === "agent"
          ? { kind: "agent", name: author.id }
          : {
              kind: "person",
              name: options.signer.nameOf(author.id),
              ...(author.id === options.signer.person() ? { byYou: true as const } : {}),
              ...(isGuest(author.id) ? { guest: true as const } : {}),
            },
      change: proposal.change,
      ...(proposal.rationale === undefined ? {} : { rationale: proposal.rationale }),
      ...(proposal.anchor === undefined ? {} : { anchor: proposal.anchor }),
      ...(proposal.asked === undefined ? {} : { asked: proposal.asked }),
      ...(proposal.card === undefined ? {} : { map: proposal.card.map }),
      ...(proposal.language === undefined ? {} : { language: proposal.language }),
      ...(proposal.model === undefined ? {} : { model: proposal.model }),
      ...(view.invariants === undefined ? {} : { invariants: view.invariants }),
      ...(proposal.repeats === undefined ? {} : { repeats: proposal.repeats }),
      ...(proposal.quotes === undefined
        ? {}
        : {
            quotes: {
              points: proposal.quotes.points,
              missing: proposal.quotes.missing.map((one) => ({ ...one })),
            },
          }),
      ...(isBlocked(view) ? { blocked: true as const } : {}),
      ...(decision?.reason === undefined ? {} : { reason: decision.reason }),
      ...(decision?.changed === undefined
        ? {}
        : { changed: decision.changed.map((c) => ({ ...c })) }),
    };
  };
  /** The oldest first: they are kept by an id that says nothing of when. */
  const rows = (accepts: (path: string) => boolean = () => true): ProposalRow[] =>
    listProposals(where)
      .proposals.filter((view) => accepts(view.proposal.target.path))
      .sort((a, b) => a.proposal.ts.localeCompare(b.proposal.ts))
      .map(rowOf);

  /** Each tag, and whether some note of the project has it already. */
  const inUse = async (tags: readonly string[]) => {
    const used = tags.length === 0 ? new Set<string>() : await options.usedTags?.();
    return tags.map((name) => ({ name, used: used?.has(name) ?? false }));
  };

  /** A suggested note: its title, and its words without it. */
  const noteIn = (path: string, content: string) => {
    const note = parseNote(content);
    if (!("note" in note)) return undefined;
    const { reference, body } = note.note;
    const title = reference.title ?? path;
    return {
      title,
      text: body.startsWith(`# ${title}`) ? body.slice(title.length + 2).trim() : body,
      tags: (reference.tags ?? []).map(tagLabel),
    };
  };

  /** What the card of the conversation needs besides: which kind of thing it is, and what is around the change. */
  const drawn = async (row: ProposalRow): Promise<Suggestion> => {
    const { change, path } = row;
    if (change.type === "create") {
      const note = path.startsWith(`${layoutRelative("notes")}/`)
        ? noteIn(path, change.content)
        : undefined;
      return note === undefined ? row : { ...row, note: { ...note, tags: await inUse(note.tags) } };
    }
    const text = textOf(path);
    const place =
      text === undefined ? undefined : placeOfReplacement(text, change, row.anchor ?? undefined);
    if (text === undefined || place === undefined || row.status !== "pending") return row;
    return {
      ...row,
      lines: changedLines(
        text,
        text.slice(0, place.from) +
          change.replacement +
          text.slice(place.from + change.quote.length),
      ),
    };
  };

  function decide(
    params: Methods["manuscript.decide"]["params"],
    accepts?: (path: string) => boolean,
  ): Promise<Methods["manuscript.decide"]["result"]> {
    // The UI holds the person's confirmation; without it nothing is read, decided or written.
    if (params.confirmed !== true)
      throw refusal("confirmation_required", "deciding a proposal needs the person's confirmation");
    return serial(() =>
      domainAsync(async () => {
        const row = rows(accepts).find((candidate) => candidate.id === params.proposalId);
        if (row === undefined) throw refusal("rejected", "no such proposal");
        if (params.decision === "accept" && options.locked?.(row.path)) throw reviewCopy();
        if (params.decision === "accept" && options.originals?.of(row.path) !== undefined)
          throw originalData();
        const card = listProposals(where).proposals.find(
          ({ proposal }) => proposal.id === params.proposalId,
        )?.proposal.card;
        // Where it is drawn now, among the others that wait: that is the place it keeps.
        const place =
          card === undefined || params.decision !== "accept"
            ? undefined
            : await options.maps?.placeOf(params.proposalId, card);
        const before = params.decision === "accept" ? await bytesOf(row.path) : undefined;
        const by = row.by.kind === "agent" ? "agent" : "you";
        if (by === "agent" && before !== undefined) await keepBefore(row.path);
        const outcome = await decideProposal(
          {
            ...where,
            proposalId: params.proposalId,
            decision: params.decision,
            ...(params.reason === undefined ? {} : { reason: params.reason }),
          },
          { ui: confirmed, now: options.now },
        );
        if (outcome.status === "accepted") {
          await written(row.path, before, by);
          announce(row.path);
          // The note is written: a map that cannot take its card does not undo it.
          if (card !== undefined && place !== undefined)
            await options.maps?.put(row.path, card, place).catch(() => undefined);
        }
        options.changed(row.path);
        return { status: outcome.status };
      }),
    );
  }

  const bytesOf = (path: string): Promise<Buffer | undefined> =>
    readFile(workspacePath(options.projectDir, path)).catch(() => undefined);
  const written = async (path: string, before: Buffer | undefined, by: "you" | "agent") => {
    const after = await bytesOf(path);
    if (after !== undefined) await options.history?.wrote(path, before, after, by);
  };
  /** The manuscript as the person left it: once for a row of accepted changes, not one for each. */
  const keepBefore = async (path: string): Promise<void> => {
    try {
      const known = await options.history?.list(path);
      if (known === undefined || known.versions.at(-1)?.by.includes("agent")) return;
      await options.history?.keep(path, { own: "before-agent" });
    } catch {
      // A history that cannot be written does not stop the person's decision.
    }
  };

  const announce = (path: string) =>
    options.documents.announce(
      path,
      revisionOf(readFileSync(workspacePath(options.projectDir, path))),
    );

  function undo(
    params: Methods["manuscript.undoDecision"]["params"],
    accepts?: (path: string) => boolean,
  ): Promise<Methods["manuscript.undoDecision"]["result"]> {
    if (params.confirmed !== true)
      throw refusal("confirmation_required", "undoing a decision needs the person's confirmation");
    return serial(() =>
      domainAsync(async () => {
        const row = rows(accepts).find((candidate) => candidate.id === params.proposalId);
        if (row === undefined) throw refusal("rejected", "no such proposal");
        const before = await bytesOf(row.path);
        const outcome = await undoDecision(
          { ...where, proposalId: params.proposalId },
          { ui: confirmed, now: options.now },
        );
        if (outcome.reverted) {
          await written(row.path, before, "you");
          announce(row.path);
        }
        options.changed(row.path);
        return { proposalId: outcome.proposal.id, reverted: outcome.reverted };
      }),
    );
  }

  const make = (request: Omit<Parameters<typeof proposeChange>[0], keyof typeof where>) =>
    serial(async () => {
      const view = await proposeChange({ ...where, ...request }, { now: options.now });
      options.changed(pathOf(view));
      return { proposalId: view.proposal.id };
    });

  /** A name for a new note that no note has, nor one that waits to be accepted. */
  const newNotePath = (title: string): string => {
    const waiting = new Set(
      listProposals({ ...where, status: "pending" }).proposals.map((view) => pathOf(view)),
    );
    const taken = options.takenNotes?.();
    const base = slug(title, "note");
    for (let attempt = 1; ; attempt++) {
      const name = `${attempt === 1 ? base : `${base}-${attempt}`}.md`;
      const path = layoutRelative("notes", name);
      if (
        taken?.has(name) !== true &&
        !waiting.has(path) &&
        !existsSync(workspacePath(options.projectDir, path))
      )
        return path;
    }
  };

  /** The last new file suggested for a path, while it waits, and what accepts it for the person who said so. */
  const waitingFile = (path: string) => {
    const target = slashed(normalize(path));
    const row = rows((one) => one === target).findLast(
      ({ status, change }) => status === "pending" && change.type === "create",
    );
    if (row === undefined || row.change.type !== "create") return undefined;
    return {
      text: row.change.content,
      accept: async () => {
        await decide({ proposalId: row.id, decision: "accept", confirmed: true });
      },
    };
  };

  /** The door of a conversation with the agent. `session`: the one the note was made in. */
  const portFor = (session: () => string): SuggestionPort => ({
    file: async ({ path, change, why }) => {
      const target = slashed(normalize(path));
      if (
        isInsideApplicationFolder(target) ||
        target.split("/").some((part) => part.startsWith(".") && part !== ".")
      )
        throw new Error(
          "This folder is not for files of the project. For a note, use note_suggest.",
        );
      if (/\.(ipynb|canvas)$/i.test(target) || (/\.tex$/i.test(target) && change.type !== "create"))
        throw new Error("This kind of file has its own tool: use the one for it.");
      if (options.originals?.of(target) !== undefined)
        throw refusal(
          "rejected",
          "The person keeps this file as it came (original data), so it is not changed. Suggest a script that reads it and writes the corrected data to a new file. Only the person can stop keeping it, in Details.",
        );
      const quotes =
        change.type === "create" ? options.quotes?.(session(), target, change.content) : undefined;
      return make({
        target,
        change,
        rationale: why,
        ...(quotes === undefined ? {} : { quotes }),
      });
    },
    note: (input) => makeNote(session(), input),
    card: async ({ map, to, label, reference, page, why, ...note }) => {
      const path = slashed(normalize(map));
      if (options.maps === undefined || !path.endsWith(".canvas"))
        throw new Error("Give the path of a map of the project; it ends in .canvas.");
      const joined = to === undefined ? undefined : await options.maps.cardNamed(path, to);
      return makeNote(session(), note, {
        rationale: why,
        card: {
          map: path,
          ...(joined === undefined ? {} : { to: joined }),
          ...(label === undefined ? {} : { label }),
          ...(reference === undefined ? {} : { reference }),
          ...(page === undefined ? {} : { page }),
        },
      });
    },
  });

  /** A note that waits, by the agent, made in this session. */
  const makeNote = (
    session: string,
    { title, text, tags }: Parameters<SuggestionPort["note"]>[0],
    more: Pick<Parameters<typeof proposeChange>[0], "rationale" | "card"> = {},
  ) => {
    const named = title.replace(/\s+/g, " ").trim();
    const content = formatNote({
      reference: {
        id: `R-${randomBytes(4).toString("hex")}`,
        type: "note",
        created: options.now().toISOString(),
        origin: {
          by: "agent",
          actor: { id: WRITE_ACTOR, session },
          project: noteOrigin(options.projectDir).project,
          from: "agent",
        },
        title: named,
        ...(tags.length === 0 ? {} : { tags: options.bind?.(tags) ?? [...tags] }),
        anchor: {},
      },
      body: `# ${named}\n\n${text.trim()}`,
    });
    return make({ target: newNotePath(named), change: { type: "create", content }, ...more });
  };

  return {
    where,
    serial,
    rows,
    decide,
    undo,
    portFor,
    waitingFile,
    /** Those of somebody else that came in a file (ADR-0086): how many were not here, or say another thing now. */
    receive: (all: readonly SharedSuggestion[], author: string): Promise<number> =>
      serial(async () => {
        let added = 0;
        for (const { id, at, path, change, anchor } of all) {
          const outcome = receiveSuggestion(
            { ...where, id, ts: at, target: path, change: { type: "replace", ...change }, anchor },
            { author },
          );
          if (outcome !== "known") added++;
        }
        for (const path of new Set(all.map((one) => one.path))) options.changed(path);
        return added;
      }),
    /** The cards that wait for a map, the oldest first. */
    cardsFor: (map: string) =>
      listProposals({ ...where, status: "pending" }).proposals.flatMap((view) => {
        const { id, card, change, rationale } = view.proposal;
        if (card?.map !== map || change.type !== "create") return [];
        const note = noteIn(pathOf(view), change.content);
        return note === undefined
          ? []
          : [
              {
                id,
                card,
                title: note.title,
                text: note.text,
                ...(rationale === undefined ? {} : { why: rationale }),
              },
            ];
      }),
    /** The ones a conversation names, in no order: one that is not there any more is left out. */
    list: async ({
      ids,
    }: Methods["agent.suggestions"]["params"]): Promise<Methods["agent.suggestions"]["result"]> => {
      const wanted = new Set(ids);
      const named = rows().filter(({ id }) => wanted.has(id));
      return { suggestions: await Promise.all(named.map(drawn)) };
    },
  };
}

export type SuggestionsService = ReturnType<typeof createSuggestionsService>;
