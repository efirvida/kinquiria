/**
 * The Manuscript view's server side (ADR-0013 decisions 4, 5, 7 and 20; #184): the `.tex` files,
 * a person's own saves, the agent's proposals and the person's decision on them. Every path is
 * confined to the project by the harness's `workspacePath`. The agent never writes a manuscript
 * here: it proposes, a person decides, and a stale proposal applies nothing. Revisions are the
 * `sha256:…` of the file's bytes, the form proposals record. The only process started here is the
 * build (`manuscript-build.ts`: latexmk, Tectonic or a plain engine from `PATH`, ADR-0066 settlement 5 and its second amendment).
 */

import { randomBytes } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { copyFile, lstat, mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, normalize, relative } from "node:path";
import { gunzipSync } from "node:zlib";
import { isReferenceId, layoutRelative, type ProposalRepeat } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { personActorId } from "@kinquiria/core/person";
import { slashed } from "@kinquiria/core/slashes";
import {
  DEFINITIONS_INPUT,
  declaredLanguage,
  decodeText,
  hasDocument,
  languageCode,
  outlineOf,
  sameLanguage,
  scanLabels,
  type TextAnchor,
  titleOf,
} from "@kinquiria/formats";
import {
  isBlocked,
  MANUSCRIPT_PROMPT_VERSION,
  type ManuscriptPort,
  moveProposals,
  type NoteLibrary,
  proposeChange,
  suggestChange,
  withdrawSuggestion,
} from "@kinquiria/harness";
import { detectLanguage, UNDETERMINED } from "@kinquiria/library";
import {
  type BibliographyOutcome,
  type Citable,
  unknownKeys,
  writeBibliography,
} from "./bibliography.js";
import { type Collected, collectCitations, scanCitations } from "./citations-scan.js";
import { createDocumentService, type DocumentService, revisionOf } from "./documents.js";
import { domainAsync, InvalidParams, notFound, refusal } from "./errors.js";
import { errno } from "./file-io.js";
import {
  type FlatManuscript,
  flatten,
  folderNameOf,
  pdfBeside,
  writeFolder,
} from "./flat-manuscript.js";
import { isDocument } from "./folder-look.js";
import { createFileKeeper } from "./keep-file.js";
import { citeResolvers, type PrintedPageOf, passageNames } from "./kq-cite.js";
import { figureResolvers } from "./kq-figures.js";
import { type PreprocessOutcome, preprocessReferences } from "./kq-preprocess.js";
import {
  definitionsState,
  figureChoices,
  insertable,
  noteChoices,
  passageChoices,
  tableChoices,
  valueChoices,
} from "./kq-references.js";
import { tableResolvers } from "./kq-tables.js";
import { valueResolvers } from "./kq-values.js";
import { unprintableOf } from "./latex-printable.js";
import {
  chooseTool,
  ENGINES,
  type Engine,
  errorLines,
  includeFolders,
  LONG_LINES,
  lackedTexFiles,
  magicEngine,
  type Route,
  runSequence,
  systemToolchain,
  TECTONIC_NETWORK,
  type Toolchain,
  unavailableReason,
  type Wanted,
} from "./manuscript-build.js";
import { createManuscriptComments } from "./manuscript-comments.js";
import { createManuscriptNotes } from "./manuscript-notes.js";
import { manuscriptOverview } from "./manuscript-overview.js";
import type { Methods } from "./methods.js";
import { pathAfter } from "./path-after.js";
import { createSigner, type Signer } from "./person.js";
import { confineToProject, type ProjectPath } from "./project-path.js";
import { createProjectScanner, type ProjectScanner } from "./project-scan.js";
import { readReferences } from "./reference-index.js";
import {
  createSuggestionsService,
  type ProposalRow,
  type SuggestionsService,
} from "./suggestions.js";
import { forward, inverse, parseSyncTex, type SyncTex } from "./synctex.js";
import { installBiber, installTexFiles, type SystemName, thisSystem } from "./system-install.js";
import type { TectonicTool } from "./tectonic-tool.js";
import { allLacked, createTexShelf } from "./tex-lacks.js";
import { readViewerSettings } from "./viewers.js";
import { makeWord, pandocAt, wordNameOf } from "./word-manuscript.js";

const MAX_TEX_BYTES = 8 * 1024 * 1024;
/** A part of a document looks for its manuscript among this many documents at most. */
const MAX_ROOTS_TRIED = 24;
/** The SyncTeX of a book of a thousand pages is some tens of megabytes unpacked. */
const MAX_SYNC_BYTES = 256 * 1024 * 1024;
/** The preamble is where `\title` is; reading further for a list row would be wasted work. */
const TITLE_SCAN_BYTES = 64 * 1024;

/** The manuscript of the project: the one named in it, else the first that LaTeX builds, else the first file. */
const paperOf = ({ files, main }: Methods["manuscript.list"]["result"]): string | undefined =>
  main ?? (files.find((file) => file.document) ?? files[0])?.path;

type Failed = Extract<Methods["manuscript.build"]["result"], { status: "failed" }>;

export type CitedSource = Pick<
  Methods["library.sources"]["result"]["rows"][number],
  "qualifiedRef" | "sourceId" | "title" | "citeKey"
> & { readonly firstAuthor?: string | undefined; readonly year?: number | undefined };

