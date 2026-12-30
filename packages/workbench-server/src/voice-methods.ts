/** The protocol of the voice of a project (ADR-0080). Browser-safe. */
import { array, bool, int, nonEmpty, num, object, oneOf, record, str } from "./schema.js";

/** The kinds of section a voice has a part for; the same as `VOICE_SECTIONS` of the harness. */
export const VOICE_PARTS = ["introduction", "methods", "results", "discussion"] as const;

const sections = object(
  {},
  { introduction: str(), methods: str(), results: str(), discussion: str() },
);
/**
 * What was counted in some prose (ADR-0080 decision 3). The parts of the sentences go from 0 to 1, and `caution` and
 * `emphasis` are for each thousand words; one that is absent could not be counted (the lists of words are English).
 */
const counts = object(
  {
    sentences: int(),
    words: int(),
    sentenceWords: object({ middle: num(), low: num(), high: num() }),
    paragraphWords: num(),
    citations: int(),
  },
  {
    citationsInSentence: num(),
    firstPerson: num(),
    passive: num(),
    past: num(),
    caution: num(),
    emphasis: num(),
  },
);
/** The counts of the whole text and of each kind of section that was found. */
const parts = object(
  {},
  { whole: counts, introduction: counts, methods: counts, results: counts, discussion: counts },
);
/** `enough`: there are at least `least` texts, so the counts say something. With fewer the page says so. */
const learnedFrom = object({ texts: int(), least: int(), enough: bool(), parts });
const learnedText = object(
  {
    /** `<library>:<source>` for a source, the project path for a text of the person. */
    id: nonEmpty(),
    kind: oneOf(["own", "source"]),
    title: str(),
    words: int(),
    /** False: the person left it out, or it has no prose. */
    used: bool(),
    leftOut: bool(),
  },
  { language: str(), library: nonEmpty(), sourceId: nonEmpty() },
);
const view = object(
  {
    /** It rises with every save; 0: nobody has written the voice yet, and the writer is given none. */
    version: int(),
    /** The page as the person wrote it, in Markdown: for the whole text, and for each kind of section. */
    text: str(),
    sections,
    /** The earlier versions that can be restored, newest first. */
    versions: array(object({ version: int(), at: nonEmpty() })),
    /** The manuscripts that have a text of their own. */
    manuscripts: array(nonEmpty()),
  },
  {
    savedAt: nonEmpty(),
    /** The text of the manuscript that was asked for, when it has one: it takes the place of the project's there. */
    manuscript: object({ path: nonEmpty(), text: str(), sections }),
    /** What the last learning counted: the person's own texts weigh before the field's (decision 1). */
    learned: object(
      {
        at: nonEmpty(),
        own: learnedFrom,
        field: learnedFrom,
        texts: array(learnedText),
        /** There were more sources than are read at once. */
        truncated: bool(),
      },
      { journal: nonEmpty() },
    ),
  },
);
/** A sentence of the application with `{names}` where its values go: the page writes it in the person's language. */
const line = object({ text: nonEmpty(), values: record(num()) });

export const VOICE_METHODS = {
  /** The voice of the project: the page, its version, and what it was learned from. With `manuscript`, also that manuscript's own text. */
  "voice.get": { params: object({}, { manuscript: nonEmpty() }), result: view },
  /**
   * Counts the manner of the full texts of the project's libraries and of the person's own texts (`own`: project paths of
   * LaTeX, Markdown or plain text files). `leaveOut`: ids of sources that are not counted. Each list, when absent, is the
   * one of the last time. `journal`: the name of the one whose articles are left, to be said. No model is called and no text leaves the computer. It does not change the page.
   */
  "voice.learn": {
    params: object(
      {},
      { own: array(nonEmpty()), leaveOut: array(nonEmpty()), journal: nonEmpty() },
    ),
    result: view,
  },
  /** How many words of prose one of the person's own texts has: what it would be counted with. Nothing is kept. */
  "voice.words": {
    params: object({ path: nonEmpty() }),
    result: object({ path: nonEmpty(), words: int() }),
  },
  /**
   * A first text for the page, written from the counts by fixed rules, as sentences with their values: the page says them
   * and the person edits and saves them. `from`: whose counts they are. Nothing is saved.
   */
  "voice.draft": {
    params: object({}),
    result: object({
      from: oneOf(["own", "field", "none"]),
      text: array(line),
      sections: object(
        {},
        {
          introduction: array(line),
          methods: array(line),
          results: array(line),
          discussion: array(line),
        },
      ),
    }),
  },
  /**
   * The person saves the page, or with `manuscript` the text of one manuscript (empty: that manuscript has the project's
   * again). `base` is the version that was read: `conflict` when it is not the current one.
   */
  "voice.save": {
    params: object({ text: str(), base: int() }, { sections, manuscript: nonEmpty() }),
    result: view,
  },
  /** Makes an earlier version the current one, as a new version. */
  "voice.restore": { params: object({ version: int() }), result: view },
  /**
   * The runs of eight words or more that a manuscript (or a Markdown or text file) has in common with the full text of a
   * source of the project's libraries, outside quotations (decision 6). `from` and `to` are places of the file, and those of
   * the source are places of its stored text. `truncated`: not every source could be compared, or there were more runs.
   */
  "voice.copied": {
    params: object({ path: nonEmpty() }),
    result: object({
      runs: array(
        object({
          from: int(),
          to: int(),
          line: int(),
          words: int(),
          text: str(),
          source: object({
            id: nonEmpty(),
            title: str(),
            library: nonEmpty(),
            from: int(),
            to: int(),
          }),
        }),
      ),
      /** How many full texts it was compared with. */
      sources: int(),
      truncated: bool(),
    }),
  },
} as const;
