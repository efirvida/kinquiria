/**
 * What a person made around a reference in another program: their notes, their marks on its PDF and the collections it is in
 * (ADR-0115). It waits with the document to review and is given when the document is in a library: each thing once, so that what
 * the person deletes here does not come back when the other program is read again.
 */
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { layoutPath } from "@kinquiria/core";
import { jsonText, writeWhole } from "@kinquiria/core/write-file";
import { loadPdfjs } from "@kinquiria/harness";
import {
  type AnnotationColor,
  type AnnotationRecord,
  buildAnchor,
  cleanTags,
  formatAnnotation,
  type NoteOrigin,
  type PdfAnchor,
} from "@kinquiria/library";
import { inTurn } from "./in-turn.js";
import { writeNote, writeNoteFile } from "./notebook-notes.js";

/** A rectangle of a page as a PDF says it: in points, two corners, from its bottom left. */
export type Box = readonly [x1: number, y1: number, x2: number, y2: number];

export interface BroughtNote {
  /** What it is in the other program, always the same. */
  readonly key: string;
  /** Markdown. */
  readonly text: string;
  readonly tags: readonly string[];
  /** ISO 8601. */
  readonly created?: string;
}
export interface BroughtMark extends BroughtNote {
  /** 1-based. */
  readonly page: number;
  readonly boxes: readonly Box[];
  /** The words of the PDF that it marks. */
  readonly quote?: string;
  readonly color?: AnnotationColor;
  /** It is on the PDF that came with the reference, and not on another one. */
  readonly placed: boolean;
}
export interface Brought {
  readonly notes: readonly BroughtNote[];
  readonly marks: readonly BroughtMark[];
  /** The collections it is in, each with those above it: `["Thesis", "Chapter 2"]`. */
  readonly collections: readonly (readonly string[])[];
}
export const NOTHING: Brought = { notes: [], marks: [], collections: [] };
export const sizeOf = ({ notes, marks, collections }: Brought): number =>
  notes.length + marks.length + collections.length;

/** Where a document went, with its PDF when it has one. */
export interface Arrived {
  readonly libraryId: string;
  /** `<library>:<source>`. */
  readonly ref: string;
  /** What a person calls it. */
  readonly name: string;
  readonly pdf?: { readonly asset: string; readonly bytes: Uint8Array };
}