export interface ManuscriptServiceOptions {
  readonly projectDir: string;
  /** Workspace-relative proposals directory. Default `proposals`, the harness's. */
  readonly proposalsRoot?: string;
  readonly now: () => Date;
  readonly changed: (path: string, revision: string) => void;
  /** A comment or a suggestion on this manuscript was made, changed or decided. */
  readonly reviewChanged?: (path: string) => void;
  /** What the records say was done, as the methods of a manuscript, each part with its LaTeX. */
  readonly fromRecords?: (
    path: string,
  ) => Promise<readonly { readonly id: string; readonly title: string; readonly text: string }[]>;
  /** Slides or a poster begun from a manuscript, as text (ADR-0098). */
  readonly talk?: (
    params: Methods["manuscript.talk"]["params"],
  ) => Promise<Methods["manuscript.talk"]["result"]>;
  /** Every source of the project's libraries with the key it is cited by. */
  readonly sources?: () => readonly CitedSource[];
  /** The project's suggestions, on any file. Without them the service makes its own for the manuscripts. */
  readonly suggestions?: SuggestionsService;
  /** Who is at the keyboard, and the names of people. Default: the user of this computer. */
  readonly signer?: Signer;
  /** Whether the agent may put the person's text in another language (ADR-0022 decision 6). Default: it may. */
  readonly translates?: () => boolean;
  /** The languages of the project, as its descriptor says them. */
  readonly languages?: () => readonly string[];
  /**
   * The voice of the project (ADR-0080). `textFor`: what the person saved for a manuscript, given to the agent with its text.
   * `repeated`: what a suggested text repeats from a source and the text it replaces did not.
   */
  readonly voice?: {
    textFor(path: string): Awaited<ReturnType<ManuscriptPort["read"]>>["voice"];
    repeated(replacement: string, replaced: string): Promise<readonly ProposalRepeat[]>;
  };
  /** The project's document service. Without one the service makes its own and reports saves through `changed`. */
  readonly documents?: DocumentService;
  /** Where builds put their files, project-relative: the application's hidden folder for the project plus `build`. */
  readonly buildRoot?: string;
  /**
   * The project's sources by citation key. With it the build writes the generated `refs.bib` before the tool runs
   * (M2 of Phase M); without it the build writes no bibliography.
   */
  readonly citable?: () => Citable;
  /** What the page of a passage prints as its number. */
  readonly printedPageOf?: PrintedPageOf;
  /**
   * The folders of the project's libraries that may hold a ledger, in path order (ADR-0016: a library keeps its own).
   * `\kqvalue` is resolved against them (M4e of Phase M); without it no value resolves.
   */
  /** The libraries of the project, whose public notes are references too (ADR-0063). */
  readonly libraries?: () => readonly NoteLibrary[];
  readonly ledgerRoots?: () => readonly string[];
  /** The same, and whether each can be written in: a number of a kept table is admitted in one (ADR-0084 decision 7). */
  readonly ledgers?: () => readonly { readonly readOnly: boolean }[];
  /** Finds and runs latexmk or Tectonic. Default: `PATH` of `env` and real processes. */
  readonly toolchain?: Toolchain;
  /**
   * The Tectonic the application manages (ADR-0066 second amendment): the route when nothing is found on `PATH`, or when a
   * request names `tectonic`. Its package cache is the application's own folder. Without it the build looks at `PATH` only.
   */
  readonly managed?: Pick<TectonicTool, "binary" | "cacheDir">;
  /** The Pandoc of the application, when it is on this computer. */
  readonly pandoc?: () => Promise<string | undefined>;
  readonly env?: Readonly<Record<string, string | undefined>>;
  /**
   * The engine the person stored in the settings (project, else user), or `undefined` when none was stored. A build with
   * no engine in the request and none in the manuscript's magic comment takes it.
   */
  /** The shared walk that finds the project's files by type; one of its own, without a cache, when absent. */
  readonly scanner?: ProjectScanner;
  readonly storedEngine?: () => Engine | undefined;
  /** Whether the person chose the application's Tectonic over the LaTeX of the computer (`manuscript.latex`). */
  readonly prefersManaged?: () => boolean;
  /** The system this runs on, for the commands that install what a document lacks. Default: this one. */
  readonly system?: SystemName;
  /** The longest a build may run. Default 5 minutes. */
  readonly timeoutMs?: number;
  /** The most log bytes kept (the last ones). Default 256 KiB. */
  readonly maxLogBytes?: number;
  /** The names of the project's notes that are in a library: a new note takes none of them. */
  readonly takenNotes?: () => ReadonlySet<string>;
  /** Ends running builds, as when the server closes. */
  readonly signal?: AbortSignal;
}

/** Where a build writes, inside the application's folder. */
export const DEFAULT_BUILD_ROOT = layoutRelative("build");
const BUILD_TIMEOUT_MS = 5 * 60 * 1000;
const BUILD_LOG_BYTES = 256 * 1024;

const isTex = (path: string) => extname(path).toLowerCase() === ".tex";

/** The language of a passage, read from its words without its commands and formulas; undefined when it cannot be told. */
function languageOf(tex: string): string | undefined {
  const words = tex.replace(/\$[^$]*\$|\\[a-zA-Z]+\*?(?:\[[^\]]*\]|\{[^{}]*\})*|[~{}%\\]/g, " ");
  const language = detectLanguage(words);
  // Only the languages research is usually written in: a rare one is more often a wrong reading of a short text.
  return language === UNDETERMINED || language.length !== 2 ? undefined : language;
}

/** The language a change puts a passage in, when nobody said it; only long passages are sure enough to refuse one. */
function otherLanguage(quote: string, replacement: string): string | undefined {
  if (Math.min(quote.length, replacement.length) < 120) return undefined;
  const [from, to] = [languageOf(quote), languageOf(replacement)];
  return from === undefined || from === to ? undefined : to;
}

const valuesClosed = (ledgers: readonly { readonly readOnly: boolean }[]) =>
  ledgers.length === 0
    ? { closed: "no_library" as const }
    : ledgers.every(({ readOnly }) => readOnly)
      ? { closed: "read_only" as const }
      : {};

