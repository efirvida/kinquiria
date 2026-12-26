/**
 * The voice of a project (ADR-0080): the page a person reads and edits, what it was learned from, and the words a text
 * repeats from a source.
 *
 * NOTHING HERE CALLS A MODEL, AND NO TEXT OF A SOURCE LEAVES THE COMPUTER. Learning is counting (`measureVoice`): the full
 * texts are read from the index of each library on this disk, counted, and only the counts are kept. The first text of the
 * page is written from those counts by the fixed rules below. Whether a text under a closed licence may be read for more
 * than this, and what of it may reach a provider, is the owner's to say (review of 2026-12-25): until then this is all.
 *
 * WHERE IT IS KEPT: one file, `voice.json`, in the application's folder of the project, found through the layout and
 * rewritten whole and atomically. The harness reads the same file to give the writer the voice (`readVoiceText`), and
 * only what a person saved: the counts are never an instruction.
 *
 * DATA AND TEXT: a result holds numbers (`counts`). The only prose in a result is the person's own page. The first draft
 * (`voice.draft`) is not prose either: it is the sentences of `LINES`, each written here once as a plain text with
 * `{names}`, with their values, so the page can say them in the person's language (ADR-0076 decision 5) before the person
 * edits and saves them.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, extname, relative, resolve, sep } from "node:path";
import type { ProposalRepeat } from "@kinquiria/core";
import { decodeText, maskHidden, proseOf } from "@kinquiria/formats";
import {
  fullTextsFromLibrary,
  type IndexedSourceText,
  readVoiceText,
  retrievalIndexPath,
  type VoiceText,
  voicePath,
  workspacePath,
} from "@kinquiria/harness";
import { detectLanguage, loadCatalogState } from "@kinquiria/library";
import {
  type CopiedRun,
  copiedRuns,
  copiedRunsInLatex,
  joinVoices,
  measureVoice,
  runFinder,
  type VoiceCounts,
} from "@kinquiria/writing";
import { domainAsync, refusal, toSay } from "./errors.js";
import type { Methods } from "./methods.js";
import { VOICE_PARTS } from "./voice-methods.js";
import {
  type ProseParts,
  proseOfLatex,
  proseOfMarkdown,
  proseOfSource,
  type VoicePart,
  wholeOfSource,
} from "./voice-prose.js";

type View = Methods["voice.get"]["result"];
type Learned = NonNullable<View["learned"]>;
type Sections = View["sections"];
type Line = Methods["voice.draft"]["result"]["text"][number];
type Counted = Partial<Record<VoicePart, VoiceCounts>>;

/** Fewer texts than these say nothing of a manner (ADR-0080 decision 2); how many are enough is still to be measured. */
export const LEAST_FIELD_TEXTS = 5;
export const LEAST_OWN_TEXTS = 1;
/** A section with fewer sentences than these has no line of its own in a draft. */
const LEAST_SENTENCES = 20;
/** Citations fewer than these do not say how citations enter a sentence. */
const LEAST_CITATIONS = 5;
/** A run of words this long, outside a quotation, is copied (decision 6; how long it must be is still to be measured). */
export const COPIED_WORDS = 8;
const MOST_VERSIONS = 20;
const MOST_TEXT = 6000;
const MOST_SECTION = 3000;
const MOST_MANUSCRIPTS = 50;
const MOST_OWN = 50;
const MOST_FILE_BYTES = 8_000_000;
/** Sources read for one learning, and for one comparison; more are said as `truncated`. */
const MOST_SOURCES = 2000;
const MOST_RUNS = 200;
/** Characters of sources held for comparing, in all. */
const MOST_CHARACTERS = 120_000_000;
/** How long one comparison looks through the sources. */
const COMPARE_MS = 20_000;
const ALL_PARTS: readonly VoicePart[] = ["whole", ...VOICE_PARTS];

