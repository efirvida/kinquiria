/**
 * The project's ledgers, for the Claims page (ADR-0056 decision 9, B1). Each library keeps a ledger under its root
 * (ADR-0016); the claims of all of them are listed, a claim id held by two being the first library's on the path.
 * Reading creates and writes nothing. What the person writes goes in with their name (`claim-writes.ts`). A ledger's
 * journal is watched while a view reads it, and `changed` says when a commit or a recovery touched it.
 */
import { randomUUID } from "node:crypto";
import { existsSync, type FSWatcher, watch as fsWatch } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { type CheckRecord, type Locator, PDF_FRAGMENT_SPEC } from "@kinquiria/core";
import { type ClaimCheck, checkPassage, LOCATOR_PROCEDURES } from "@kinquiria/harness";
import {
  acceptDraft,
  addComment,
  addEvidence,
  addSearch,
  admitResult,
  admitValue,
  type CheckableLink,
  type ClaimBasis,
  ClaimBook,
  type ClaimDetail,
  type ClaimRow,
  compareEvidence,
  countClaims,
  discardDraft,
  holdsArtifact,
  linksOf,
  markComment,
  type NewEvidence,
  nextClaimId,
  type OwnProof,
  type OwnResult,
  type OwnValue,
  PROOF_ID,
  readProblems,
  recordCheck,
  recordPassageCheck,
  removeEvidence,
  retractSource,
  reviseClaim,
  settleDamage,
  sha256Hex,
  writeDraft,
} from "@kinquiria/ledger";
import { LibraryCatalog } from "@kinquiria/library";
import { type MethodError, refusal, saidRefusal, toSay } from "./errors.js";
import type { KeptFile } from "./kq-artifacts.js";
import { themesByRef } from "./library-rows.js";
import { inPlainWords } from "./locator-words.js";
import type { Methods } from "./methods.js";
import type { OldData } from "./own-results.js";
import { createProblems } from "./problems.js";
import { type ProofStanding, provedNow, standingNow } from "./proof-text.js";
import type { StudyPlan } from "./study-plan.js";

/** A person reads a sentence, not a file: the longest text served for a claim, a reason or a quote. */
const MAX_TEXT = 2000;
const DEBOUNCE_MS = 200;

const cut = (text: string): string =>
  text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;

/** How the file of a result is compared with what was kept: by its hash, and nothing else (ADR-0084 decision 4). */
const KEPT_FILE = { id: "kept-file", version: "1" };

/** A theorem is what the last check of its file found, while the file is the same (ADR-0085). */
const PROOF = { id: "lean-check", version: "1" };

/** The rules a passage, or a result, is looked for with today. */
const RULES = new Set(
  [...Object.values(LOCATOR_PROCEDURES), KEPT_FILE, PROOF].map(
    ({ id, version }) => `${id} ${version}`,
  ),
);

const noPdf = (): MethodError =>
  refusal(
    "rejected",
    "the PDF of that passage is not in the library, so the passage cannot be looked for",
  );

export interface LedgerLibrary {
  readonly id: string;
  readonly root: string;
  readonly readOnly: boolean;
}

/** An accepted claim and what it rests on. `ref`: the reference, when it is one. */
export interface AcceptedClaim {
  readonly text: string;
  /**
   * It rests on passages of notes, and this project has none of them: projects that share a library share its claims, so
   * this one is most likely of another.
   */
  readonly elsewhere: boolean;
  readonly evidence: readonly {
    readonly relation: string;
    readonly ref?: string;
    readonly title?: string;
    readonly page?: string;
    readonly quote?: string;
    readonly retracted?: true;
  }[];
}

/** A note or a highlight on a passage of a library reference: what a person can take as evidence. */
export interface NotedPassage {
  readonly note: string;
  readonly path: string;
  readonly ref: string;
  /** The PDF it is on, by its hash. */
  readonly asset: string;
  readonly page: number;
  readonly quote?: string;
  readonly text?: string;
}
type EvidenceFrom = Methods["ledger.claim.evidence"]["params"]["evidence"];

/** A passage as the ledger keeps it, or a result that is admitted when it is added. */
type PickedEvidence =
  | NewEvidence
  | { readonly relation: NewEvidence["relation"]; readonly result: OwnResult | OwnProof };

