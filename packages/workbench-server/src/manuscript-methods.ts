/** Manuscripts: their text, builds, comments, proposals and history: the schemas of the protocol. Browser-safe: no Node import. */

import { INVARIANT_KINDS } from "@kinquiria/formats";
import { empty, revision, TASK_STATES } from "./common-schemas.js";
import {
  array,
  bool,
  int,
  lit,
  nonEmpty,
  nullable,
  num,
  object,
  oneOf,
  str,
  tagged,
  variants,
} from "./schema.js";

const buildEngines = ["pdflatex", "xelatex", "lualatex"] as const;

const buildTools = ["latexmk", "tectonic", ...buildEngines] as const;

/** What one step of a build ran, in order: the tool, how long, and its exit status (`null` when it was killed). */
const buildSteps = array(
  object({
    tool: oneOf([...buildTools, "bibtex", "biber"]),
    durationMs: int(),
    exit: nullable(int()),
  }),
);

const foundTool = object(
  {
    name: oneOf(["pdflatex", "xelatex", "lualatex", "latexmk", "tectonic", "bibtex", "biber"]),
    path: nonEmpty(),
  },
  { version: nonEmpty() },
);

const syncNone = ["not_built", "not_there", "outside"] as const;

/** One number of a kept table, for the text: `result` is the table's reference; the places count from 1, under the header. */
const ownValue = {
  entity: nonEmpty(),
  /** As it is printed, and as the table has it. */
  value: nonEmpty(),
  exact: nonEmpty(),
  /** What the table calls the row and the column; empty when it does not. */
  row: str(),
  column: str(),
  rowAt: int(),
  columnAt: int(),
  result: nonEmpty(),
  resultTitle: nonEmpty(),
  file: nonEmpty(),
};

const ownValueOptional = {
  from: nonEmpty(),
  estimate: lit(true),
  /** What the table says beside it (ADR-0095): "95" is the level of the interval `low` to `high`, in per cent. */
  unit: nonEmpty(),
  uncertainty: nonEmpty(),
  spread: oneOf(["±", "se", "sd"]),
  low: nonEmpty(),
  high: nonEmpty(),
  level: nonEmpty(),
  n: nonEmpty(),
  /** The TeX that says an estimate was read from a figure, and cites it. */
  credit: nonEmpty(),
  notebook: nonEmpty(),
};

const cellAsked = { result: nonEmpty(), row: int(), column: int() };

const artifactChoiceFields = {
  id: nonEmpty(),
  title: str(),
  artifact: nonEmpty(),
  format: str(),
  state: oneOf(["kept", "changed", "missing", "too_large", "unsupported"]),
  insertable: bool(),
} as const;

const artifactChoiceOptional = {
  /** Nobody gave it a name: its title says which cell it is of, and is no caption. */
  unnamed: lit(true),
  notebook: nonEmpty(),
  cell: nonEmpty(),
  cellNumber: int(),
  run: int(),
  /** The figure of several panels it is the picture of (ADR-0088). */
  composed: nonEmpty(),
  /** The pictures that figure is made of. */
  panels: array(nonEmpty()),
  /** The file of the project it is a copy of. */
  file: nonEmpty(),
  /** When it was kept, as an ISO date. */
  keptAt: nonEmpty(),
  /** What was kept since from the same place, when it is not the same. `id`: what the text would name to have it instead. */
  newer: object({ title: nonEmpty() }, { id: nonEmpty() }),
  /** The data it was made with that changed since (ADR-0094). */
  oldData: array(nonEmpty()),
  reason: nonEmpty(),
} as const;

const artifactChoice = object(artifactChoiceFields, artifactChoiceOptional);

/** What the build says about the bibliography it wrote (`manuscript.build`); each is absent when there is nothing to say. */
const bibliographyFields = {
  // `file` and `line` are the first place the key is cited (project-relative, 1-based).
  unresolvedCitations: array(object({ key: nonEmpty() }, { file: nonEmpty(), line: int() })),
  // ADR-0068 decision 6: a `kq` macro whose reference could not be used. `id` is the reference id (or the entity/field of
  // `\kqvalue`; empty for a macro written without an argument); `file` and `line` are its first use.
  unresolvedReferences: array(
    object(
      {
        id: str(),
        macro: oneOf(["kqcite", "kqfigure", "kqtable", "kqcaption", "kqvalue", "kqnote"]),
        reason: nonEmpty(),
      },
      { file: nonEmpty(), line: int() },
    ),
  ),
  bibliographyNotes: array(nonEmpty()),
};