interface Held {
  readonly text: string;
  readonly sections: Sections;
}
interface Version extends Held {
  readonly version: number;
  readonly at: string;
  readonly manuscripts: Readonly<Record<string, Held>>;
}
/** The file. `text`, `sections` and `manuscripts` are what `readVoiceText` of the harness reads. */
export interface VoiceRecord extends Held {
  readonly schemaVersion: 1;
  readonly kind: "voice";
  readonly version: number;
  readonly savedAt?: string;
  /** By project path: the text that takes the place of the project's for that manuscript. */
  readonly manuscripts: Readonly<Record<string, Held>>;
  /** The versions before this one, oldest first, at most `MOST_VERSIONS`. */
  readonly earlier: readonly Version[];
  /** The person's own texts and the sources left out, as the last learning was asked. */
  readonly own: readonly string[];
  readonly leftOut: readonly string[];
  readonly learned?: Learned;
}

const EMPTY: VoiceRecord = {
  schemaVersion: 1,
  kind: "voice",
  version: 0,
  text: "",
  sections: {},
  manuscripts: {},
  earlier: [],
  own: [],
  leftOut: [],
};

/**
 * The sentences a draft of the page is written with. Each is one plain text, never built, with `{names}` for its numbers.
 * Nothing is said of how strongly results are stated: that is counted (`caution`, `emphasis`) and shown, and never asked of
 * the writer (decision 7).
 */
const LINES = {
  sentences: toSay("Sentences have about {middle} words; most have between {low} and {high}."),
  paragraphs: toSay("Paragraphs have about {words} words."),
  firstCommon: toSay(
    "The first person is common: about {percent} of every hundred sentences say we or our.",
  ),
  firstSome: toSay(
    "The first person is used now and then: in about {percent} of every hundred sentences.",
  ),
  firstRare: toSay("The first person is hardly used."),
  passiveUsual: toSay("The passive is the usual form: about {percent} of every hundred sentences."),
  passiveSome: toSay("The passive is used in about {percent} of every hundred sentences."),
  passiveRare: toSay("The passive is rare: a sentence says who did what."),
  past: toSay("It is written in the past tense."),
  present: toSay("It is written in the present tense."),
  bothTenses: toSay("The past and the present tense are both used."),
  citedInSentence: toSay(
    "Authors are named in the sentence when their work is cited: the name is part of what is said.",
  ),
  citedInBrackets: toSay("A citation stands after the statement, between brackets."),
} as const;

const percent = (part: number) => Math.round(part * 100);
const line = (name: keyof typeof LINES, values: Record<string, number> = {}): Line => ({
  text: LINES[name],
  values,
});

/** The lines of one part, from its counts; `whole`: lengths and citations are said once, for the whole text. */
export function draftLines(counts: VoiceCounts, whole: boolean): Line[] {
  const lines: Line[] = [];
  const { middle, low, high } = counts.sentenceWords;
  lines.push(
    line("sentences", {
      middle: Math.round(middle),
      low: Math.round(low),
      high: Math.round(high),
    }),
  );
  if (whole) lines.push(line("paragraphs", { words: Math.round(counts.paragraphWords / 10) * 10 }));
  const { firstPerson, passive, past, citationsInSentence } = counts;
  if (firstPerson !== undefined)
    lines.push(
      firstPerson >= 0.2
        ? line("firstCommon", { percent: percent(firstPerson) })
        : firstPerson >= 0.05
          ? line("firstSome", { percent: percent(firstPerson) })
          : line("firstRare"),
    );
  if (passive !== undefined)
    lines.push(
      passive >= 0.4
        ? line("passiveUsual", { percent: percent(passive) })
        : passive >= 0.15
          ? line("passiveSome", { percent: percent(passive) })
          : line("passiveRare"),
    );
  if (past !== undefined)
    lines.push(past >= 0.65 ? line("past") : past <= 0.35 ? line("present") : line("bothTenses"));
  if (whole && citationsInSentence !== undefined && counts.citations >= LEAST_CITATIONS)
    lines.push(line(citationsInSentence >= 0.5 ? "citedInSentence" : "citedInBrackets"));
  return lines;
}

const countsOf = (prose: ProseParts, english: boolean): Counted =>
  Object.fromEntries(
    ALL_PARTS.flatMap((part) => {
      const text = prose[part];
      if (text === undefined) return [];
      const counts = measureVoice(text, english);
      return counts.sentences === 0 ? [] : [[part, counts]];
    }),
  );
const joined = (all: readonly Counted[]): Counted =>
  Object.fromEntries(
    ALL_PARTS.flatMap((part) => {
      const counts = joinVoices(all.flatMap((one) => one[part] ?? []));
      return counts === undefined ? [] : [[part, counts]];
    }),
  );