export interface LedgerServiceOptions {
  /** The passages the project's notes and highlights are on. */
  readonly passages: () => Promise<readonly NotedPassage[]>;
  /** A figure or a table the person kept, by its reference; its `source` is the qualified one. */
  readonly result: (id: string) => OwnResult | undefined;
  /** The kept file, when it still has the bytes of that hash. */
  readonly kept: (file: string, hash: string) => Promise<KeptFile>;
  /** How a theorem of a Lean file stands now. */
  readonly standing: (path: string, name: string) => Promise<ProofStanding>;
  /** What the same cell or chart gave after this file. */
  readonly newerResult: (
    file: string,
  ) => { readonly title: string; readonly artifact: string; readonly keptAt: string } | undefined;
  /** The data this file was made with that changed since (ADR-0094). */
  readonly oldData: (file: string) => OldData | undefined;
  /** The notebook this file came out of. */
  readonly notebookOf?: (file: string) => string | undefined;
  /** When a kept file was kept. */
  readonly keptAt: (file: string) => string | undefined;
  /** What the plan of the study says of a claim (ADR-0092). */
  readonly plan: Pick<StudyPlan, "standings" | "of" | "assertKnown" | "mark">;
  /** Where a kept file is now: a record made before it moved names its old place. */
  readonly keptPlace?: (file: string) => string;
  /** What a person calls a reference ("Okonkwo 2019"); undefined when no library has it. */
  /** A reference as a sentence cites it ("Okonkwo et al. 2019"), and as a cell of a table names it ("Okonkwo 2019"). */
  readonly sourceName: (qualifiedRef: string) => string | undefined;
  readonly shortName?: (qualifiedRef: string) => string | undefined;
  /** The libraries that may hold a ledger, in path order. */
  readonly libraries: () => readonly LedgerLibrary[];
  /** The person at the keyboard, as every record names them. */
  readonly actor: () => string;
  readonly now: () => Date;
  /** The stored PDF of an asset of a library, by its hash; it may not be there. */
  readonly pdfFile: (root: string, assetId: string) => string;
  /** The journal of a ledger changed. */
  readonly changed: () => void;
  /** `false` never starts a watcher. */
  readonly watch?: boolean;
  /** Replaces `fs.watch`, as the files service's option does. */
  readonly watchFn?: typeof fsWatch;
}

const shortened = <T extends { text: string; estimated: boolean }>({ estimated, ...row }: T) => ({
  ...row,
  text: cut(row.text),
  ...(estimated ? { estimated } : {}),
});