export const proposalStatus = oneOf(["pending", "accepted", "rejected", "stale"]);

const proposalChange = tagged("type", {
  replace: object({
    type: lit("replace"),
    quote: str(),
    prefix: str(),
    suffix: str(),
    replacement: str(),
  }),
  create: object({ type: lit("create"), content: str() }),
});

const replaceChange = object({
  quote: str(),
  prefix: str(),
  suffix: str(),
  replacement: str(),
});

/** The place of a passage in a text that goes on changing (`text-anchor.ts` of the formats). */
export const textAnchor = object({ exact: nonEmpty(), prefix: str(), suffix: str(), start: int() });

/** Who said something and when; `byYou`: the person at the keyboard. */
const saidBy = { by: nonEmpty(), at: str() };

const byYou = { byYou: lit(true) };

/** It came in a review file (ADR-0086). */
const guest = { guest: lit(true) };

const commentKind = oneOf(["comment", "question", "suggestion", "todo"]);

const manuscriptComment = object(
  {
    id: nonEmpty(),
    path: nonEmpty(),
    kind: commentKind,
    ...saidBy,
    text: str(),
    /** The words it was made on, as they were then. */
    words: str(),
    /** Of a note of a PDF without a place in the text, all of it is empty. */
    anchor: object({ exact: str(), prefix: str(), suffix: str(), start: int() }),
    answers: array(object({ id: nonEmpty(), ...saidBy, text: str() }, byYou)),
  },
  {
    ...byYou,
    ...guest,
    resolved: object(saidBy, byYou),
    /** It was written on a PDF. `on`: the figure or the table; `struck`: its words were struck out. */
    printed: object({ page: int() }, { on: nonEmpty(), struck: lit(true) }),
    /** It is a note of the person's own, for nobody else: the path of the note. It has no answers and is not resolved. */
    note: nonEmpty(),
  },
);

const proposalShape = {
  id: nonEmpty(),
  path: nonEmpty(),
  status: proposalStatus,
  /** True when something the proposal read has changed since: always so for a stale one. */
  inputsChanged: bool(),
  ts: str(),
  /** Who suggests it: the agent, or a person by name. */
  by: object({ kind: oneOf(["agent", "person"]), name: nonEmpty() }, { ...byYou, ...guest }),
  change: proposalChange,
};

const proposalExtras = {
  rationale: str(),
  /** Where its words are; absent in a record made before suggestions had a place of their own. */
  anchor: textAnchor,
  /**
   * For a waiting suggestion of the agent in its place: what it changes that a rewording may not. Empty: it was checked and
   * nothing of that changes. `blocked`: it changes something nobody asked for, or it repeats a source (`repeats`), so it
   * cannot be accepted.
   */
  invariants: array(
    object({
      kind: oneOf(INVARIANT_KINDS),
      change: oneOf(["added", "removed"]),
      item: str(),
    }),
  ),
  blocked: lit(true),
  /** The words it has in a row as a source of the libraries has them (ADR-0080 decision 6), with that source. */
  repeats: array(
    object({
      words: str(),
      count: int(),
      source: object({ id: nonEmpty(), title: str(), library: nonEmpty() }),
    }),
  ),
  /** An answer to reviewers: how many points they made, and those it does not quote whole. */
  quotes: object({
    points: int(),
    missing: array(object({ point: int() }, { by: nonEmpty() })),
  }),
  /** The person's words that asked for that change. */
  asked: str(),
  /** The map a suggested note goes on too. */
  map: nonEmpty(),
  /** The language the person's words were put into, as a code (ADR-0022): what is replaced is what they wrote. */
  language: nonEmpty(),
  /** The model that wrote it. */
  model: nonEmpty(),
  /** The person's reason, when the decision carries one. */
  reason: str(),
  /** Files that changed since the proposal read them, when it went stale. */
  changed: array(object({ path: nonEmpty(), recorded: str(), current: str() })),
};

const manuscriptProposal = object(proposalShape, proposalExtras);