export function createBrought(options: {
  readonly projectDir: string;
  readonly now: () => Date;
  readonly origin: () => NoteOrigin;
  /** Where a document is now; nothing while it waits. */
  arrived(documentId: string): Arrived | undefined;
  bind(labels: readonly string[]): string[];
  /** The names that a note of the project cannot take. */
  taken(): ReadonlySet<string>;
  /** Files a reference under a theme for each collection, made when it is not there. */
  file(arrived: Arrived, collections: readonly (readonly string[])[]): Promise<void>;
  changed(): void;
}) {
  const folder = layoutPath(options.projectDir, "imports", "brought");
  const fileOf = (id: string) => join(folder, `${id}.json`);
  /** What was given already, one key in each line: of the whole project, for a reference that changed there is a new document. */
  const givenFile = join(folder, "given.txt");
  let givenKeys: Set<string> | undefined;
  const given = (): Set<string> => {
    givenKeys ??= new Set(
      existsSync(givenFile) ? readFileSync(givenFile, "utf8").split("\n").filter(Boolean) : [],
    );
    return givenKeys;
  };
  const gave = (key: string) => {
    const line = key.replace(/\n/g, " ");
    given().add(line);
    mkdirSync(folder, { recursive: true });
    appendFileSync(givenFile, `${line}\n`);
  };
  const waitingOf = (id: string): Brought | undefined =>
    existsSync(fileOf(id)) ? (JSON.parse(readFileSync(fileOf(id), "utf8")) as Brought) : undefined;
  const wait = (id: string, brought: Brought) => {
    if (sizeOf(brought) === 0) rmSync(fileOf(id), { force: true });
    else writeWhole(fileOf(id), jsonText(brought));
  };
  const turn = inTurn();
  const collectionKey = (id: string, collection: readonly string[]) =>
    `${id} ${collection.join("\u001f").replace(/\n/g, " ")}`;

  /** What of it was not given yet. */
  function left(id: string, brought: Brought): Brought {
    const before = given();
    return {
      notes: brought.notes.filter(({ key }) => !before.has(key)),
      marks: brought.marks.filter(({ key }) => !before.has(key)),
      collections: brought.collections.filter((one) => !before.has(collectionKey(id, one))),
    };
  }

  const record = (
    arrived: Arrived,
    one: BroughtNote,
    kind: AnnotationRecord["kind"],
    anchor: PdfAnchor,
  ): AnnotationRecord => {
    const created = one.created ?? options.now().toISOString();
    const tags = cleanTags(options.bind(cleanTags(one.tags)));
    return {
      id: `R-${randomBytes(4).toString("hex")}`,
      kind,
      author: "person",
      created,
      updated: created,
      ref: arrived.ref,
      anchor,
      text: one.text,
      ...options.origin(),
      ...(tags.length === 0 ? {} : { tags }),
    };
  };
  const keep = (called: string, text: string) =>
    writeNoteFile(options.projectDir, called, text, options.taken());

  const freeNote = (one: BroughtNote, called: string, about?: string) =>
    writeNote(
      options.projectDir,
      {
        title: titleOf(one.text) ?? called,
        // A note of one line is its title.
        text: [
          one.text === titleOf(one.text) ? "" : one.text.replace(/^#{1,6} .*\n*/, ""),
          ...(about === undefined ? [] : [about]),
        ]
          .join("\n\n")
          .trim(),
        tags: cleanTags(options.bind(cleanTags(one.tags))),
        now: one.created === undefined ? options.now() : new Date(one.created),
        origin: options.origin(),
        from: "notes",
      },
      options.taken(),
    );

  /** A note on the source as a whole, on its PDF; without one there is nothing to be on, and it names the reference. */
  async function giveNote(arrived: Arrived, one: BroughtNote): Promise<void> {
    if (arrived.pdf === undefined) {
      await freeNote(one, arrived.name, `[[ref:${arrived.ref}]]`);
      return;
    }
    const title = titleOf(one.text) ?? arrived.name;
    const anchor = buildAnchor({ asset: arrived.pdf.asset, page: 1, rects: [] });
    await keep(title, formatAnnotation({ ...record(arrived, one, "note", anchor), title }));
  }

  /** Each mark on its page, as a person makes one here. */
  async function giveMarks(
    arrived: Arrived,
    { asset, bytes }: NonNullable<Arrived["pdf"]>,
    marks: readonly BroughtMark[],
  ): Promise<void> {
    const { getDocument } = await loadPdfjs();
    // Its own copy: pdf.js takes the bytes it is given.
    const task = getDocument({ data: new Uint8Array(bytes), disableFontFace: true, verbosity: 0 });
    try {
      const document = await task.promise;
      for (const page of new Set(marks.map((mark) => mark.page))) {
        const viewport = (await document.getPage(page)).getViewport({ scale: 1 });
        for (const mark of marks.filter((one) => one.page === page)) {
          const rects = mark.boxes.map((box) => {
            const [x1, y1] = shown(viewport.transform, box[0], box[1]);
            const [x2, y2] = shown(viewport.transform, box[2], box[3]);
            return [
              Math.min(x1, x2),
              Math.min(y1, y2),
              Math.abs(x2 - x1),
              Math.abs(y2 - y1),
            ] as const;
          });
          const quote = mark.quote ?? "";
          const anchor = buildAnchor({
            asset,
            page,
            rects,
            ...(quote === "" ? {} : { quote: { pageText: quote, start: 0, end: quote.length } }),
          });
          await keep(
            `${arrived.name} p${page}`,
            formatAnnotation({
              ...record(arrived, mark, mark.text === "" ? "highlight" : "note", anchor),
              ...(mark.color === undefined ? {} : { color: mark.color }),
            }),
          );
          gave(mark.key);
        }
      }
    } finally {
      await task.destroy();
    }
  }

  /** The marks with no page to be on, as one note with the words that they mark. */
  const listed = (marks: readonly BroughtMark[], title: string): BroughtNote => ({
    key: "",
    text: `# ${title}\n\n${[...marks]
      .sort((a, b) => a.page - b.page)
      .map(({ quote = "", text, page }) =>
        [
          ...(quote === "" ? [] : [`> ${quote.replace(/\s+/g, " ")}`]),
          `${text === "" ? "" : `${text} `}(p. ${page})`,
        ].join("\n\n"),
      )
      .join("\n\n")}`,
    tags: marks.flatMap(({ tags }) => tags),
  });

  /** Gives a document what waits for it, when it is in a library. What could not be given goes on waiting. */
  async function give(id: string): Promise<void> {
    const waits = waitingOf(id);
    const arrived = waits && options.arrived(id);
    if (waits === undefined || arrived === undefined) return;
    const now = left(id, waits);
    try {
      for (const note of now.notes) {
        await giveNote(arrived, note);
        gave(note.key);
      }
      const placed = arrived.pdf === undefined ? [] : now.marks.filter((mark) => mark.placed);
      const others = now.marks.filter((mark) => !placed.includes(mark));
      if (others.length > 0) {
        await giveNote(arrived, listed(others, arrived.name));
        for (const { key } of others) gave(key);
      }
      if (arrived.pdf !== undefined && placed.length > 0)
        await giveMarks(arrived, arrived.pdf, placed);
      if (now.collections.length > 0) {
        await options.file(arrived, now.collections);
        for (const one of now.collections) gave(collectionKey(id, one));
      }
    } finally {
      wait(id, left(id, now));
      options.changed();
    }
  }

  return {
    /**
     * Keeps what came with each document, instead of what was kept before, and gives it to those that are in a library already.
     * Answers how many notes and marks came that were not here.
     */
    keep: (came: ReadonlyMap<string, Brought>): Promise<number> =>
      turn(async () => {
        let fresh = 0;
        for (const [id, brought] of came) {
          const now = left(id, brought);
          const { notes, marks } = waitingOf(id) ?? NOTHING;
          const known = new Set([...notes, ...marks].map(({ key }) => key));
          fresh += [...now.notes, ...now.marks].filter(({ key }) => !known.has(key)).length;
          wait(id, now);
          await give(id);
        }
        return fresh;
      }),
    /** Notes of no reference: free notes of the project, each once. Answers how many were not here. */
    free: (notes: readonly BroughtNote[]): Promise<number> =>
      turn(async () => {
        const fresh = notes.filter(({ key }) => !given().has(key));
        for (const note of fresh) {
          await freeNote(note, "note");
          gave(note.key);
        }
        if (fresh.length > 0) options.changed();
        return fresh.length;
      }),
    give: (id: string): Promise<void> => turn(() => give(id)),
    /** What comes with a document that waits. */
    of: waitingOf,
    /** A document that is no longer here takes with it what waited. */
    forget: (id: string): Promise<void> => turn(() => wait(id, NOTHING)),
  };
}
export type BroughtService = ReturnType<typeof createBrought>;

/** What a note is called: its title, or its first words. */
function titleOf(text: string): string | undefined {
  const [first = ""] = text.split("\n").filter((line) => line.trim() !== "");
  const words = first
    .replace(/^(?:#{1,6}|>|-|\d+\.) /, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\\(.)|\*+|~~/g, "$1")
    .trim();
  return words === "" ? undefined : words.length <= 80 ? words : `${words.slice(0, 79).trimEnd()}…`;
}

/** A place of a page as it is shown, from the one the PDF says: a page may be turned, or cut. */
function shown(
  [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0]: readonly number[],
  x: number,
  y: number,
): readonly [number, number] {
  return [a * x + c * y + e, b * x + d * y + f];
}