export function createLedgerService(options: LedgerServiceOptions) {
  const watchers = new Map<string, { folder: string; watcher: FSWatcher }>();
  let timer: NodeJS.Timeout | undefined;
  const touched = () => {
    clearTimeout(timer);
    timer = setTimeout(options.changed, DEBOUNCE_MS);
    timer.unref();
  };
  /**
   * Watches the journal folder of each ledger that is read, or the library's own folder until it has one, so the first
   * claim a project records reaches an open page; a root that left the path is let go.
   */
  const follow = (roots: readonly string[]) => {
    if (options.watch === false) return;
    const letGo = (root: string) => {
      watchers.get(root)?.watcher.close();
      watchers.delete(root);
    };
    for (const root of [...watchers.keys()]) if (!roots.includes(root)) letGo(root);
    for (const root of roots) {
      const journal = join(root, "ledger");
      const folder = existsSync(journal) ? journal : root;
      if (watchers.get(root)?.folder === folder) continue;
      letGo(root);
      if (!existsSync(folder)) continue;
      try {
        const watcher = (options.watchFn ?? fsWatch)(folder, { persistent: false }, (_, name) => {
          if (folder === journal || name === "ledger") touched();
        });
        watcher.on("error", () => {
          if (watchers.get(root)?.watcher === watcher) letGo(root);
        });
        watchers.set(root, { folder, watcher });
      } catch {
        // A platform or a folder that cannot be watched has no change events; reading still works.
      }
    }
  };

  const open = async (): Promise<{ book: ClaimBook; library: LedgerLibrary }[]> => {
    const libraries = options.libraries();
    follow(libraries.map(({ root }) => root));
    const books: { book: ClaimBook; library: LedgerLibrary }[] = [];
    for (const library of libraries) {
      const book = await ClaimBook.open(library.root);
      if (book !== undefined) books.push({ book, library });
    }
    return books;
  };

  const you = (by: string) => (by === options.actor() ? { byYou: true as const } : {});
  const writable = (library: LedgerLibrary): LedgerLibrary => {
    if (library.readOnly)
      throw refusal(
        "read_only_library",
        "library {library} is read-only: its claims cannot be changed",
        { library: library.id },
      );
    return library;
  };
  /** The library whose ledger holds a claim, for a change the person makes to it. */
  const holding = async (id: string): Promise<LedgerLibrary> => {
    for (const { book, library } of await open())
      if ((await book.claim(id)) !== undefined) return writable(library);
    throw refusal("not_found", "no claim {id}", { id });
  };
  /** Writes, says it changed (a draft is no commit, so no watcher sees it), and keeps a refusal in words. */
  const write = async <T>(operation: () => T | Promise<T>): Promise<T> => {
    try {
      const result = await operation();
      touched();
      return result;
    } catch (error) {
      throw saidRefusal(error);
    }
  };
  const by = () => ({ actor: options.actor(), now: options.now() });

  /** A source as the library names it, to open it, and what a person calls it when the ledger has no title of its own. */
  const referenceOf = (library: LedgerLibrary, { id, title }: { id: string; title?: string }) => {
    // A claim keeps the reference it was made on; one joined with another is read as that one.
    const ref = `${library.id}:${LibraryCatalog.open(library.root).resolve(id)}`;
    const name = title ?? options.sourceName(ref);
    return { ref, ...(name === undefined ? {} : { title: name }) };
  };

  /**
   * Whether a kept file is there and is what was admitted. It says nothing of whether it supports the claim. `undefined` for a
   * result that names no file: one that something other than this page put in the ledger.
   */
  const lookForResult = async (
    root: string,
    { link, subject, inputs }: CheckableLink,
  ): Promise<CheckRecord | undefined> => {
    const { id } = link.target as { id: string };
    const { file, byteHash, type, title } = JSON.parse(
      await readFile(join(root, "artifacts", `${id}.json`), "utf8"),
    ) as Partial<Omit<OwnResult, "type">> & { readonly type?: string };
    if (file === undefined || byteHash === undefined) return undefined;
    if (type === "proof") {
      const now = standingNow(await options.standing(file, title ?? ""), byteHash);
      return {
        id: `K-${randomUUID()}`,
        dimension: "locator-validity",
        subject,
        inputs,
        procedure: PROOF,
        performedBy: { id: "claims-page", exposure: "mechanical" },
        outcome: now.state === "proved" ? "pass" : "fail",
        reason:
          now.state === "proved"
            ? `Lean ${now.lean} accepts the proof, and it rests on no axiom beyond Lean's own.`
            : `${title} of ${basename(file)} is not proved as the claim took it.`,
        limitations: [toSay("It does not say whether the theorem states what the claim says.")],
      };
    }
    const found = await options.kept(file, byteHash);
    return {
      id: `K-${randomUUID()}`,
      dimension: "locator-validity",
      subject,
      inputs,
      procedure: KEPT_FILE,
      performedBy: { id: "claims-page", exposure: "mechanical" },
      outcome: found.ok ? "pass" : "fail",
      reason: found.ok
        ? toSay("The kept file is there, and it is what was kept.")
        : found.code === "changed"
          ? `${basename(file)} changed since it was kept.`
          : `${basename(file)} is not in the project.`,
      limitations: [toSay("It does not say whether the result supports the claim.")],
    };
  };

  const proofOf = async ({ file, title, proof }: ClaimDetail["evidence"][number]["target"]) => {
    if (proof === undefined || file === undefined) return {};
    const { state, lean, through } = standingNow(
      await options.standing(file, title ?? ""),
      proof.meaning,
    );
    return {
      proof: {
        state,
        // Whole: it is what a person compares with the claim.
        states: proof.states,
        terms: [...proof.terms],
        ...(lean === undefined ? {} : { lean }),
        ...(through === undefined ? {} : { through: [...through] }),
      },
    };
  };

  const newerOf = (file: string | undefined) => {
    const newer = file === undefined ? undefined : options.newerResult(file);
    return newer === undefined ? {} : { newer: newer.title, newerFile: newer.artifact };
  };
  const oldDataOf = (file: string | undefined) => {
    const old = file === undefined ? undefined : options.oldData(file);
    return old === undefined ? {} : { oldData: [...old.paths] };
  };

  const notebookOf = (file: string | undefined) => {
    const notebook = file === undefined ? undefined : options.notebookOf?.(file);
    return notebook === undefined ? {} : { notebook };
  };

  /** Looks for a passage in the text of its PDF, with no model; `undefined` when the library does not have the PDF. */
  const lookFor = async (
    root: string,
    checkable: CheckableLink,
  ): Promise<CheckRecord | undefined> => {
    const { link } = checkable;
    if ((link.target as { kind?: string } | undefined)?.kind === "artifact")
      return lookForResult(root, checkable);
    const locator = link.locator as Locator | undefined;
    return locator === undefined
      ? undefined
      : checkPassage(options.pdfFile(root, locator.assetId), checkable);
  };

  /**
   * The passage a note or a highlight is on, as the ledger names it, and the library of its reference. The address is the
   * note's own: the page and the exact words (ADR-0006), never something the page sends.
   */
  const passageOf = (note: string, passages: readonly NotedPassage[]) => {
    const passage = passages.find((one) => one.note === note || one.path === note);
    const from = options.libraries().find(({ id }) => passage?.ref.startsWith(`${id}:`));
    if (passage === undefined || from === undefined)
      throw refusal(
        "rejected",
        "evidence is a passage of a reference in the project's libraries, and that note is not on one",
      );
    return {
      from,
      target: { kind: "source" as const, id: passage.ref.slice(from.id.length + 1) },
      locator: {
        assetId: passage.asset,
        selectors: [
          {
            type: "FragmentSelector" as const,
            conformsTo: PDF_FRAGMENT_SPEC,
            value: `page=${passage.page}`,
          },
          ...(passage.quote === undefined
            ? []
            : [{ type: "TextQuoteSelector" as const, exact: passage.quote }]),
        ],
      },
      note: passage.note,
    };
  };

  /**
   * The evidence a person picked, as the ledger keeps it, and the one library it is in. A result is of the project,
   * so it goes into whatever ledger the claim is in, and is admitted there when it is added.
   */
  const evidenceOf = async (
    picked: readonly EvidenceFrom[],
  ): Promise<
    | {
        library: LedgerLibrary | undefined;
        evidence: PickedEvidence[];
      }
    | undefined
  > => {
    if (picked.length === 0) return undefined;
    const passages = await options.passages();
    let library: LedgerLibrary | undefined;
    const evidence: PickedEvidence[] = [];
    const take = async ({
      note,
      result,
      proof,
      relation,
    }: EvidenceFrom): Promise<PickedEvidence> => {
      if ([note, result, proof].filter((one) => one !== undefined).length !== 1)
        throw refusal("rejected", "evidence is one passage, one result or one proof");
      if (proof !== undefined) return { relation, result: await ownProof(proof) };
      if (result !== undefined) {
        const own = options.result(result);
        if (own === undefined)
          throw refusal("rejected", "that result is not one the project keeps");
        return { relation, result: own };
      }
      const { from, ...passage } = passageOf(note as string, passages);
      if (library !== undefined && library.id !== from.id)
        throw refusal(
          "rejected",
          "a claim rests on the references of one library, and these are in {one} and {other}",
          { one: library.id, other: from.id },
        );
      library = from;
      return { relation, ...passage };
    };
    for (const one of picked) evidence.push(await take(one));
    return { library, evidence };
  };
  /** A result as the ledger of one library names it: the source it was read from is there only when it is of that library. */
  const resultIn = ({ id }: LedgerLibrary, { source, ...own }: OwnResult): OwnResult => ({
    ...own,
    ...(source?.startsWith(`${id}:`) ? { source: source.slice(id.length + 1) } : {}),
  });
  /** A theorem as a ledger records it; only one that is proved now can be under a claim. */
  const ownProof = async ({ path, name }: { path: string; name: string }): Promise<OwnProof> => {
    const { lean, meaning, states, terms } = provedNow(
      { path, name },
      await options.standing(path, name),
    );
    return {
      id: `${PROOF_ID}${sha256Hex(JSON.stringify([path, name, meaning, states])).slice("sha256:".length, 23)}`,
      title: name,
      type: "proof",
      file: path,
      byteHash: meaning,
      states,
      terms,
      lean,
    };
  };
  /** Adds it to a claim that a library holds, which has to be the library of the evidence. */
  const add = async (
    holder: LedgerLibrary,
    id: string,
    picked: Awaited<ReturnType<typeof evidenceOf>>,
  ): Promise<void> => {
    if (picked === undefined) return;
    if (picked.library !== undefined && picked.library.id !== holder.id)
      throw refusal(
        "rejected",
        "{id} is kept in {holder}, and a claim rests on the references of its own library: that passage is in {library}",
        { id, holder: holder.id, library: picked.library.id },
      );
    await write(async () => {
      const evidence: NewEvidence[] = [];
      for (const one of picked.evidence) {
        if (!("result" in one)) {
          evidence.push(one);
          continue;
        }
        evidence.push({
          relation: one.relation,
          ...(await admitResult(
            holder.root,
            one.result.type === "proof" ? one.result : resultIn(holder, one.result),
            by(),
          )),
        });
      }
      await addEvidence(
        holder.root,
        id,
        evidence,
        async (link) => {
          const check = await lookFor(holder.root, link);
          if (check === undefined) throw noPdf();
          return check;
        },
        by(),
      );
    });
  };

  /** The ids of the claims that rest on each reference, by qualified ref: a library's ledger names its own sources. */
  const claimsByReference = async (
    libraries: readonly { readonly id: string; readonly root: string }[],
  ): Promise<ReadonlyMap<string, readonly string[]>> => {
    const found = new Map<string, readonly string[]>();
    for (const { id, root } of libraries) {
      const book = await ClaimBook.open(root);
      if (book === undefined) continue;
      const catalog = LibraryCatalog.open(root);
      for (const [sourceId, claims] of book.claimsBySource()) {
        const ref = `${id}:${catalog.resolve(sourceId)}`;
        found.set(ref, [...new Set([...(found.get(ref) ?? []), ...claims])].sort());
      }
    }
    return found;
  };

  return {
    claimsByReference,
    /** Open problems are of the same ledgers, and are written by the same rules (ADR-0017). */
    problems: createProblems({
      libraries: () => {
        const libraries = options.libraries();
        follow(libraries.map(({ root }) => root));
        return libraries;
      },
      writable,
      write,
      by,
      referenceOf,
      shortName: (ref) => options.shortName?.(ref),
      themes: ({ root }) => themesByRef(root),
      passages: async (notes) => {
        const passages = await options.passages();
        return notes.map((note) => passageOf(note, passages));
      },
      look: (root) => async (link) => {
        const check = await lookFor(root, link);
        if (check === undefined) throw noPdf();
        return check;
      },
    }),

    /**
     * Admits one number of a result for the text, and the result with it (ADR-0084 decision 7). No claim says which library: one
     * that has the number already answers; else it is the library an estimate was read from, so that it falls with its source,
     * then one that has the result, then the first that can be written in, as `\\kqvalue` looks for it in path order.
     */
    async keepValue(result: OwnResult, value: OwnValue): Promise<void> {
      const libraries = options.libraries();
      const [first] = libraries;
      if (first === undefined)
        throw refusal("rejected", "a number is kept in a library, and the project has none");
      const held: LedgerLibrary[] = [];
      for (const library of libraries) {
        if (await holdsArtifact(library.root, value.id)) {
          if (library.readOnly) return;
          await write(() => admitValue(library.root, resultIn(library, result), value, by()));
          return;
        }
        if (await holdsArtifact(library.root, result.id)) held.push(library);
      }
      const from = libraries.filter(({ id }) => result.source?.startsWith(`${id}:`));
      const library =
        [...from, ...held, ...libraries].find(({ readOnly }) => !readOnly) ?? writable(first);
      await write(() => admitValue(library.root, resultIn(library, result), value, by()));
    },

    /** The claims that rest on one reference, with the state of each check. */
    async claimsOn(
      libraries: readonly { readonly id: string; readonly root: string }[],
      qualifiedRef: string,
    ): Promise<Methods["library.source.uses"]["result"]["claims"]> {
      const library = libraries.find(({ id }) => qualifiedRef.startsWith(`${id}:`));
      const book = library === undefined ? undefined : await ClaimBook.open(library.root);
      if (library === undefined || book === undefined) return [];
      const named = book.claimsBySource();
      const ids = LibraryCatalog.open(library.root)
        .idsOf(qualifiedRef.slice(library.id.length + 1))
        .flatMap((id) => named.get(id) ?? [])
        .filter((id, at, all) => all.indexOf(id) === at)
        .sort();
      const claims = await Promise.all(ids.map((id) => book.claim(id)));
      return claims.flatMap((claim) =>
        claim === undefined ? [] : [{ id: claim.id, text: cut(claim.text), states: claim.states }],
      );
    },

    /** The claims, and the open problems, that have a passage made from each note, by the id of the note. */
    async claimsByNote(): Promise<ReadonlyMap<string, readonly { id: string; text: string }[]>> {
      const found = new Map<string, readonly { id: string; text: string }[]>();
      const add = (note: string, { id, text }: { id: string; text: string }) =>
        found.set(note, [...(found.get(note) ?? []), { id, text: cut(text) }]);
      for (const { root } of options.libraries()) {
        for (const [note, claims] of (await ClaimBook.open(root))?.claimsByNote() ?? [])
          for (const claim of claims) add(note, claim);
        for (const problem of await readProblems(root))
          for (const note of new Set(problem.links.flatMap((link) => link.note ?? [])))
            add(note, problem);
      }
      return found;
    },

    async passages(): Promise<Methods["ledger.passages"]["result"]> {
      const passages = (await options.passages()).flatMap(({ asset: _, quote, text, ...one }) => {
        const source = options.sourceName(one.ref);
        return source === undefined
          ? []
          : [
              {
                ...one,
                source,
                ...(quote === undefined ? {} : { quote: cut(quote) }),
                ...(text === undefined ? {} : { text: cut(text) }),
              },
            ];
      });
      return {
        passages: passages.sort((a, b) => a.source.localeCompare(b.source) || a.page - b.page),
      };
    },

    async claims(): Promise<Methods["ledger.claims"]["result"]> {
      const books = await open();
      const rows: ClaimRow[] = [];
      const kinds: Record<string, number> = {};
      const damaged: Methods["ledger.claims"]["result"]["damaged"][number][] = [];
      let truncated = false;
      for (const { book } of books) {
        const read = await book.claims();
        for (const { current, recorded, ...one } of await book.damaged())
          damaged.push({
            ...one,
            recorded: cut(recorded),
            ...(current === undefined ? {} : { current: cut(current.text) }),
          });
        truncated ||= read.truncated;
        for (const row of read.rows) if (!rows.some((seen) => seen.id === row.id)) rows.push(row);
        for (const [kind, count] of Object.entries(book.kinds()))
          kinds[kind] = (kinds[kind] ?? 0) + count;
      }
      const standing = options.plan.standings();
      return {
        truncated,
        claims: rows.map((row) => {
          const plan = standing(row.id);
          return { ...shortened(row), ...(plan === undefined ? {} : { plan }) };
        }),
        counts: countClaims(rows, kinds),
        damaged,
      };
    },

    /** The accepted claims whole, with what each rests on. A draft says nothing yet to anybody else. */
    async accepted(): Promise<readonly AcceptedClaim[]> {
      const found = new Map<string, AcceptedClaim>();
      const own = new Set((await options.passages()).map(({ note }) => note));
      const from = new Map<string, string[]>();
      for (const [note, claims] of await this.claimsByNote())
        for (const { id } of claims) from.set(id, [...(from.get(id) ?? []), note]);
      for (const { book, library } of await open())
        for (const { id, status } of (await book.claims()).rows) {
          if (status !== "promoted" || found.has(id)) continue;
          const claim = await book.claim(id);
          if (claim === undefined) continue;
          found.set(id, {
            text: claim.text,
            elsewhere: from.has(id) && !(from.get(id) ?? []).some((note) => own.has(note)),
            evidence: claim.evidence.map(({ relation, page, quote, target }) => ({
              relation,
              ...(page === undefined ? {} : { page }),
              ...(quote === undefined ? {} : { quote }),
              ...(target.retracted === undefined ? {} : { retracted: target.retracted }),
              ...(target.kind === "source"
                ? referenceOf(library, target)
                : { title: target.title ?? target.id }),
            })),
          });
        }
      return [...found.values()];
    },

    async waiting(): Promise<Methods["ledger.waiting"]["result"]> {
      const claims: Methods["ledger.waiting"]["result"]["claims"][number][] = [];
      for (const { book, library } of await open()) {
        // Nobody here can check a claim of a library that is only read.
        if (library.readOnly) continue;
        for (const {
          id,
          looked = "",
          retractedAt = "",
          lostAt = "",
          files,
          proofs,
        } of book.changesOfClaims()) {
          const newerAt = files.map((file) => options.newerResult(file)?.keptAt ?? "");
          const dataAt = files.map((file) => options.oldData(file)?.at ?? "");
          const proofAt = await Promise.all(
            proofs.map(async ({ file, name, meaning }) => {
              const now = await options.standing(file, name);
              return standingNow(now, meaning).state === "proved" ? "" : (now.at ?? "");
            }),
          );
          const why = (
            [
              ["retracted", retractedAt],
              ["newer", newerAt.sort().at(-1) ?? ""],
              ["data", dataAt.sort().at(-1) ?? ""],
              ["lost", lostAt],
              ["proof", proofAt.sort().at(-1) ?? ""],
            ] as const
          ).filter(([, at]) => at > looked);
          if (why.length > 0 && !claims.some((one) => one.id === id))
            claims.push({
              id,
              why: why.map(([reason]) => reason),
              since: why
                .map(([, at]) => at)
                .sort()
                .at(-1) as string,
            });
        }
      }
      return { claims };
    },

    async claim(id: string): Promise<Methods["ledger.claim"]["result"]> {
      for (const { book, library } of await open()) {
        const found: ClaimDetail | undefined = await book.claim(id);
        if (found === undefined) continue;
        const plan = options.plan.of(
          id,
          found.evidence.flatMap(({ target: { file } }) =>
            file === undefined ? [] : (options.keptAt(file) ?? []),
          ),
        );
        return {
          ...shortened(found),
          ...(plan === undefined ? {} : { plan }),
          evidence: await Promise.all(
            found.evidence.map(
              async ({ compared, target: { proof, ...target }, validity, ...line }) => ({
                ...line,
                validity: {
                  ...validity,
                  ...(validity.reason === undefined
                    ? {}
                    : { reason: inPlainWords(validity.reason) }),
                },
                ...(compared === undefined
                  ? {}
                  : {
                      compared: { ...compared, reason: cut(compared.reason), ...you(compared.by) },
                    }),
                target: {
                  ...target,
                  ...(proof === undefined ? {} : await proofOf({ ...target, proof })),
                  ...(target.kind === "source" ? referenceOf(library, target) : {}),
                  ...(target.file === undefined || options.keptPlace === undefined
                    ? {}
                    : { file: options.keptPlace(target.file) }),
                  ...newerOf(target.file),
                  ...oldDataOf(target.file),
                  ...notebookOf(target.file),
                },
                ...(line.quote === undefined ? {} : { quote: cut(line.quote) }),
              }),
            ),
          ),
          checks: found.checks.map((line) => ({
            ...line,
            reason: cut(inPlainWords(line.reason)),
            limitations: line.limitations.map(inPlainWords),
            ...you(line.by),
            ...(line.dimension === "locator-validity" && !RULES.has(line.procedure)
              ? { older: true as const }
              : {}),
          })),
          comments: found.comments.map((line) => ({ ...line, ...you(line.by) })),
          searches: found.searches.map((line) => ({ ...line, ...you(line.by) })),
          versions: found.versions.map((line) => ({ ...line, ...you(line.by) })),
          findingList: found.findingList.map((line) => ({
            ...line,
            reason: cut(line.reason),
            ...you(line.by),
          })),
        };
      }
      throw refusal("not_found", "no claim {id}", { id });
    },

    async records(): Promise<Methods["ledger.records"]["result"]> {
      const result = {
        sources: [] as Methods["ledger.records"]["result"]["sources"][number][],
        runs: [] as Methods["ledger.records"]["result"]["runs"][number][],
        results: [] as Methods["ledger.records"]["result"]["results"][number][],
      };
      for (const { book, library } of await open()) {
        const catalog = LibraryCatalog.open(library.root);
        const read = new Map<string, ClaimBasis>();
        for (const one of book.basis("source")) {
          const id = catalog.resolve(one.id);
          const same = read.get(id);
          read.set(id, {
            ...one,
            ...same,
            id,
            name: one.id === id ? one.name : (same?.name ?? id),
            claims: [...new Set([...(same?.claims ?? []), ...one.claims])].sort(),
          });
        }
        for (const { id, name, claims, retracted } of read.values())
          result.sources.push({
            ref: `${library.id}:${id}`,
            // One the ledger has no name for is called by its id: the library knows better.
            name: cut(name === id ? (options.sourceName(`${library.id}:${id}`) ?? id) : name),
            claims,
            ...(retracted === undefined
              ? {}
              : { retracted: { reason: cut(retracted.reason), ...you(retracted.by) } }),
          });
        for (const { id, name, claims, repeated } of book.basis("run"))
          result.runs.push({
            id,
            name: cut(name),
            claims,
            ...(repeated === undefined ? {} : { repeated }),
          });
        for (const { id, name, claims, madeBy } of book.basis("artifact"))
          result.results.push({
            id,
            name: cut(name),
            claims,
            ...(madeBy === undefined ? {} : { madeBy }),
          });
      }
      return result;
    },

    async save({
      id,
      text,
      scope,
      falseIf,
      evidence = [],
      without = [],
      plan,
    }: Methods["ledger.claim.save"]["params"]): Promise<{ id: string }> {
      if (text.trim() === "") throw refusal("rejected", "a claim needs a sentence");
      if (plan !== undefined) options.plan.assertKnown(plan);
      const marked = async (claim: string) => {
        if (plan !== undefined) await write(() => options.plan.mark(claim, plan));
      };
      const picked = await evidenceOf(evidence);
      if (id !== undefined) {
        const holder = await holding(id);
        for (const one of without) await write(() => removeEvidence(holder.root, id, one));
        await add(holder, id, picked);
        await write(() => reviseClaim(holder.root, id, { text, scope, falseIf }, by()));
        await marked(id);
        return { id };
      }
      const libraries = options.libraries();
      const first = libraries[0];
      if (first === undefined)
        throw refusal("rejected", "a claim is kept in a library, and the project has none");
      const holder =
        picked?.library === undefined
          ? (libraries.find((library) => !library.readOnly) ?? writable(first))
          : writable(picked.library);
      const taken: string[] = [];
      for (const { book } of await open())
        taken.push(...(await book.claims()).rows.map((row) => row.id));
      const next = nextClaimId(taken);
      await write(() => writeDraft(holder.root, next, { text, scope, falseIf }, options.actor()));
      try {
        await add(holder, next, picked);
      } catch (error) {
        // The person is still in the window that writes it: nothing is left behind.
        discardDraft(holder.root, next);
        throw error;
      }
      await marked(next);
      return { id: next };
    },

    async evidence({
      id,
      evidence,
    }: Methods["ledger.claim.evidence"]["params"]): Promise<Record<string, never>> {
      const picked = await evidenceOf([evidence]);
      await add(await holding(id), id, picked);
      return {};
    },

    async compare({
      id,
      evidence,
      same,
      different = "",
    }: Methods["ledger.claim.compare"]["params"]): Promise<Record<string, never>> {
      const { root } = await holding(id);
      if (!same && different.trim() === "")
        throw refusal("rejected", "say what is different in the theorem");
      await write(() =>
        compareEvidence(
          root,
          id,
          evidence,
          same
            ? { outcome: "pass", reason: "The theorem states what the claim says." }
            : { outcome: "fail", reason: different.trim() },
          by(),
        ),
      );
      return {};
    },

    async comment(id: string, text: string): Promise<Record<string, never>> {
      const { root } = await holding(id);
      await write(() => addComment(root, id, text, by()));
      return {};
    },

    async searched(id: string, where: string): Promise<Record<string, never>> {
      const { root } = await holding(id);
      await write(() => addSearch(root, id, where, by()));
      return {};
    },

    async mark({
      id,
      comment,
      status,
    }: Methods["ledger.claim.comment.mark"]["params"]): Promise<Record<string, never>> {
      const { root } = await holding(id);
      await write(() => markComment(root, id, comment, status, by()));
      return {};
    },

    async accept(id: string): Promise<Record<string, never>> {
      const { root } = await holding(id);
      await write(() => acceptDraft(root, id, by()));
      return {};
    },

    async discard(id: string): Promise<Record<string, never>> {
      const { root } = await holding(id);
      await write(() => discardDraft(root, id));
      return {};
    },

    async check({
      id,
      dimension,
      outcome,
      reason,
      limitation,
    }: Methods["ledger.claim.check"]["params"]): Promise<Record<string, never>> {
      const { root } = await holding(id);
      const limits = limitation?.trim() ?? "";
      await write(() =>
        recordCheck(
          root,
          id,
          {
            dimension,
            outcome,
            // A check says why (ADR-0001); one with no words says that.
            reason: reason.trim() === "" ? "No reason given." : reason.trim(),
            limitations: limits === "" ? [] : [limits],
          },
          by(),
        ),
      );
      return {};
    },

    /** What a model found when it checked a claim, let in by the person who was asked. */
    async checked({ id, ...found }: ClaimCheck, model: string): Promise<void> {
      const { root } = await holding(id);
      await write(() => recordCheck(root, id, { ...found, model }, by()));
    },

    async look(id: string): Promise<Methods["ledger.claim.look"]["result"]> {
      const { root } = await holding(id);
      let looked = 0;
      let missing = 0;
      for (const link of await linksOf(root, id)) {
        const check = await lookFor(root, link);
        if (check === undefined) {
          missing++;
          continue;
        }
        await write(() => recordPassageCheck(root, id, check, by()));
        looked++;
      }
      return { looked, missing };
    },

    async settle(id: string, keep: boolean): Promise<Record<string, never>> {
      const { root } = await holding(id);
      await write(() => settleDamage(root, id, keep, by()));
      return {};
    },

    async retract(ref: string, reason: string): Promise<Record<string, never>> {
      const library = options.libraries().find(({ id }) => ref.startsWith(`${id}:`));
      const sourceId = library === undefined ? "" : ref.slice(library.id.length + 1);
      const book = library === undefined ? undefined : await ClaimBook.open(library.root);
      const ids = library === undefined ? [] : LibraryCatalog.open(library.root).idsOf(sourceId);
      if (library === undefined || !book?.basis("source").some(({ id }) => ids.includes(id)))
        throw refusal("not_found", "no claim rests on {ref}", { ref });
      await this.markSource(writable(library), sourceId, reason);
      return {};
    },

    /** Marks a source as retracted in the ledger of its library, whether or not a claim rests on it. */
    async markSource(library: { readonly root: string }, sourceId: string, reason: string) {
      // A claim names the record it was made on, so every record the reference is made of is marked.
      for (const id of LibraryCatalog.open(library.root).idsOf(sourceId))
        await write(() => retractSource(library.root, id, reason, by()));
    },

    /** The ids of the claims whose evidence names this very record of a library. */
    async claimsNaming(root: string, sourceId: string): Promise<readonly string[]> {
      return (await ClaimBook.open(root))?.claimsBySource().get(sourceId) ?? [];
    },

    close(): void {
      clearTimeout(timer);
      for (const { watcher } of watchers.values()) watcher.close();
      watchers.clear();
    },
  };
}