const tidySections = (sections: Sections | undefined): Sections =>
  Object.fromEntries(
    VOICE_PARTS.flatMap((part) => {
      const text = (sections?.[part] ?? "").trim();
      return text === "" ? [] : [[part, text]];
    }),
  );
const sameHeld = (a: Held | undefined, b: Held | undefined) =>
  JSON.stringify(a === undefined ? null : [a.text, tidySections(a.sections)]) ===
  JSON.stringify(b === undefined ? null : [b.text, tidySections(b.sections)]);

/** A source of a library with its whole text, for comparing words. */
interface Comparable {
  readonly id: string;
  readonly sourceId: string;
  readonly library: string;
  readonly title: string;
  readonly text: string;
  storedPlace(at: number): number;
}

export interface VoiceOptions {
  readonly projectDir: string;
  readonly now: () => Date;
  /** The libraries of the project's path, in its order. */
  readonly libraries: () => readonly { readonly id: string; readonly root: string }[];
  /** The full texts of a library; a test gives its own. */
  readonly fullTexts?: (library: { id: string; root: string }) => Promise<IndexedSourceText[]>;
  /** The title of each source of a library, by id. */
  readonly titles?: (root: string) => ReadonlyMap<string, string>;
  /** A clock for the limit of a comparison. */
  readonly clock?: () => number;
}