/** A suggestion as the conversation draws it (ADR-0035): on any file, with what its card says besides the change. */
export const suggestion = object(proposalShape, {
  ...proposalExtras,
  /** A new note: what it says, without the front matter of its file. */
  note: object({
    title: str(),
    text: str(),
    /** `used`: a note of the project has the tag already. */
    tags: array(object({ name: str(), used: bool() })),
  }),
  /** A change that waits, in whole lines with the one above, and how many other lines the file has. */
  lines: object({ before: str(), after: str(), unchanged: int() }, { above: str() }),
});

export const MANUSCRIPT_METHODS = {
  "manuscript.list": {
    params: empty,
    result: object(
      {
        files: // `document`: LaTeX builds it; the others are parts of one.
          array(
            object(
              { path: nonEmpty(), bytes: int(), revision },
              { title: str(), document: lit(true) },
            ),
          ),
      },
      // `main`: `locations.manuscript` of project.yaml, when it names a file inside the project.
      // `truncated`: more manuscripts exist than were listed (the scan is bounded).
      { main: nonEmpty(), truncated: lit(true) },
    ),
  },
  "manuscript.read": {
    params: object({ path: nonEmpty() }),
    result: object({
      text: str(),
      revision,
      outline: array(object({ level: int(), title: str(), line: int() })),
    }),
  },
  "manuscript.save": {
    params: object({ path: nonEmpty(), text: str(), baseRevision: nonEmpty() }),
    result: object({ revision }),
  },
  "manuscript.proposals": {
    params: object({}, { path: nonEmpty() }),
    result: object({ proposals: array(manuscriptProposal) }),
  },
  "manuscript.decide": {
    params: object(
      { proposalId: nonEmpty(), decision: oneOf(["accept", "reject"]) },
      { reason: str(), confirmed: bool() },
    ),
    result: object({ status: proposalStatus }),
  },
  // A person takes back a decision of theirs: an accepted change leaves the file (refused when the file moved on since),
  // a rejected one is offered again. The decision is kept; the change is proposed again under `proposalId`, a new id.
  "manuscript.undoDecision": {
    params: object({ proposalId: nonEmpty() }, { confirmed: bool() }),
    result: object({ proposalId: nonEmpty(), reverted: bool() }),
  },
  // Suggesting instead of editing: what the person's text changes of the file, kept as suggestions of theirs. One with an `id`
  // is written over the one that waits; `withdrawn` are taken back. The answer names each suggestion, in order.
  "manuscript.suggest": {
    params: object({
      path: nonEmpty(),
      suggestions: array(object({ change: replaceChange, anchor: textAnchor }, { id: nonEmpty() })),
      withdrawn: array(nonEmpty()),
    }),
    result: object({ ids: array(nonEmpty()) }),
  },
  // The comments on a manuscript, the resolved ones included (ADR-0034, amendment of 2026-12-24).
  "manuscript.comments": {
    params: object({ path: nonEmpty() }),
    /** `you`: the name of the person at the keyboard, as others see it on their comments. */
    result: object(
      { you: nonEmpty(), comments: array(manuscriptComment) },
      /** The person has not said yet how they sign: `you` is their account on this computer. */
      { unsigned: lit(true) },
    ),
  },
  // The versions of the texts (ADR-0086), kept by the application. `id`: of a version, or of one with a name.
  "history.list": {
    params: object({ path: nonEmpty() }),
    result: object(
      {
        /** Oldest first; the last is the text as it was last saved. */
        versions: array(
          object({
            id: nonEmpty(),
            at: str(),
            by: array(oneOf(["you", "agent", "outside"])),
            added: int(),
            removed: int(),
          }),
        ),
        /** Those with a name, of the person or (`own`) of the application, that have this file. */
        named: array(
          object(
            { id: nonEmpty(), at: str(), files: int() },
            {
              name: nonEmpty(),
              own: oneOf(["as-came", "before-agent", "before-restore", "sent", "submission"]),
            },
          ),
        ),
      },
      /** The last save could not be kept: the code of the error. */
      { problem: nonEmpty() },
    ),
  },
  "history.read": {
    params: object({ path: nonEmpty(), id: nonEmpty() }),
    result: object({ text: str() }),
  },
  /** What a version with a name would keep now. */
  "history.covers": {
    params: object({ path: nonEmpty() }),
    result: object({ texts: int(), bibliographies: int(), figures: int() }),
  },
  /** Names the text as it is now with all of its manuscript, or, with `id`, one of the list. */
  "history.name": {
    params: object({ path: nonEmpty(), name: nonEmpty() }, { id: nonEmpty() }),
    result: object({ id: nonEmpty() }),
  },
  "history.unname": { params: object({ id: nonEmpty() }), result: empty },
  /** `files`: how many changed. What was there is a version before anything is written. */
  "history.restore": {
    params: object({ path: nonEmpty(), id: nonEmpty(), baseRevision: revision }),
    result: object({ files: int(), revision }),
  },
  "history.space": {
    params: empty,
    result: object({
      versions: int(),
      files: int(),
      bytes: int(),
      named: int(),
      /** Those without a name older than thirty days, and what removing them would free. */
      old: object({ versions: int(), bytes: int() }),
    }),
  },
  "history.clear": { params: empty, result: empty },
  "manuscript.comment": {
    params: object({ path: nonEmpty(), anchor: textAnchor, kind: commentKind, text: nonEmpty() }),
    result: object({ id: nonEmpty() }),
  },
  "manuscript.comment.reply": {
    params: object({ commentId: nonEmpty(), text: nonEmpty() }),
    result: object({ id: nonEmpty() }),
  },
  "manuscript.comment.resolve": {
    params: object({ commentId: nonEmpty(), resolved: bool() }),
    result: empty,
  },
  /** The person chose the place again of a comment that lost it. */
  "manuscript.comment.place": {
    params: object({ commentId: nonEmpty(), anchor: textAnchor }),
    result: empty,
  },
  /** One's own comment nobody else answered, or with `answerId` one's own answer. */
  "manuscript.comment.delete": {
    params: object({ commentId: nonEmpty() }, { answerId: nonEmpty() }),
    result: empty,
  },
  /**
   * The manuscript as a folder that builds without the application: one `.tex`, its bibliography, its figures and the styles
   * beside it. `folder`: where the new folder is made (absolute, chosen by the person), the project when it is left out; in the result, its name. `missing`:
   * files the text names and the project does not have.
   */
  "manuscript.flatten": {
    params: object({ path: nonEmpty(), comments: bool(), pdf: bool() }, { folder: nonEmpty() }),
    result: object({ folder: nonEmpty(), files: int(), missing: array(str()) }),
  },
  /**
   * The manuscript as a Word document (`file`, in base64), with its figures, its numbers and its list of works. `model`: a Word
   * document, in base64, whose styles it takes. `missing`: figures and files that are not in it, and keys of works nobody has.
   * It needs the Pandoc of the application (`manuscript.pandoc.download`).
   */
  "manuscript.word": {
    params: object({ path: nonEmpty() }, { model: nonEmpty() }),
    result: object({ name: nonEmpty(), file: nonEmpty(), missing: array(str()) }),
  },
  /**
   * Slides or a poster begun from the manuscript (ADR-0098): the text of a new `.tex`, which nothing is written of here, and
   * `path`, a free name for it beside the manuscript. `results`: its sentences that give a number of the project.
   */
  "manuscript.talk": {
    params: object({ path: nonEmpty(), kind: oneOf(["slides", "poster"]) }),
    result: object({
      path: nonEmpty(),
      text: nonEmpty(),
      sections: int(),
      figures: int(),
      tables: int(),
      results: int(),
    }),
  },
  "manuscript.build": {
    // M2 of Phase M: before the tool runs, the build writes the generated `refs.bib` beside the manuscript from the keys it
    // cites. `unresolvedCitations` names the keys that matched no source of the project's libraries (the build still ran);
    // `bibliographyNotes` says in words what else the person should know (a `refs.bib` the application did not generate is
    // in the way and was left alone; an included file was missing, outside the project or not text; the preprocessor's own
    // notes: a manuscript that uses a `kq` macro without inputting `kq-generated/references`, a generated file that could not
    // be written or that a file of the person's is in the way of). `unresolvedReferences` is ADR-0068 decision 6: each `kq`
    // macro whose reference could not be used, shown in the PDF as `?? <id>: <reason>`; the build still ran. All are absent
    // when there is nothing to say.
    // Without a path it builds the main file of `locations.manuscript` in `project.yaml`.
    // Without a `tool` it takes latexmk, else Tectonic, else a plain engine run here (with bibtex or biber when the document
    // needs one). `engine` (pdflatex, xelatex, lualatex) overrides the manuscript's `% !TEX program = …` comment, which
    // overrides the default pdflatex; `tool` names the one tool to use. `steps` lists what ran, in order, when something did.
    params: object({}, { path: nonEmpty(), tool: oneOf(buildTools), engine: oneOf(buildEngines) }),
    result: variants("status", {
      toolchain_unavailable: object({ reason: nonEmpty() }),
      // The built PDF and the log, project-relative path; `logTruncated` when the start of the log was dropped.
      // `pdf` is beside the .tex (ADR-0067 d.3); `tool` and `durationMs` are what ran and for how long.
      built: object(
        {
          pdf: nonEmpty(),
          tool: oneOf(buildTools),
          durationMs: int(),
          log: str(),
          logTruncated: bool(),
        },
        { steps: buildSteps, ...bibliographyFields },
      ),
      // `tool` and `durationMs` are absent when no tool ran (`not_started`).
      failed: object(
        {
          cause: oneOf(["exit", "timeout", "cancelled", "no_output", "copy_failed", "not_started"]),
          reason: nonEmpty(),
          exit: nullable(int()),
          errors: array(str()),
          log: str(),
          logTruncated: bool(),
        },
        {
          tool: oneOf(buildTools),
          durationMs: int(),
          steps: buildSteps,
          /**
           * What this LaTeX lacks for this document (ADR-0090): the program of the bibliography, or files of packages, classes
           * and styles. `command` installs it with the system's own installer, for the person to run; absent when none is known.
           * `tectonic`: it was the application's Tectonic, or the person's, that ran.
           */
          lacks: object(
            { files: array(nonEmpty()) },
            { program: oneOf(["bibtex", "biber"]), command: nonEmpty(), tectonic: lit(true) },
          ),
          ...bibliographyFields,
        },
      ),
    }),
  },
  // A label gets another name in every file of the manuscript `path` belongs to: where it is defined (`\label`) and
  // wherever it is referred to (`\ref`, `\eqref`, `\cref` and the others). Refused when the new name is already a
  // label of the manuscript, is not a name a label can have, or no file has the old one. Every file is read and
  // checked before the first is written; each is then written against what was read. `files` lists the ones that
  // changed. The files on disk are what changes: a client saves what the person has typed before it asks.
  "manuscript.label.rename": {
    params: object({ path: nonEmpty(), from: nonEmpty(), to: nonEmpty() }),
    result: object({
      count: int(),
      files: array(object({ path: nonEmpty(), count: int(), revision: nonEmpty() })),
    }),
  },
  // SyncTeX (ADR-0013 decision 5): where a line of the source is in the PDF the last build made, and back. `path` is
  // the manuscript that was built; `file` is the file of the source the line is in, when it is another one (a chapter
  // the manuscript reads); without it, the manuscript itself. Lengths are PDF points from the top left corner of the
  // page. `line` of the answer is the line that was found: the nearest with something on a page when the asked one
  // has nothing. `none` says why: `not_built` (no build has kept it), `not_there` (nothing near that line, or of that
  // file, is in the PDF), `outside` (the place comes from a file that is not in the project: a class, a package).
  "manuscript.sync.forward": {
    params: object({ path: nonEmpty(), line: int() }, { file: nonEmpty() }),
    result: variants("status", {
      found: object({
        pdf: nonEmpty(),
        line: int(),
        rects: array(object({ page: int(), x: num(), y: num(), width: num(), height: num() })),
      }),
      none: object({ why: oneOf(syncNone) }),
    }),
  },
  // The file of the project and the line a place of a page of the built PDF comes from.
  "manuscript.sync.inverse": {
    params: object({ path: nonEmpty(), page: int(), x: num(), y: num() }),
    result: variants("status", {
      found: object({ file: nonEmpty(), line: int() }),
      none: object({ why: oneOf(syncNone) }),
    }),
  },
  // What the editor's pickers, completion and hover list of the project's references (ADR-0068 decisions 3, 8, 9), by `type`:
  // one method, because every picker asks the same question of a different kind of reference and the editor refreshes them
  // all on the same event. Read-only. Each row's `state` and `reason` come from the check the build makes for the same
  // reference, so `reason` is word for word what the PDF would carry after `?? <id>:`. A figure or table is `kept`, or
  // `changed` since it was kept, `missing`, `too_large`, or `unsupported` (a format that cannot be one); a value is
  // `admitted`, or `drifted` (listed by name, with no value); a passage has a `page`, has `no_page`, or has `no_key`.
  // A value's `value` is as the PDF prints it. A row refreshes on `files.changed` (notes, kept files and ledgers of the
  // project are files of the project).
  "manuscript.references": {
    params: object({ type: oneOf(["figure", "table", "value", "passage", "note"]) }),
    result: variants("type", {
      figure: object({ figures: array(artifactChoice) }),
      table: object({
        tables: array(
          object(artifactChoiceFields, {
            ...artifactChoiceOptional,
            rows: int(),
            columns: int(),
            // Read from a figure (ADR-0082). `credit`: the TeX that says so in the caption, and cites the source.
            estimate: object({ chart: nonEmpty(), from: nonEmpty(), credit: nonEmpty() }),
            // Copied from a table of a paper, whose numbers they are.
            printed: object({ from: nonEmpty(), credit: nonEmpty() }),
          }),
        ),
      }),
      value: object(
        {
          values: array(
            object(
              {
                name: nonEmpty(),
                entity: nonEmpty(),
                field: nonEmpty(),
                kind: str(),
                state: oneOf(["admitted", "drifted"]),
                insertable: bool(),
              },
              {
                value: str(),
                reason: nonEmpty(),
                // A number of a table the person kept (ADR-0084 decision 7). `state` is of the file it was read from; `newer`, the
                // table kept since from the same place when it says another number, or (no `value`) when it does not have it.
                own: object(
                  { ...ownValue, state: oneOf(["kept", "changed", "missing"]) },
                  {
                    ...ownValueOptional,
                    newer: object({ title: nonEmpty() }, { value: nonEmpty() }),
                    /** The data its table was made with that changed since. */
                    oldData: array(nonEmpty()),
                  },
                ),
              },
            ),
          ),
        },
        {
          // Why no number of a kept table can be put in the text: it is admitted in a library, and there is none, or none to write in.
          closed: oneOf(["no_library", "read_only"]),
        },
      ),
      passage: object({
        passages: array(
          object(
            {
              id: nonEmpty(),
              source: str(),
              state: oneOf(["page", "no_page", "no_key"]),
              insertable: bool(),
            },
            { quote: str(), citeKey: nonEmpty(), page: int(), reason: nonEmpty() },
          ),
        ),
      }),
      // What `\\kqnote` takes: a free note, or a quoted answer of the agent (`by` says which).
      note: object({
        notes: array(
          object(
            {
              id: nonEmpty(),
              title: nonEmpty(),
              by: oneOf(["person", "agent"]),
              insertable: bool(),
            },
            { reason: nonEmpty(), words: array(str()) },
          ),
        ),
      }),
    }),
  },
  // What the records of the project show was done, as the methods of this manuscript say it and in its language: the searches, the
  // analyses that made the kept results, the programs, and each systematic review. `section`: its section of methods, when it has one.
  "manuscript.records": {
    params: object({ path: nonEmpty() }),
    result: object(
      {
        parts: array(
          object({
            id: nonEmpty(),
            title: nonEmpty(),
            // Each block is one of the three.
            blocks: array(object({}, { text: nonEmpty(), quote: str(), items: array(nonEmpty()) })),
          }),
        ),
      },
      { section: nonEmpty() },
    ),
  },
  // Suggests those parts at the end of that section, or in a section it makes before the references. `path`: the file it is in.
  "manuscript.records.put": {
    params: object({ path: nonEmpty(), parts: array(nonEmpty()) }),
    result: object({ path: nonEmpty(), proposalId: nonEmpty(), line: int() }),
  },
  // A table or a picture of the project that goes into a manuscript: a copy of it as it is now is kept, and `reference` is the id
  // the text names. The same bytes again are the same id. Refused in words for what a page does not take.
  "manuscript.file.keep": {
    params: object({ path: nonEmpty() }),
    result: object({ type: oneOf(["figure", "table"]), reference: nonEmpty() }),
  },
  // One number of a table the person kept (ADR-0084 decision 7): `row` counts from 0 under the header, `column` from 0. The server
  // reads the cell from the kept file; `look` says what would be printed and writes nothing, `keep` admits it in a library, once,
  // and gives the same answer. The text is `\\kqvalue{<entity>/value}`, and `/uncertainty`, `/low`, `/high` and `/n` for what its table says beside it.
  "manuscript.value.look": {
    params: object(cellAsked, { decimals: int() }),
    result: object(ownValue, ownValueOptional),
  },
  "manuscript.value.keep": {
    params: object(cellAsked, { decimals: int() }),
    result: object(ownValue, ownValueOptional),
  },
  // What the build's scan finds in the manuscript and the files it inputs: the `kq` macros it uses (by name) and whether the
  // manuscript or a file it inputs inputs `kq-generated/references` (`own`: the file itself does). The editor's "the definitions are not input" line is this, not its own guess.
  "manuscript.definitions": {
    params: object({ path: nonEmpty() }),
    result: object({ uses: array(nonEmpty()), inputs: bool(), own: bool() }),
  },
  // Whether a build of the manuscript `path` belongs to would now print something else with the same text, because what the
  // project keeps changed since the last one: a claim with a new version, a source of the library, a result kept again. Nothing
  // is written. `state` names what would be written, so that the same answer is not acted on twice.
  "manuscript.outdated": {
    params: object({ path: nonEmpty() }),
    result: object({ changed: bool() }, { state: nonEmpty() }),
  },
  // What would stop a build, before any (ADR-0114), for the manuscript `path` belongs to: `files` are the packages and classes
  // it loads that the LaTeX of this computer does not have, with where they are named, and `command` installs them, for the
  // person to run; `notLoaded` are the commands and environments it uses whose package it does not load. Nothing is said when
  // no LaTeX can be asked, and of `files` nothing either with Tectonic, which fetches them.
  "manuscript.lacks": {
    params: object({ path: nonEmpty() }),
    result: object(
      {
        files: array(object({ file: nonEmpty() }, { path: nonEmpty(), line: int() })),
        notLoaded: array(
          object({ name: nonEmpty(), package: nonEmpty(), path: nonEmpty(), line: int() }),
        ),
      },
      // `unasked`: no LaTeX could be asked, so nothing is known.
      { command: nonEmpty(), unasked: lit(true) },
    ),
  },
  // The manuscript a file belongs to: `root` is the main manuscript of the project when `path` is a part it brings in (a file
  // with no document of its own), else `path` itself. `files` are the .tex files of that manuscript in reading order, and
  // `labels` every `\\label` in them with what it names. Read from the disk, by the scan of the build.
  "manuscript.structure": {
    params: object({ path: nonEmpty() }),
    result: object(
      {
        root: nonEmpty(),
        files: array(nonEmpty()),
        // The sections in reading order: those of a file that is brought in are where it is brought in. `number` as LaTeX gives it.
        outline: array(
          object(
            { level: int(), title: str(), file: nonEmpty(), line: int() },
            { number: nonEmpty() },
          ),
        ),
        // The figures and tables in reading order, with the number LaTeX gives them when their caption has one. `caption` as it is
        // written, `kept` the results of the project it draws, `pictures` the files it names.
        floats: array(
          object(
            {
              kind: oneOf(["figure", "table"]),
              file: nonEmpty(),
              line: int(),
              kept: array(nonEmpty()),
              pictures: array(nonEmpty()),
            },
            { number: nonEmpty(), caption: nonEmpty() },
          ),
        ),
        // Where a source, a reference or a value of the project is written: `argument` is what is between the braces of the macro.
        // A citation is `cite`, whatever its command, once for each key.
        // `command` is the one a source is cited with ("citep").
        uses: array(
          object(
            { macro: nonEmpty(), argument: str(), file: nonEmpty(), line: int() },
            { command: nonEmpty() },
          ),
        ),
        labels: array(
          object({
            name: nonEmpty(),
            kind: oneOf(["equation", "figure", "table", "section", "statement"]),
            file: nonEmpty(),
            line: int(),
          }),
        ),
      },
      // The language its preamble says it is written in ("es").
      { language: nonEmpty() },
    ),
  },
  // What LaTeX is on this computer's PATH and which way a build would take (M0 of Phase M). Read-only; looked at once for the
  // life of the server, `refresh` looks again. A version is the first line the tool prints for `--version`, absent when it
  // did not answer; `distribution` is named only when a version text states it.
  "manuscript.toolchain": {
    params: object({}, { refresh: bool() }),
    result: object(
      {
        engines: array(foundTool),
        drivers: array(foundTool),
        bibliography: array(foundTool),
      },
      {
        distribution: object({ name: oneOf(["TeX Live", "MiKTeX", "Tectonic"]) }, { year: int() }),
        // The one of the person's own LaTeX when the managed Tectonic is in use beside it.
        own: object({ name: oneOf(["TeX Live", "MiKTeX", "Tectonic"]) }, { year: int() }),
        route: object({ tool: nonEmpty(), path: nonEmpty() }),
        // The Tectonic the application manages (ADR-0066 second amendment). Present on a server that has an application folder: `release` says what a download
        // would fetch (absent when the release has no build for this computer); the rest is there once it is installed.
        // `inUse` is whether a build takes it: an environment found on the computer wins, so it is false then.
        managed: object(
          { installed: bool(), inUse: bool(), keptIn: nonEmpty(), cacheDir: nonEmpty() },
          {
            version: nonEmpty(),
            path: nonEmpty(),
            programBytes: int(),
            cacheBytes: int(),
            release: object(
              { version: nonEmpty(), host: nonEmpty(), bytes: int() },
              { programBytes: int() },
            ),
          },
        ),
      },
    ),
  },
  // Fetches the Tectonic the application manages. `consent` must be the literal `true`: the person confirmed. The work is
  // the `managed_tool` task of `tasks.list` / `task.updated`; a failed or cancelled run leaves nothing on disk.
  "manuscript.tectonic.download": {
    params: object({ consent: lit(true) }),
    result: object({ taskId: nonEmpty() }),
  },
  "manuscript.tectonic.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  // Deletes Tectonic's package cache (the application's own folder), and nothing else.
  "manuscript.tectonic.clearCache": { params: empty, result: object({ freedBytes: int() }) },
  // Deletes Tectonic, its cache and any partial download from the application's folder; refused while a download runs.
  "manuscript.tectonic.remove": { params: empty, result: empty },
  // The Pandoc that writes Word documents: the same three as for Tectonic. What is installed is in `startup.readiness`.
  "manuscript.pandoc.download": {
    params: object({ consent: lit(true) }),
    result: object({ taskId: nonEmpty() }),
  },
  "manuscript.pandoc.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  "manuscript.pandoc.remove": { params: empty, result: empty },
  // The LTeX+ the application manages (M8a, grammar and spelling): what is installed, measured on the disk, and what a download
  // would fetch (`release`, absent when the release has no build for this computer). `path` is the launcher the next unit starts.
  "manuscript.ltex.status": {
    params: empty,
    result: object(
      { installed: bool(), keptIn: nonEmpty() },
      {
        version: nonEmpty(),
        path: nonEmpty(),
        diskBytes: int(),
        // The languages this installation can check: the modules found in its `lib/`.
        languages: array(object({ code: nonEmpty(), name: nonEmpty() })),
        release: object(
          { version: nonEmpty(), host: nonEmpty(), bytes: int() },
          { programBytes: int() },
        ),
      },
    ),
  },
  // Fetches LTeX+ with its Java runtime. `consent` must be the literal `true`: the person confirmed. The work is the
  // `managed_tool` task of `tasks.list` / `task.updated`; a failed or cancelled run leaves nothing on disk.
  "manuscript.ltex.download": {
    params: object({ consent: lit(true) }),
    result: object({ taskId: nonEmpty() }),
  },
  "manuscript.ltex.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  // Deletes LTeX+, its Java runtime and any partial download from the application's folder; refused while a download runs.
  "manuscript.ltex.remove": { params: empty, result: empty },
  // The Lean that checks derivations, with Mathlib (ADR-0085): the same three. What is installed is in `startup.readiness`.
  "proofs.lean.download": {
    params: object({ consent: lit(true) }),
    result: object({ taskId: nonEmpty() }),
  },
  "proofs.lean.cancel": {
    params: object({ taskId: nonEmpty() }),
    result: object({ taskId: nonEmpty(), state: oneOf(TASK_STATES) }),
  },
  "proofs.lean.remove": { params: empty, result: empty },
} as const;

export const MANUSCRIPT_EVENTS = {
  /** The versions of these files are others: read them again. */
  "history.changed": object({ paths: array(nonEmpty()) }),
  "manuscript.changed": object({ path: nonEmpty(), revision }),
  /** A comment or a suggestion on this manuscript was made, changed or decided: read them again. */
  "manuscript.review.changed": object({ path: nonEmpty() }),
} as const;