export function createManuscriptService(options: ManuscriptServiceOptions) {
  const scanner = options.scanner ?? createProjectScanner({ projectDir: options.projectDir });
  const documents =
    options.documents ??
    createDocumentService({
      projectDir: options.projectDir,
      changed: (paths, revisions) => {
        for (const path of paths) options.changed(path, revisions[path] as string);
      },
    });

  const confine = (path: string): ProjectPath => {
    const place = confineToProject(options.projectDir, path, "files");
    if (!isTex(place.target)) throw refusal("rejected", "not a .tex file");
    return place;
  };

  const signer = options.signer ?? createSigner(personActorId);
  const reviewChanged = (path: string) => options.reviewChanged?.(path);
  const suggestions =
    options.suggestions ??
    createSuggestionsService({
      projectDir: options.projectDir,
      ...(options.proposalsRoot === undefined ? {} : { proposalsRoot: options.proposalsRoot }),
      now: options.now,
      documents,
      signer,
      changed: reviewChanged,
    });
  const reviewed = {
    projectDir: options.projectDir,
    signer,
    now: options.now,
    changed: reviewChanged,
    textOf: (path: string) => {
      try {
        return readFileSync(confine(path).target, "utf8");
      } catch {
        return undefined;
      }
    },
  };
  const comments = createManuscriptComments(reviewed);
  const notes = createManuscriptNotes({
    ...reviewed,
    taken: () => options.takenNotes?.() ?? new Set(),
    wrote: documents.announce,
  });

  /** The file's bytes, once it is known to be a regular file small enough to hold in memory. */
  async function readTex(target: string): Promise<Buffer> {
    try {
      const stat = await lstat(target);
      if (!stat.isFile()) throw refusal("rejected", "not a file");
      if (stat.size > MAX_TEX_BYTES) throw refusal("rejected", "file too large");
      return await readFile(target);
    } catch (error) {
      if (errno(error) === "ENOTDIR") throw notFound();
      throw error;
    }
  }

  const decode = (bytes: Buffer, cut = false): string => {
    const read = decodeText(bytes, cut);
    if (read === undefined) throw refusal("rejected", "not a text file");
    return read.text;
  };

  const toolchain = options.toolchain ?? systemToolchain(options.env ?? process.env);
  const system = options.system ?? thisSystem(options.env);
  const buildRoot = options.buildRoot ?? DEFAULT_BUILD_ROOT;
  const building = new Set<string>();

  // Saves, decisions and comments touch the same files: one at a time.
  const { serial, where } = suggestions;

  async function list(): Promise<Methods["manuscript.list"]["result"]> {
    return domainAsync(async () => {
      const root = realpathSync(options.projectDir);
      const scanned = await scanner.scan();
      const files: Methods["manuscript.list"]["result"]["files"][number][] = [];
      for (const path of scanned.files.manuscript) {
        const bytes = await readFile(join(root, path)).catch(() => undefined);
        if (bytes === undefined) continue; // Gone since the scan.
        let title: string | undefined;
        try {
          title = titleOf(decode(bytes.subarray(0, TITLE_SCAN_BYTES), true));
        } catch {
          // Not text: still listed, without a title.
        }
        files.push({
          path,
          ...(title === undefined ? {} : { title }),
          ...(isDocument(bytes.toString("latin1")) ? { document: true as const } : {}),
          bytes: bytes.length,
          revision: revisionOf(bytes),
        });
      }
      // The researcher's main manuscript (ADR-0025): the file the Manuscripts entry opens in Files.
      // A derived location is a folder (the default `manuscript/`); only a file can be the main manuscript.
      const named = readViewerSettings(options.projectDir).manuscriptMain;
      const main =
        named !== undefined && (await lstat(join(root, named)).catch(() => undefined))?.isFile()
          ? named
          : undefined;
      return {
        files,
        ...(main === undefined ? {} : { main }),
        ...(scanned.truncated.manuscript ? { truncated: true as const } : {}),
      };
    });
  }

  async function read(
    params: Methods["manuscript.read"]["params"],
  ): Promise<Methods["manuscript.read"]["result"]> {
    return domainAsync(async () => {
      const bytes = await readTex(confine(params.path).target);
      const text = decode(bytes);
      return { text, revision: revisionOf(bytes), outline: outlineOf(text) };
    });
  }

  function save(
    params: Methods["manuscript.save"]["params"],
  ): Promise<Methods["manuscript.save"]["result"]> {
    return serial(() =>
      domainAsync(async () => {
        const { target, rel } = confine(params.path);
        const bytes = await documents.bytesFor(target, params.text, MAX_TEX_BYTES);
        return documents.commit({
          rel,
          target,
          bytes,
          baseRevision: params.baseRevision,
          limit: MAX_TEX_BYTES,
          tooLarge: () => refusal("rejected", "text too large"),
        });
      }),
    );
  }

  const texProposals = (): ProposalRow[] => suggestions.rows(isTex);

  async function proposals(
    params: Methods["manuscript.proposals"]["params"],
  ): Promise<Methods["manuscript.proposals"]["result"]> {
    return domainAsync(async () => {
      const only = params.path === undefined ? undefined : confine(params.path).rel;
      return { proposals: texProposals().filter((row) => only === undefined || row.path === only) };
    });
  }

  function suggest(
    params: Methods["manuscript.suggest"]["params"],
  ): Promise<Methods["manuscript.suggest"]["result"]> {
    return serial(() =>
      domainAsync(async () => {
        const { rel } = confine(params.path);
        const context = { author: signer.person(), now: options.now };
        for (const id of params.withdrawn) withdrawSuggestion({ ...where, id }, context);
        const ids = params.suggestions.map(
          ({ id, change, anchor }) =>
            suggestChange(
              {
                ...where,
                ...(id === undefined ? {} : { id }),
                target: rel,
                change: { type: "replace", ...change },
                anchor,
              },
              context,
            ).id,
        );
        reviewChanged(rel);
        return { ids };
      }),
    );
  }

  /** A comment is on a manuscript of the project: its path is the one the project gives it. */
  const onManuscript = <P extends { readonly path: string }>(params: P): P => ({
    ...params,
    path: confine(params.path).rel,
  });
  /** Comments are read and written one at a time with the saves they follow. */
  const commenting =
    <P, R>(run: (params: P) => R | Promise<R>) =>
    (params: P) =>
      serial(() => domainAsync(async () => run(params)));
  const done = <P>(run: (params: P) => void) =>
    commenting((params: P) => {
      run(params);
      return {};
    });

  /** The language a manuscript says it is in: that of its preamble, which may be in another of its files. */
  async function manuscriptLanguage(path: string): Promise<string | undefined> {
    return languageIn(await structure({ path }));
  }
  async function languageIn({
    root,
    files,
  }: Pick<Methods["manuscript.structure"]["result"], "root" | "files">): Promise<
    string | undefined
  > {
    for (const file of new Set([root, ...files])) {
      const text = await readTex(confine(file).target).then(decode, () => "");
      const language = declaredLanguage(text);
      if (language !== undefined) return language;
    }
    return undefined;
  }

  /**
   * The language a paragraph put in `to` was in: read from its words, else the one the manuscript says, else the only other one
   * of the project. Undefined when none of them says it, and when they say `to`, which it cannot be.
   */
  async function languageBefore(rel: string, quote: string, to: string) {
    const said = await manuscriptLanguage(rel).catch(() => undefined);
    const read = languageOf(quote);
    // The words say Spanish and the manuscript says Mexican Spanish: the region tells how numbers are written.
    if (read !== undefined) return said !== undefined && sameLanguage(read, said) ? said : read;
    if (said !== undefined) return sameLanguage(said, to) ? undefined : said;
    const others = (options.languages?.() ?? [])
      .flatMap((one) => languageCode(one) ?? [])
      .filter((one) => !sameLanguage(one, to));
    return others.length === 1 ? others[0] : undefined;
  }

  const keepFile = createFileKeeper({
    projectDir: options.projectDir,
    now: options.now,
    ...(options.takenNotes === undefined ? {} : { takenNotes: options.takenNotes }),
  });

  /** What the text can have of the project, each with the exact text that puts it in. */
  const have: ManuscriptPort["have"] = async ({ type, file, query = "", sources }) => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const says = (text: string) => words.every((word) => text.toLowerCase().includes(word));
    if (type === "source" && file === undefined)
      return {
        rows: (options.sources?.() ?? [])
          .filter(({ qualifiedRef, sourceId }) =>
            sources === undefined
              ? true
              : sources.some((one) => one === qualifiedRef || one === sourceId),
          )
          .map(({ qualifiedRef, title, citeKey, firstAuthor, year }) => ({
            id: qualifiedRef,
            title,
            from: [firstAuthor, year].filter(Boolean).join(", "),
            text: `\\cite{${citeKey}}`,
          }))
          .filter((row) => says(`${row.title} ${row.from} ${row.text}`)),
      };
    if ((type === "slides" || type === "poster") && file === undefined) {
      const paper = paperOf(await list());
      if (paper === undefined || options.talk === undefined)
        throw refusal("not_found", "the project has no manuscript");
      const { path: id, text } = await options.talk({ path: paper, kind: type });
      return {
        rows: [{ id, title: `${basename(id)}: a beginning, not a file yet`, from: paper, text }],
      };
    }
    if (type === "methods" && file === undefined) {
      const paper = paperOf(await list());
      if (paper === undefined) throw refusal("not_found", "the project has no manuscript");
      return { rows: (await options.fromRecords?.(paper)) ?? [] };
    }
    const kept = file === undefined ? undefined : await keepFile({ path: file }, "agent");
    const listed =
      type === "methods" || type === "source" || type === "slides" || type === "poster"
        ? undefined
        : type;
    const rows = insertable(await references({ type: kept?.type ?? listed ?? "table" }));
    const paper = paperOf(await list());
    const defined =
      paper === undefined ||
      (await definitionsState(options.projectDir, confine(paper).target)).inputs;
    return {
      rows: rows.filter((row) =>
        kept === undefined ? says(`${row.title} ${row.from ?? ""}`) : row.id === kept.reference,
      ),
      ...(defined ? {} : { definitions: { path: paper, line: DEFINITIONS_INPUT } }),
    };
  };

  /** A citation the text would have and nothing answers for: it would be printed as a question mark. */
  async function refuseUnknownKeys(rel: string, quote: string, replacement: string) {
    const { citable } = options;
    if (citable === undefined) return;
    const had = scanCitations(quote).keys;
    const added = scanCitations(replacement).keys.filter((key) => !had.includes(key));
    if (added.length === 0) return;
    const { root } = await structure({ path: rel });
    const unknown = await unknownKeys(added, {
      projectDir: options.projectDir,
      manuscript: confine(root).target,
      citable,
    });
    if (unknown.length > 0)
      throw new Error(
        `no source of the libraries and no bibliography of this manuscript has the citation key ${unknown.join(", ")}: take the key of each source from manuscript_have, with the type source`,
      );
  }

  /** The door of a conversation with the agent; `said`: what the person wrote in it, as they wrote it; `model`: who answers. */
  const portFor = (
    said: () => readonly string[],
    model: () => string | undefined = () => undefined,
  ): ManuscriptPort => ({
    list: async () => (await list()).files.map((file) => file.path),
    overview: async (path) => {
      const { citable } = options;
      const [whole, lacking] = await Promise.all([structure({ path }), lacks({ path })]);
      return manuscriptOverview({
        projectDir: options.projectDir,
        structure: whole,
        lacks: lacking,
        unknown: async (keys) =>
          citable === undefined
            ? []
            : unknownKeys(keys, {
                projectDir: options.projectDir,
                manuscript: confine(whole.root).target,
                citable,
              }),
      });
    },
    read: async (path) => {
      const { rel, target } = /\.bib$/i.test(path)
        ? confineToProject(options.projectDir, path, "files")
        : confine(path);
      const voice = options.voice?.textFor(rel);
      return {
        path: rel,
        text: decode(await readTex(target)),
        ...(voice === undefined ? {} : { voice }),
      };
    },
    have,
    suggest: ({ path, quote, prefix, suffix, replacement, why, asked, language }) =>
      serial(async () => {
        const flat = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
        // A letter or a word is in any message and asks for nothing: it is their whole message, or a phrase of it.
        const asks = (text: string, words: string) =>
          text === words || (words.length >= 8 && words.includes(" ") && text.includes(words));
        if (asked !== undefined && !said().some((text) => asks(flat(text), flat(asked))))
          throw new Error(
            "asked must be the phrase the person wrote in this conversation, exactly as they wrote it",
          );
        const { rel } = confine(path);
        await refuseUnknownKeys(rel, quote, replacement);
        if (options.translates?.() === false && (language ?? otherLanguage(quote, replacement)))
          throw new Error(
            "the person turned translation off for this project, in Settings > Writing: suggest nothing in another language, and tell them so",
          );
        const own = language === undefined ? undefined : await languageBefore(rel, quote, language);
        // Beside the limits of a rewording (ADR-0022): words of a source are not the person's to accept (ADR-0080 decision 6).
        const repeats = (await options.voice?.repeated(replacement, quote)) ?? [];
        const view = await proposeChange(
          {
            ...where,
            target: rel,
            change: { type: "replace", quote, prefix, suffix, replacement },
            rationale: why,
            ...(asked === undefined ? {} : { asked }),
            ...(language === undefined ? {} : { language }),
            ...(own === undefined ? {} : { sourceLanguage: own }),
            promptVersion: MANUSCRIPT_PROMPT_VERSION,
            repeats,
            ...((by) => (by === undefined ? {} : { model: by }))(model()),
          },
          { now: options.now },
        );
        reviewChanged(rel);
        return {
          proposalId: view.proposal.id,
          blocked: isBlocked(view),
          changes: view.invariants ?? [],
          ...(repeats.length === 0 ? {} : { repeats }),
        };
      }),
  });

  /** These manuscripts changed, here or outside. */
  const followed = (paths: readonly string[]): Promise<void> =>
    serial(async () => {
      comments.follow(paths);
      notes.follow(paths);
    });

  /** `files.rename` moved a file or a folder: what is on a manuscript goes with it. */
  const moved = ({ from, to }: Methods["files.rename"]["params"]): Promise<void> =>
    serial(async () => {
      const newPath = pathAfter({ from, to });
      comments.moved(newPath);
      notes.moved(newPath);
      moveProposals(where, newPath);
    });

  /** Where the build of a manuscript keeps its own files, relative to the project. */
  const outOf = (rel: string): string => slashed(join(buildRoot, rel.replace(/\.tex$/i, "")));

  /** The program that would build this manuscript, and what to say of the choice. */
  async function routeFor(
    bytes: Buffer,
    params: Pick<Methods["manuscript.build"]["params"], "tool" | "engine">,
  ) {
    const text = bytes.subarray(0, 4096).toString("utf8");
    // The request's engine, else the manuscript's magic comment, else the engine stored in the settings, else the default.
    const magic = magicEngine(text);
    const asked = params.engine ?? magic;
    const engine = asked ?? options.storedEngine?.();
    const wanted: Wanted = {
      ...(params.tool === undefined ? {} : { tool: params.tool }),
      ...(engine === undefined ? {} : { engine, explicit: true }),
    };
    // The managed Tectonic stands in for a `tectonic` on PATH when nothing else is found, or when the request names it.
    const managedPath = await options.managed?.binary();
    const onPath = (name: string) => toolchain.find(name);
    const nothingFound = ["latexmk", "tectonic", ...ENGINES].every(
      (name) => onPath(name) === undefined,
    );
    const preferred =
      managedPath !== undefined && params.tool === undefined && options.prefersManaged?.() === true;
    const useManaged =
      managedPath !== undefined && (nothingFound || preferred || params.tool === "tectonic");
    const find: Toolchain["find"] = (name) =>
      preferred
        ? name === "tectonic"
          ? managedPath
          : undefined
        : (onPath(name) ?? (name === "tectonic" && useManaged ? managedPath : undefined));
    // Tectonic runs XeTeX only. A stored setting that names another engine is not a request and is left alone (the Settings
    // page says there is nothing to choose); one the request or the manuscript names is said in the result.
    const found = chooseTool(find, wanted);
    const managedRoute = found?.tool === "tectonic" && found.command === managedPath;
    const engineNote =
      found?.tool === "tectonic" && asked !== undefined && asked !== "xelatex"
        ? [
            `Tectonic compiles with XeTeX only, so ${asked} was not used: this build ran XeTeX. To build with ${asked}, set up a LaTeX environment that has it.`,
          ]
        : [];
    return { wanted, found, managedRoute, engineNote };
  }

  const shelf = createTexShelf({
    find: toolchain.find,
    run: toolchain.run,
    env: options.env ?? process.env,
  });

  /** What the LaTeX of a build lacks for the document, and the command that installs it on this system. */
  async function lacksOf(
    route: Route,
    program: "bibtex" | "biber" | undefined,
    log: string,
    target: string,
  ): Promise<Failed["lacks"]> {
    const tectonic = route.tool === "tectonic";
    // Tectonic fetches the packages there are: a file it does not find is in none of them.
    const first = tectonic ? [] : lackedTexFiles(log);
    // LaTeX stops at the first one: the others are looked for now, so that one command brings them all.
    const files =
      first.length === 0
        ? first
        : await allLacked(
            shelf,
            target,
            (await collectCitations(options.projectDir, target)).files.map((file) =>
              join(options.projectDir, file),
            ),
            first,
          );
    if (program === undefined && files.length === 0) return undefined;
    const tex = { path: route.command };
    // The Biber a system installs does not work with Tectonic (`TECTONIC_BIBER`), so no command is given for it.
    const command = tectonic
      ? undefined
      : program === "biber"
        ? installBiber(system, tex)
        : program === undefined
          ? installTexFiles(system, tex, files)
          : undefined;
    return {
      files,
      ...(program === undefined ? {} : { program }),
      ...(command === undefined ? {} : { command }),
      ...(tectonic ? { tectonic: true as const } : {}),
    };
  }

  /** Writes the generated files a manuscript needs beside it. A person's own refs.bib is never touched. */
  async function prepare(target: string, outDir: string, route: Route | undefined, dry = false) {
    const known = readReferences(options.projectDir, options.libraries?.());
    const { citable } = options;
    const bibliography: BibliographyOutcome | undefined =
      citable === undefined
        ? undefined
        : await writeBibliography({
            projectDir: options.projectDir,
            manuscript: target,
            citable,
            dry,
            // The sources of the `\kqcite` passages are cited too, though the person never types their keys (M4f).
            extraKeys: await passageNames({
              projectDir: options.projectDir,
              manuscript: target,
              references: known,
              citable,
            }),
          });
    // After the bibliography and before the tool, for every route (ADR-0068 decision 1). It writes generated files only.
    const prepared: PreprocessOutcome = await preprocessReferences({
      projectDir: options.projectDir,
      manuscript: target,
      recordDir: outDir,
      dry,
      references: known,
      // What the engine of the route cannot print (latex-printable.ts); absent for an engine that takes Unicode text.
      ...(route === undefined ? {} : unprintableOf(route, toolchain, options.env ?? process.env)),
      resolvers: {
        ...figureResolvers(options.projectDir, dirname(target)),
        ...tableResolvers(options.projectDir, dirname(target)),
        ...valueResolvers(options.ledgerRoots ?? (() => [])),
        ...(citable === undefined ? {} : citeResolvers(citable, options.printedPageOf)),
      },
    }).catch((error: unknown) => ({
      unresolved: [],
      plain: new Map(),
      notes: [`The references could not be prepared: ${(error as Error).message}`],
    }));
    return { bibliography, prepared };
  }

  /** The manuscript as one `.tex` with its files (`flat-manuscript.ts`), for what `use` makes of it. */
  const inOneFile = <T>(
    path: string,
    withComments: boolean,
    use: (flat: FlatManuscript, target: string, rel: string) => Promise<T>,
  ): Promise<T> =>
    domainAsync(async () => {
      const { target, rel, root } = confine(path);
      const bytes = await readTex(target);
      if (building.has(rel)) throw refusal("conflict", "this manuscript is already being built");
      building.add(rel);
      try {
        const outDir = join(root, outOf(rel));
        await mkdir(outDir, { recursive: true });
        const { found } = await routeFor(bytes, {});
        const { prepared } = await prepare(target, outDir, found);
        const [hole] = prepared.unresolved;
        if (hole !== undefined)
          throw refusal("rejected", "“{id}” has nothing to put in its place: {reason}", {
            id: hole.id === "" ? `\\${hole.macro}` : hole.id,
            reason: hole.reason,
          });
        const flat = await flatten({
          projectDir: options.projectDir,
          main: rel,
          plain: prepared.plain,
          comments: withComments,
        });
        return await use(flat, target, rel);
      } finally {
        building.delete(rel);
      }
    });

  /** One `.tex` that builds without this application, in a new folder where the person says. */
  const flattened = ({
    path,
    folder = options.projectDir,
    comments: withComments,
    pdf,
  }: Methods["manuscript.flatten"]["params"]): Promise<Methods["manuscript.flatten"]["result"]> =>
    domainAsync(async () => {
      if (!isAbsolute(folder) || !(await stat(folder).catch(() => undefined))?.isDirectory())
        throw refusal("rejected", "the folder was not found");
      return inOneFile(path, withComments, async (flat, target, rel) => {
        const files = [{ name: basename(target), bytes: flat.tex }, ...flat.files];
        if (pdf) {
          const beside = pdfBeside(target);
          const held = await readFile(beside).catch(() => undefined);
          if (held === undefined) throw refusal("rejected", "this manuscript has no PDF yet");
          files.push({ name: basename(beside), bytes: held });
        }
        return {
          folder: await writeFolder(folder, folderNameOf(rel), files),
          files: files.length,
          missing: [...flat.missing],
        };
      });
    });

  /** The manuscript as a Word document, whole, for the person to keep where they say (`word-manuscript.ts`). */
  const asWord = async ({
    path,
    model,
  }: Methods["manuscript.word"]["params"]): Promise<Methods["manuscript.word"]["result"]> => {
    const program = await options.pandoc?.();
    if (program === undefined)
      throw refusal("rejected", "Pandoc is not on this computer yet: download it first");
    return inOneFile(path, false, async (flat, target, rel) => {
      const { file, missing } = await makeWord({
        flat,
        name: basename(target),
        run: pandocAt(program),
        ...(model === undefined ? {} : { model: Buffer.from(model, "base64") }),
      });
      return { name: wordNameOf(rel), file: file.toString("base64"), missing: [...missing] };
    });
  };

  async function build(
    params: Methods["manuscript.build"]["params"],
  ): Promise<Methods["manuscript.build"]["result"]> {
    return domainAsync(async () => {
      // No path: the project's main manuscript file, `locations.manuscript` of project.yaml (ADR-0025).
      const path = params.path ?? readViewerSettings(options.projectDir).manuscriptMain;
      if (path === undefined)
        throw new InvalidParams(
          "params.path: give a file, or name the main file in project.yaml (locations.manuscript)",
        );
      const { target, rel, root } = confine(path);
      const bytes = await readTex(target);
      const { wanted, found, managedRoute, engineNote } = await routeFor(bytes, params);
      if (found === undefined)
        return { status: "toolchain_unavailable", reason: unavailableReason(wanted) };
      // One build of a manuscript at a time, as a second environment or kernel request is refused rather than queued.
      if (building.has(rel)) throw refusal("conflict", "this manuscript is already being built");
      building.add(rel);
      try {
        const outRel = outOf(rel);
        const outDir = join(root, outRel);
        await mkdir(outDir, { recursive: true });
        const { bibliography, prepared } = await prepare(target, outDir, found);
        const notes = [...(bibliography?.notes ?? []), ...prepared.notes, ...engineNote];
        const said = {
          ...(bibliography === undefined || bibliography.unresolved.length === 0
            ? {}
            : { unresolvedCitations: bibliography.unresolved }),
          ...(prepared.unresolved.length === 0
            ? {}
            : { unresolvedReferences: prepared.unresolved }),
          ...(notes.length === 0 ? {} : { bibliographyNotes: notes }),
        };
        for (const folder of await includeFolders(dirname(target), bytes.toString("utf8")))
          await mkdir(join(outDir, folder), { recursive: true });
        const stem = basename(target).replace(/\.tex$/i, "");
        const started = performance.now();
        const { run, steps, failedTool, missing } = await runSequence({
          route: found,
          toolchain,
          file: basename(target),
          cwd: dirname(target),
          outDir,
          // The managed Tectonic keeps its packages in the application's own folder, never in one the person may share.
          env: {
            ...(options.env ?? process.env),
            ...LONG_LINES,
            ...(managedRoute && options.managed !== undefined
              ? { TECTONIC_CACHE_DIR: options.managed.cacheDir }
              : {}),
          },
          timeoutMs: options.timeoutMs ?? BUILD_TIMEOUT_MS,
          maxLogBytes: options.maxLogBytes ?? BUILD_LOG_BYTES,
          ...(options.signal === undefined ? {} : { signal: options.signal }),
        });
        const durationMs = Math.max(0, Math.round(performance.now() - started));
        // Nothing ran when the one process there was could not be started.
        const ran =
          steps.length <= 1 && run.startError !== undefined
            ? ({} as const)
            : { tool: found.tool, durationMs, steps: steps.map((step) => ({ ...step })) };
        const built = join(outDir, `${stem}.pdf`);
        const made =
          missing === undefined &&
          run.exit === 0 &&
          (await stat(built).then(
            (info) => info.isFile(),
            () => false,
          ));
        const lacks = made ? undefined : await lacksOf(found, missing, run.log, target);
        const fail = (cause: Failed["cause"], reason: string): Failed => ({
          status: "failed",
          cause,
          reason,
          exit: run.exit,
          // What is missing says it better than the tool that did not find it.
          errors: missing === undefined ? errorLines(run.log) : [],
          ...(lacks === undefined ? {} : { lacks }),
          log: run.log,
          logTruncated: run.logTruncated,
          ...ran,
          ...said,
        });
        if (made) {
          // Beside the .tex (ADR-0067 d.3), written whole or not at all.
          const beside = join(dirname(target), `${stem}.pdf`);
          const temporary = join(
            dirname(target),
            `.${stem}.${randomBytes(6).toString("hex")}.pdf.tmp`,
          );
          try {
            await copyFile(built, temporary);
            await rename(temporary, beside);
          } catch {
            await rm(temporary, { force: true });
            return fail("copy_failed", `the PDF was built but could not be written beside ${rel}`);
          }
          return {
            status: "built",
            pdf: slashed(join(dirname(rel), `${stem}.pdf`)),
            tool: found.tool,
            durationMs,
            steps: steps.map((step) => ({ ...step })),
            log: run.log,
            logTruncated: run.logTruncated,
            ...said,
          };
        }
        const stepName = failedTool ?? found.tool;
        return missing !== undefined
          ? fail(
              "not_started",
              found.tool === "tectonic"
                ? "this document makes its bibliography with Biber, which Tectonic does not bring. Tectonic builds it when biblatex is loaded with backend=bibtex"
                : `${missing} is needed to build this document's bibliography and was not found on this computer's PATH`,
            )
          : run.startError !== undefined
            ? fail("not_started", `${stepName} could not be started: ${run.startError}`)
            : run.timedOut
              ? fail("timeout", `${stepName} was stopped after the time limit`)
              : run.cancelled
                ? fail("cancelled", "the build was cancelled")
                : run.exit === 0
                  ? fail("no_output", `${stepName} finished but made no PDF`)
                  : stepName === "tectonic" && TECTONIC_NETWORK.test(run.log)
                    ? fail(
                        "exit",
                        "Tectonic could not fetch the LaTeX packages this document needs, because the network could not be reached. Without the network only documents whose packages are already kept can be built.",
                      )
                    : fail("exit", `${stepName} stopped with exit status ${run.exit}`);
      } finally {
        building.delete(rel);
      }
    });
  }

  /** The watcher saw these project paths change: announce the `.tex` ones that are new to us. */
  const noteChanged = (paths: readonly string[]): Promise<void> =>
    documents.noticed(paths.filter(isTex), options.changed);

  /** The project's references of one type, as the pickers draw them (`kq-references.ts`). */
  async function references(
    params: Methods["manuscript.references"]["params"],
  ): Promise<Methods["manuscript.references"]["result"]> {
    return domainAsync(async () => {
      switch (params.type) {
        case "figure":
          return { type: "figure", figures: await figureChoices(options.projectDir) };
        case "table":
          return {
            type: "table",
            tables: await tableChoices(options.projectDir, options.citable?.()),
          };
        case "value":
          return {
            type: "value",
            values: await valueChoices(
              options.projectDir,
              options.ledgerRoots ?? (() => []),
              options.citable?.(),
            ),
            ...valuesClosed(options.ledgers?.() ?? []),
          };
        case "note":
          return { type: "note", notes: noteChoices(options.projectDir, options.libraries?.()) };
        case "passage":
          return {
            type: "passage",
            passages: passageChoices(
              options.projectDir,
              options.citable?.(),
              options.libraries?.(),
            ),
          };
      }
    });
  }

  /** Gives a label another name in every file of the manuscript: its definition and every reference to it. */
  function renameLabel(
    params: Methods["manuscript.label.rename"]["params"],
  ): Promise<Methods["manuscript.label.rename"]["result"]> {
    return serial(() =>
      domainAsync(async () => {
        const { from, to } = params;
        if (to === from) throw refusal("rejected", "the label already has this name");
        if (!/^[^\s{}\\%#~^&$,]+$/.test(to))
          throw refusal(
            "rejected",
            "A label is written without spaces, commas, braces or the signs \\ % # ~ ^ & $",
          );
        const { files } = await structure({ path: params.path });
        const read = [];
        let found = 0;
        for (const path of files) {
          const { target, rel } = confine(path);
          const bytes = await readTex(target);
          const text = decode(bytes);
          const { labels, refs } = scanLabels(text);
          const taken = labels.find(({ name }) => name === to);
          if (taken !== undefined)
            throw refusal("conflict", "{to} is already a label, in {file}, line {line}", {
              to,
              file: rel,
              line: taken.line,
            });
          const uses = [...labels, ...refs].filter(({ name }) => name === from);
          found += uses.length;
          if (uses.length > 0) read.push({ target, rel, bytes, text, uses });
        }
        if (found === 0) throw refusal("not_found", "no label {from} in this manuscript", { from });
        const changed = [];
        for (const { target, rel, bytes, text, uses } of read) {
          let next = text;
          for (const use of [...uses].sort((a, b) => b.from - a.from))
            next = next.slice(0, use.from) + to + next.slice(use.to);
          const saved = await documents.commit({
            rel,
            target,
            bytes: await documents.bytesFor(target, next, MAX_TEX_BYTES),
            baseRevision: revisionOf(bytes),
            limit: MAX_TEX_BYTES,
            tooLarge: () => refusal("rejected", "text too large"),
          });
          changed.push({ path: rel, count: uses.length, revision: saved.revision });
        }
        return { count: found, files: changed };
      }),
    );
  }

  /** The SyncTeX of the last build of a manuscript, read once for each build (the file's time says which). */
  const syncs = new Map<string, { at: number; sync: SyncTex }>();
  async function syncOf(path: string) {
    const { root, target, rel } = confine(path);
    const stem = basename(target, extname(target));
    const outDir = join(root, buildRoot, rel.replace(/\.tex$/i, ""));
    for (const name of [`${stem}.synctex.gz`, `${stem}.synctex`]) {
      const file = join(outDir, name);
      const info = await stat(file).catch(() => undefined);
      if (info === undefined || !info.isFile() || info.size > MAX_SYNC_BYTES) continue;
      const kept = syncs.get(file);
      if (kept?.at === info.mtimeMs) return { root, target, rel, stem, sync: kept.sync };
      try {
        const bytes = await readFile(file);
        const text = name.endsWith(".gz")
          ? gunzipSync(bytes, { maxOutputLength: MAX_SYNC_BYTES })
          : bytes;
        const sync = parseSyncTex(text.toString("utf8"));
        syncs.set(file, { at: info.mtimeMs, sync });
        return { root, target, rel, stem, sync };
      } catch {
        // A file cut short or too large when unpacked: as if there were none.
      }
    }
    return { root, target, rel, stem, sync: undefined };
  }
  /** Where a line of the source is in the PDF of the last build. */
  async function syncForward(
    params: Methods["manuscript.sync.forward"]["params"],
  ): Promise<Methods["manuscript.sync.forward"]["result"]> {
    return domainAsync(async () => {
      const { target, rel, stem, sync } = await syncOf(params.path);
      if (sync === undefined) return { status: "none", why: "not_built" };
      const source = params.file === undefined ? target : confine(params.file).target;
      // The compiler names its files whole, or from the folder of the manuscript.
      const found =
        forward(sync, source, params.line) ??
        forward(sync, relative(dirname(target), source), params.line);
      if (found === undefined || found.rects.length === 0)
        return { status: "none", why: "not_there" };
      return {
        status: "found",
        pdf: slashed(join(dirname(rel), `${stem}.pdf`)),
        line: found.line,
        rects: found.rects.map((rect) => ({ ...rect })),
      };
    });
  }

  /** The file of the project and the line a place of the built PDF comes from. */
  async function syncInverse(
    params: Methods["manuscript.sync.inverse"]["params"],
  ): Promise<Methods["manuscript.sync.inverse"]["result"]> {
    return domainAsync(async () => {
      const { root, target, sync } = await syncOf(params.path);
      if (sync === undefined) return { status: "none", why: "not_built" };
      const found = inverse(sync, params.page, params.x, params.y);
      if (found === undefined) return { status: "none", why: "not_there" };
      // The compiler names its files whole, as they were when it ran: a project that has moved since is still the same
      // project, so a file is placed from the folder the manuscript was in then.
      const then = [...sync.inputs.values()].find(
        (name) => isAbsolute(name) && basename(name) === basename(target),
      );
      const whole = !isAbsolute(found.file)
        ? join(dirname(target), found.file)
        : then === undefined
          ? found.file
          : join(dirname(target), relative(dirname(normalize(then)), found.file));
      const file = slashed(relative(root, normalize(whole)));
      // A class or a package of the LaTeX of this computer is not a file of the project.
      if (file.startsWith("..") || isAbsolute(file)) return { status: "none", why: "outside" };
      return { status: "found", file, line: found.line };
    });
  }

  /** Whether the manuscript uses a `kq` macro and inputs the definitions, by the build's own scan. */
  async function definitions(
    params: Methods["manuscript.definitions"]["params"],
  ): Promise<Methods["manuscript.definitions"]["result"]> {
    return domainAsync(async () => {
      const { target } = confine(params.path);
      await readTex(target);
      return definitionsState(options.projectDir, target);
    });
  }

  const partsOf = ({ files, labels, macros, cites, outline, floats }: Collected) => ({
    files,
    outline,
    labels,
    floats: floats.map(({ numbered: _, ...float }) => float),
    uses: [
      ...macros.map(({ macro, argument, file, line }) => ({ macro, argument, file, line })),
      ...cites.map(({ key, command, file, line }) => ({
        macro: "cite",
        argument: key,
        file,
        line,
        command,
      })),
    ],
  });

  /** The manuscript a file belongs to, its files, its labels and where it uses what the project keeps. */
  async function structure(
    params: Methods["manuscript.structure"]["params"],
  ): Promise<Methods["manuscript.structure"]["result"]> {
    return domainAsync(async () => {
      const own = confine(params.path);
      const text = decode(await readTex(own.target));
      const main = hasDocument(text)
        ? undefined
        : readViewerSettings(options.projectDir).manuscriptMain;
      if (main !== undefined && isTex(main) && main !== own.rel) {
        const root = confine(main);
        const whole = await collectCitations(options.projectDir, root.target);
        if (whole.files.includes(own.rel)) return { root: root.rel, ...partsOf(whole) };
      }
      // A part of a document (no `\documentclass`) that the project's main manuscript does not read, or a project
      // that names none: the manuscript is looked for among the documents of its folder and of the ones over it,
      // the nearest first.
      if (!hasDocument(text)) {
        const over = (path: string) => (dirname(path) === "." ? "" : `${dirname(path)}/`);
        const near = (await scanner.scan()).files.manuscript
          .filter((path) => path !== own.rel && path !== main && own.rel.startsWith(over(path)))
          .sort((a, b) => over(b).length - over(a).length || a.localeCompare(b))
          .slice(0, MAX_ROOTS_TRIED);
        for (const path of near) {
          const root = confine(path);
          const bytes = await readTex(root.target).catch(() => undefined);
          const read = bytes && decodeText(bytes, false)?.text;
          if (read === undefined || !hasDocument(read)) continue;
          const whole = await collectCitations(options.projectDir, root.target);
          if (whole.files.includes(own.rel)) return { root: root.rel, ...partsOf(whole) };
        }
      }
      return { root: own.rel, ...partsOf(await collectCitations(options.projectDir, own.target)) };
    });
  }

  /**
   * Whether a build of now would write other generated files than those beside the manuscript: a claim has a new version,
   * a source of the library was corrected, a result was kept again. The text is not looked at: the editor knows of it.
   */
  async function outdated(
    params: Methods["manuscript.outdated"]["params"],
  ): Promise<Methods["manuscript.outdated"]["result"]> {
    return domainAsync(async () => {
      const { root: main } = await structure(params);
      const { target, rel, root } = confine(main);
      // A build that is running is of now.
      if (building.has(rel)) return { changed: false };
      const { found } = await routeFor(await readTex(target), {});
      const { bibliography, prepared } = await prepare(target, join(root, outOf(rel)), found, true);
      if (bibliography?.content === undefined && prepared.changes !== true)
        return { changed: false };
      return {
        changed: true,
        state: contentHash(
          JSON.stringify([bibliography?.content ?? "", ...(prepared.files ?? [])]),
        ),
      };
    });
  }

  async function lacks(
    params: Methods["manuscript.lacks"]["params"],
  ): Promise<Methods["manuscript.lacks"]["result"]> {
    return domainAsync(async () => {
      const { root, files } = await structure(params);
      const { target } = confine(root);
      const { found } = await routeFor(await readTex(target), {});
      const inProject = (path: string) => join(options.projectDir, path);
      const looked = found === undefined ? undefined : await shelf(target, files.map(inProject));
      if (found === undefined || looked === undefined)
        return { files: [], notLoaded: [], unasked: true };
      const placeIn = (path: string) => slashed(relative(options.projectDir, path));
      // One that an installed package asks for may be only for a case of its own: it is said when it stops a build.
      const lacked =
        found.tool === "tectonic" ? [] : looked.lacked.filter(({ at }) => at !== undefined);
      const command =
        lacked.length === 0
          ? undefined
          : installTexFiles(
              system,
              { path: found.command },
              lacked.map(({ file }) => basename(file)),
            );
      return {
        files: lacked.map(({ file, at }) => ({
          file,
          ...(at === undefined ? {} : { path: placeIn(at.path), line: at.line }),
        })),
        notLoaded: looked.notLoaded.map((one) => ({ ...one, path: placeIn(one.path) })),
        ...(command === undefined ? {} : { command }),
      };
    });
  }

  return {
    list,
    read,
    save,
    lacks,
    outdated,
    proposals,
    decide: (params: Methods["manuscript.decide"]["params"]) => suggestions.decide(params, isTex),
    undoDecision: (params: Methods["manuscript.undoDecision"]["params"]) =>
      suggestions.undo(params, isTex),
    suggest,
    comments: commenting((params: Methods["manuscript.comments"]["params"]) => {
      const { rel } = confine(params.path);
      return {
        you: signer.nameOf(signer.person()),
        ...(signer.signed() === undefined ? { unsigned: true as const } : {}),
        comments: [...comments.list(rel), ...notes.list(rel)],
      };
    }),
    /** A note of the person's own on some words. */
    note: commenting(
      (params: { readonly path: string; readonly anchor: TextAnchor; readonly text: string }) =>
        notes.add(onManuscript(params)),
    ),
    comment: commenting((params: Methods["manuscript.comment"]["params"]) =>
      comments.add(onManuscript(params)),
    ),
    reply: commenting(comments.reply),
    resolve: done(comments.resolve),
    place: done((params: Methods["manuscript.comment.place"]["params"]) =>
      isReferenceId(params.commentId)
        ? notes.place(params.commentId, params.anchor)
        : comments.place(params),
    ),
    deleteComment: done(comments.remove),
    /** For the copies that are sent and come back (ADR-0086). */
    commentStore: comments,
    portFor,
    followed,
    moved,
    structure: (params: Methods["manuscript.structure"]["params"]) =>
      domainAsync(async () => {
        const found = await structure(params);
        const language = await languageIn(found).catch(() => undefined);
        return { ...found, ...(language === undefined ? {} : { language }) };
      }),
    build,
    flatten: flattened,
    word: asWord,
    references,
    keepFile,
    definitions,
    syncForward,
    syncInverse,
    renameLabel,
    noteChanged,
  };
}