export function createVoice(options: VoiceOptions) {
  const workspace = resolve(options.projectDir);
  const file = voicePath(workspace);
  const fullTexts =
    options.fullTexts ??
    ((library: { id: string; root: string }) =>
      fullTextsFromLibrary({ workspace, libraryRoot: library.root }));
  const titles =
    options.titles ??
    ((root: string) =>
      new Map(loadCatalogState(root).state.sources.map(({ id, title }) => [id, title])));
  const clock = options.clock ?? Date.now;

  /** One at a time: a save reads the record it changes. */
  let last: Promise<unknown> = Promise.resolve();
  const serial = <T>(run: () => T | Promise<T>): Promise<T> => {
    const turn = last.then(run, run);
    last = turn.catch(() => undefined);
    return turn;
  };

  /** A file that is not a voice is refused and left as it is, never written over by a guess. */
  function read(): VoiceRecord {
    if (!existsSync(file)) return EMPTY;
    let held: Partial<VoiceRecord>;
    try {
      held = JSON.parse(readFileSync(file, "utf8")) as Partial<VoiceRecord>;
    } catch {
      throw refusal("rejected", "The voice file of this project is not valid.");
    }
    if (
      held === null ||
      typeof held !== "object" ||
      held.kind !== "voice" ||
      held.schemaVersion !== 1 ||
      typeof held.version !== "number" ||
      typeof held.text !== "string"
    )
      throw refusal("rejected", "The voice file of this project is not valid.");
    return { ...EMPTY, ...held } as VoiceRecord;
  }
  function write(record: VoiceRecord): void {
    mkdirSync(dirname(file), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, { flag: "wx" });
    renameSync(temporary, file);
  }

  /** A path of the project as the record names it; one that leaves the project is refused. */
  function inProject(path: string): { rel: string; target: string } {
    let target: string;
    try {
      target = workspacePath(workspace, path);
    } catch {
      throw refusal("rejected", "{path} is not a file of this project", { path });
    }
    const rel = relative(workspace, resolve(workspace, path)).split(sep).join("/");
    if (rel === "" || rel.startsWith("..")) {
      throw refusal("rejected", "{path} is not a file of this project", { path });
    }
    return { rel, target };
  }
  function textOf(path: string): { rel: string; text: string; latex: boolean } {
    const { rel, target } = inProject(path);
    const kind = extname(rel).toLowerCase();
    if (![".tex", ".md", ".markdown", ".txt"].includes(kind))
      throw refusal(
        "rejected",
        "{path} is not a LaTeX, Markdown or plain text file: no other kind of file is read as prose",
        { path: rel },
      );
    if (!existsSync(target)) throw refusal("not_found", "no file {path}", { path: rel });
    const bytes = readFileSync(target);
    const read = bytes.length > MOST_FILE_BYTES ? undefined : decodeText(bytes);
    if (read === undefined)
      throw refusal(
        "rejected",
        "{path} is not a text that can be read: it is too large, or not text",
        {
          path: rel,
        },
      );
    return { rel, text: read.text, latex: kind === ".tex" };
  }

  function view(record: VoiceRecord, manuscript?: string): View {
    const path = manuscript === undefined ? undefined : inProject(manuscript).rel;
    const own = path === undefined ? undefined : record.manuscripts[path];
    return {
      version: record.version,
      text: record.text,
      sections: record.sections,
      versions: record.earlier.map(({ version, at }) => ({ version, at })).reverse(),
      manuscripts: Object.keys(record.manuscripts).sort(),
      ...(record.savedAt === undefined ? {} : { savedAt: record.savedAt }),
      ...(path === undefined || own === undefined
        ? {}
        : { manuscript: { path, text: own.text, sections: own.sections } }),
      ...(record.learned === undefined ? {} : { learned: record.learned }),
    };
  }

  /** The record with this content as its next version; the one before goes to the earlier ones. */
  function next(
    record: VoiceRecord,
    content: Pick<VoiceRecord, "text" | "sections" | "manuscripts">,
  ) {
    const at = options.now().toISOString();
    const before: Version[] =
      record.version === 0
        ? []
        : [
            {
              version: record.version,
              at: record.savedAt ?? at,
              text: record.text,
              sections: record.sections,
              manuscripts: record.manuscripts,
            },
          ];
    return {
      ...record,
      ...content,
      version: record.version + 1,
      savedAt: at,
      earlier: [...record.earlier, ...before].slice(-MOST_VERSIONS),
    };
  }

  /** The full texts of every library, each at most once a change: reading them is the slow part of a comparison. */
  const kept = new Map<string, { catalog: unknown; texts: readonly Comparable[] }>();
  async function comparable(only?: (root: string) => boolean) {
    const all: Comparable[] = [];
    let truncated = false;
    let characters = 0;
    for (const library of options.libraries()) {
      if (only !== undefined && !only(library.root)) continue;
      let catalog: unknown;
      try {
        catalog = loadCatalogState(library.root);
      } catch {
        catalog = undefined;
      }
      let held = kept.get(library.root);
      if (held === undefined || catalog === undefined || held.catalog !== catalog) {
        const named = titles(library.root);
        const texts = (await fullTexts(library)).map(({ sourceId, parts }): Comparable => {
          const whole = wholeOfSource(parts);
          return {
            id: `${library.id}:${sourceId}`,
            sourceId,
            library: library.id,
            title: named.get(sourceId) ?? "",
            ...whole,
          };
        });
        held = { catalog, texts };
        kept.set(library.root, held);
      }
      for (const text of held.texts) {
        if (all.length >= MOST_SOURCES || characters + text.text.length > MOST_CHARACTERS) {
          truncated = true;
          break;
        }
        characters += text.text.length;
        all.push(text);
      }
    }
    return { all, truncated };
  }

  /** The runs a text shares with the sources: first which sources share one, then those whole. */
  function runsOf(
    text: string,
    latex: boolean,
    sources: readonly Comparable[],
  ): { runs: (CopiedRun & { source: Comparable })[]; truncated: boolean } {
    const shares = runFinder(latex ? readable(text) : text, COPIED_WORDS);
    const until = clock() + COMPARE_MS;
    const sharing: Comparable[] = [];
    let truncated = false;
    for (const source of sources) {
      if (clock() > until) {
        truncated = true;
        break;
      }
      if (shares(source.text)) sharing.push(source);
    }
    const byId = new Map(sharing.map((source) => [source.id, source]));
    const found = (latex ? copiedRunsInLatex : copiedRuns)(text, sharing, COPIED_WORDS);
    return {
      runs: found.flatMap((run) => {
        const source = byId.get(run.sourceId);
        return source === undefined ? [] : [{ ...run, source }];
      }),
      truncated,
    };
  }

  /** The prose of one of the person's own texts, by its kind of file. */
  function ownProse(path: string): { rel: string; prose: ProseParts } {
    const { rel, text, latex } = textOf(path);
    return { rel, prose: latex ? proseOfLatex(text) : proseOfMarkdown(text) };
  }

  function wordsOf({ path }: Methods["voice.words"]["params"]): Methods["voice.words"]["result"] {
    const { rel, prose } = ownProse(path);
    return { path: rel, words: prose.whole === undefined ? 0 : measureVoice(prose.whole).words };
  }

  async function learn(params: Methods["voice.learn"]["params"]): Promise<View> {
    const record = read();
    const own = [...new Set((params.own ?? record.own).map((path) => inProject(path).rel))];
    if (own.length > MOST_OWN)
      throw refusal("rejected", "at most {most} texts of your own are read", { most: MOST_OWN });
    const leftOut = [...new Set(params.leaveOut ?? record.leftOut)];
    const texts: Learned["texts"][number][] = [];
    const ownCounts: Counted[] = [];
    for (const path of own) {
      const { rel, prose } = ownProse(path);
      const language = detectLanguage(prose.whole ?? "");
      const counts = countsOf(prose, language === "en");
      if (counts.whole !== undefined) ownCounts.push(counts);
      texts.push({
        id: rel,
        kind: "own",
        title: rel,
        words: counts.whole?.words ?? 0,
        used: counts.whole !== undefined,
        leftOut: false,
        language,
      });
    }
    const fieldCounts: Counted[] = [];
    let truncated = false;
    let sources = 0;
    for (const library of options.libraries()) {
      const named = titles(library.root);
      for (const { sourceId, language, parts } of await fullTexts(library)) {
        if (sources >= MOST_SOURCES) {
          truncated = true;
          break;
        }
        sources++;
        const id = `${library.id}:${sourceId}`;
        const out = leftOut.includes(id);
        const counts = countsOf(proseOfSource(parts), language === "en");
        if (!out && counts.whole !== undefined) fieldCounts.push(counts);
        texts.push({
          id,
          kind: "source",
          title: named.get(sourceId) ?? "",
          words: counts.whole?.words ?? 0,
          used: !out && counts.whole !== undefined,
          leftOut: out,
          language,
          library: library.id,
          sourceId,
        });
      }
    }
    const from = (all: readonly Counted[], least: number) => ({
      texts: all.length,
      least,
      enough: all.length >= least,
      parts: joined(all),
    });
    const learned: Learned = {
      at: options.now().toISOString(),
      own: from(ownCounts, LEAST_OWN_TEXTS),
      field: from(fieldCounts, LEAST_FIELD_TEXTS),
      texts,
      truncated,
    };
    const after = { ...record, own, leftOut, learned };
    write(after);
    return view(after);
  }

  function draft(): Methods["voice.draft"]["result"] {
    const { learned } = read();
    // The person's own texts weigh first (decision 1); with too few of either, nothing is pretended.
    const chosen =
      learned?.own.enough && learned.own.parts.whole !== undefined
        ? (["own", learned.own.parts] as const)
        : learned?.field.enough && learned.field.parts.whole !== undefined
          ? (["field", learned.field.parts] as const)
          : undefined;
    if (chosen === undefined) return { from: "none", text: [], sections: {} };
    const [from, parts] = chosen;
    return {
      from,
      text: draftLines(parts.whole as VoiceCounts, true),
      sections: Object.fromEntries(
        VOICE_PARTS.flatMap((part) => {
          const counts = parts[part];
          return counts === undefined || counts.sentences < LEAST_SENTENCES
            ? []
            : [[part, draftLines(counts, false)]];
        }),
      ),
    };
  }

  function save({ text, sections, manuscript, base }: Methods["voice.save"]["params"]): View {
    const record = read();
    if (base !== record.version)
      throw refusal(
        "conflict",
        "the voice was changed since it was read: it is now version {version}",
        { version: record.version },
        { revision: String(record.version) },
      );
    const held: Held = { text: text.trim(), sections: tidySections(sections) };
    if (
      held.text.length > MOST_TEXT ||
      Object.values(held.sections).some((part) => part.length > MOST_SECTION)
    )
      throw refusal(
        "rejected",
        "the voice is too long: at most {whole} characters for the whole text and {section} for a section",
        { whole: MOST_TEXT, section: MOST_SECTION },
      );
    if (manuscript === undefined) {
      if (sameHeld(held, record)) return view(record);
      const after = next(record, { ...held, manuscripts: record.manuscripts });
      write(after);
      return view(after);
    }
    const { rel } = inProject(manuscript);
    const empty = held.text === "" && Object.keys(held.sections).length === 0;
    if (sameHeld(empty ? undefined : held, record.manuscripts[rel])) return view(record, rel);
    const { [rel]: _before, ...others } = record.manuscripts;
    if (!empty && Object.keys(others).length >= MOST_MANUSCRIPTS)
      throw refusal("rejected", "at most {most} manuscripts have a voice of their own", {
        most: MOST_MANUSCRIPTS,
      });
    const after = next(record, {
      text: record.text,
      sections: record.sections,
      manuscripts: empty ? others : { ...others, [rel]: held },
    });
    write(after);
    return view(after, rel);
  }

  function restore({ version }: Methods["voice.restore"]["params"]): View {
    const record = read();
    const found = record.earlier.find((one) => one.version === version);
    if (found === undefined)
      throw refusal("not_found", "no version {version} of the voice is kept", { version });
    const { text, sections, manuscripts } = found;
    const after = next(record, { text, sections, manuscripts });
    write(after);
    return view(after);
  }

  async function copied({
    path,
  }: Methods["voice.copied"]["params"]): Promise<Methods["voice.copied"]["result"]> {
    const { text, latex } = textOf(path);
    const { all, truncated } = await comparable();
    const found = runsOf(text, latex, all);
    return {
      runs: found.runs
        .slice(0, MOST_RUNS)
        .map(({ from, to, words, source, sourceFrom, sourceTo }) => ({
          from,
          to,
          line: text.slice(0, from).split("\n").length,
          words,
          text: text.slice(from, to),
          source: {
            id: source.sourceId,
            title: source.title,
            library: source.library,
            from: source.storedPlace(sourceFrom),
            to: source.storedPlace(sourceTo),
          },
        })),
      sources: all.length,
      truncated: truncated || found.truncated || found.runs.length > MOST_RUNS,
    };
  }

  /**
   * What a suggested text repeats from a source and the text it replaces did not (decision 6): what the agent's door to a
   * manuscript asks before it records a suggestion. Only libraries whose index is already built are read, so a suggestion
   * never waits for one to be built; and a failure to read them stops no suggestion.
   */
  async function repeated(replacement: string, replaced: string): Promise<ProposalRepeat[]> {
    // Fewer words than a run has: nothing to look for, and no library is opened.
    const words = readable(replacement);
    if (!runFinder(words, COPIED_WORDS)(words)) return [];
    try {
      const built = (root: string) =>
        options.fullTexts !== undefined || existsSync(retrievalIndexPath(workspace, root));
      const { all } = await comparable(built);
      const was = flat(readable(replaced));
      return runsOf(replacement, true, all)
        .runs.map(({ from, to, words, source }) => ({
          words: replacement.slice(from, to),
          count: words,
          source: { id: source.sourceId, title: source.title, library: source.library },
        }))
        .filter((run) => !was.includes(flat(readable(run.words))));
    } catch {
      return [];
    }
  }

  return {
    get: (params: Methods["voice.get"]["params"]) =>
      domainAsync(async () => view(read(), params.manuscript)),
    learn: (params: Methods["voice.learn"]["params"]) =>
      serial(() => domainAsync(() => learn(params))),
    draft: () => domainAsync(async () => draft()),
    words: (params: Methods["voice.words"]["params"]) => domainAsync(async () => wordsOf(params)),
    save: (params: Methods["voice.save"]["params"]) =>
      serial(() => domainAsync(async () => save(params))),
    restore: (params: Methods["voice.restore"]["params"]) =>
      serial(() => domainAsync(async () => restore(params))),
    copied: (params: Methods["voice.copied"]["params"]) => domainAsync(() => copied(params)),
    repeated,
    /** The voice a manuscript is written in, as the agent's door to it gives it: only what a person saved. */
    textFor: (manuscript: string): VoiceText | undefined => {
      const voice = readVoiceText(workspace, manuscript);
      return voice === undefined ? undefined : { text: voice.text, sections: voice.sections };
    },
  };
}

/** A LaTeX text as a reader reads it, in the same places: what `copiedRunsInLatex` compares. */
const readable = (tex: string): string => proseOf(maskHidden(tex));
/** Words alone, so that two writings of the same words are the same. */
const flat = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
