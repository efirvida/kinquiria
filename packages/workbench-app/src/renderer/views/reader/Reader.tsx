import {
  type AnnotationColor,
  buildAnchor,
  DEFAULT_ANNOTATION_COLOR,
  withoutEquations,
} from "@kinquiria/library/annotations";
import { useLingui } from "@lingui/react/macro";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getAppearance, togglePages } from "../../appearance/appearance";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { excerpt, findPassage } from "../../pdf/anchor";
import { chartOfFigure } from "../../pdf/chart-of-figure";
import { drawFigure } from "../../pdf/figure-picture";
import { objectUnder, regionOf } from "../../pdf/figures";
import { colourRows, useColourNames } from "../../pdf/HighlightColours";
import { URGENCY, workOf } from "../../pdf/page-work";
import { byPage, isRegion, isWhole, passagesOf, quoteIn } from "../../pdf/passages";
import type { OpenedPdf } from "../../pdf/pdf";
import { type Jump, ReaderPages } from "../../pdf/ReaderPages";
import { inboxIdOf, type ReaderTarget } from "../../pdf/target";
import {
  type Annotation,
  type DetectedObject,
  type Found,
  NO_MATCHES,
  type PageActions,
  type Pending,
  type Tool,
} from "../../pdf/types";
import { useFigureName } from "../../pdf/useFigureName";
import { usePageSizes } from "../../pdf/usePageSizes";
import {
  SCAN_ALL_UP_TO,
  useAnnotations,
  useOpenPdf,
  usePageTexts,
  usePlacements,
} from "../../pdf/useReader";
import { goFile } from "../../route";
import { useLookingIn } from "../../shell/looking";
import { copyCanvas, copyText, type ImageClipboard } from "../../ui/clipboard";
import { Failure } from "../../ui/Failure";
import { FindBar } from "../../ui/FindBar";
import { putInManuscript } from "../../ui/into-manuscript";
import { Menu, type MenuAction, type MenuPlace, type MenuRow, type MenuRows } from "../../ui/Menu";
import { useMenuCommands } from "../../ui/menu-commands";
import type { AgentContext } from "../agent/DockAgent";
import { ClaimFromDialog } from "../notes/ClaimFromDialog";
import { MakeNoteDialog } from "../notes/NoteDialogs";
import { labelsOf, type NoteFields } from "../notes/NoteForm";
import { ownTag, tagsOf } from "../notes/note-tags";
import { type NoteSubject, useNoteActions } from "../notes/useNoteActions";
import { useTagSuggestions } from "../notes/useTagSuggestions";
import type { Under } from "./Beside";
import { EvidenceCard, inHand } from "./EvidenceCard";
import { FigureBar } from "./FigureBar";
import { FigurePicture } from "./FigurePicture";
import { findEvidence } from "./find-evidence";
import { NoteCard, NoteEditor } from "./NoteCard";
import { EquationDialog, EquationOfNote, type PrintedBox, TableDialog } from "./Printed";
import { usePassageHighlight } from "./passage-highlight";
import { ReaderContents } from "./ReaderContents";
import type { DockTab } from "./ReaderDock";
import { ReaderNotes, usePlaceName } from "./ReaderNotes";
import { ReaderNotice, ReplacedNotice, RetractedNotice } from "./ReaderNotice";
import { ReaderReference } from "./ReaderReference";
import { ReaderToolbar } from "./ReaderToolbar";
import { placeAgain } from "./replace";
import { ScanNotice } from "./ScanNotice";
import { SelectionBar } from "./SelectionBar";
import { SharedNotes } from "./SharedNotes";
import { useBlankStart, useScan } from "./scan";
import { useContents } from "./useContents";
import { useEquations } from "./useEquations";
import { useFind } from "./useFind";
import { useHighlightColour } from "./useHighlightColour";
import { useShortName } from "./useShortName";
import { useZoom } from "./useZoom";

/** What is open beside a passage: a note to read, to change or to put behind a claim, or a passage that will be one. */
type Card =
  | { readonly kind: "read" | "edit" | "evidence"; readonly id: string }
  | { readonly kind: "new"; readonly made: Pending }
  | { readonly kind: "passage"; readonly made: Pending; note(): Promise<string> };

const NONE: readonly never[] = [];

/** How much larger than on the page a figure is copied. */
const COPIED_AT = 3;

/** The width the picture beside what was read is drawn for, in CSS pixels. */
const EXTRACTED_FOR = 640;

/** Where on its page a note without a place shows its form. */
const TOP_OF_PAGE: Pending["rects"] = [[40, 24, 0, 16]];

/** The figures, the tables, the equations and the headings the reader found in this PDF. */
function useFound(pdf: OpenedPdf | undefined): Found | undefined {
  const bridge = useBridge();
  const doc = pdf?.doc;
  const handle = pdf?.handle;
  const [found, setFound] = useState<Found>();
  useEffect(() => {
    setFound(undefined);
    if (doc === undefined || handle === undefined) return;
    let live = true;
    // The first page is on screen before the whole file is looked through.
    const forget = workOf(doc).add({
      urgency: () => URGENCY.background,
      run: async () => {
        bridge.request("reader.objects", { handle }).then(
          (answer) => live && setFound(answer),
          // Nothing found is a reader without the shortcut: a figure can still be boxed by hand.
          () => live && setFound({ objects: NONE, headings: NONE }),
        );
      },
    });
    return () => {
      live = false;
      forget();
    };
  }, [bridge, doc, handle]);
  return found;
}

/** What a caption says when its table began on another page. */
const CONTINUED = /[([]\s*(?:cont|suite)/iu;

/** Where a table goes on after a page: the first table of the next one, when it has no name of its own or has the same. */
function goesOn(
  objects: readonly DetectedObject[],
  page: number,
  name: string,
  from?: number,
): Pending["rects"][number] | undefined {
  // Only the last table of a page goes on after it.
  if (
    from !== undefined &&
    objects.some((item) => item.kind === "table" && item.page === page && item.y > from + 1)
  )
    return undefined;
  const [first] = objects
    .filter((item) => item.kind === "table" && item.page === page + 1)
    .sort((a, b) => a.y - b.y);
  if (first === undefined) return undefined;
  const { caption } = first;
  const same =
    caption?.toLowerCase().startsWith(name.toLowerCase()) &&
    // "Table 2" is neither "Table 21" nor "Table 2.1".
    !/^\.?\d/.test(caption.slice(name.length));
  if (caption !== undefined && !same && !CONTINUED.test(caption)) return undefined;
  return [first.x, first.y, first.width, first.height];
}

/** Where a link asks to open the PDF: its page, the words to show there, and the address, so that the same link asks again. */
export interface AskedPlace {
  readonly page: number | undefined;
  readonly quote: string | undefined;
  readonly hash: string;
}

/** The dock beside the reader, which belongs to the page it is in. */
export interface ReaderSide {
  show(tab: DockTab): void;
  /** Asks the agent; without `about` it is about the page on screen, and without `text` the person writes the question. */
  ask(about: AgentContext | undefined, text: string | undefined): void;
}

/** The pieces of the reader, for the page to put where it has them. */
export interface ReaderParts {
  readonly title: string;
  /** The tools and the pages. They go in an element of the class `rd-main`, with this `ref`. */
  readonly body: ReactNode;
  readonly frame: RefObject<HTMLElement | null>;
  /** The reference of the PDF, or a claim opened from it. */
  readonly details: ReactNode;
  readonly notes: ReactNode;
  /** What a question is about when nothing is chosen. */
  readonly onPage: AgentContext;
}

/**
 * The one reader of PDFs (reader.html): the pages with their tools, what a passage opens, the notes and the reference. The
 * Library shows it as a tab of its own (ReaderShell) and Files as the viewer of a PDF (FileReader).
 */
export function Reader({
  target,
  asked,
  side,
  isCurrent = () => true,
  onPages,
  children,
}: {
  target: ReaderTarget;
  asked: AskedPlace;
  side: ReaderSide;
  /** With two files side by side, the keys of the page act on one of them. */
  isCurrent?: () => boolean;
  /** How many pages the PDF has, once it is open. */
  onPages?: (pages: number) => void;
  children(parts: ReaderParts): ReactNode;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const opening = useOpenPdf(target);
  const pdf = opening.state === "ready" ? opening.pdf : undefined;
  const content = useFound(pdf);
  const inWhole = useMemo<ReadonlyMap<number, readonly DetectedObject[]>>(
    () => byPage(content?.objects ?? NONE, ({ page }) => page),
    [content],
  );
  const reader = useRef<HTMLElement>(null);
  const contents = useContents(reader);
  const { items, error: listError, reload, where } = useAnnotations(target, pdf?.byteHash);
  const title = useShortName(target, { title: pdf?.title, name: pdf?.name });

  const [page, setPage] = useState(1);
  const objects = useEquations(pdf?.doc, page, inWhole);
  // As in every reader of PDF, a drag selects words until the person takes another tool (ADR-0109).
  const [taken, setTool] = useState<Tool>("select");
  const [color, setColor] = useHighlightColour();
  const [card, setCard] = useState<Card>();
  /** The note marked as open in the list; a note with no place on this file has no card. */
  const [openId, setOpenId] = useState<string>();
  const [selected, setSelected] = useState<Pending>();
  /** The figure, the table, the equation or the box that is chosen, and whether the keyboard goes on in its bar. */
  const [chosen, setChosen] = useState<Pending & { readonly focused?: boolean }>();
  /** The note whose passage the person is choosing again. */
  const [moving, setMoving] = useState<Annotation>();
  const [found, setFound] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [whole, setWhole] = useState(false);
  /** The passage a claim is being written from, and the note that marks it, if it has one. */
  const [claiming, setClaiming] = useState<{ readonly words: string; note(): Promise<string> }>();
  /** The claim shown in the Details tab. */
  const [claim, setClaim] = useState<string>();
  /** The table or the equation that is being read. */
  const [extracting, setExtracting] = useState<{
    readonly as: "table" | "equation";
    readonly made: Pending;
  }>();
  const [menu, setMenu] = useState<{ label: string; rows: MenuRows; at: MenuPlace }>();
  const suggestions = useTagSuggestions();
  const colourNames = useColourNames();
  const figureName = useFigureName();
  const nameOn = (page: number, rects: Pending["rects"] | Annotation["anchor"]["rects"]) =>
    figureName(rects[0], objects.get(page) ?? NONE);
  /** What a note without words is on; in another file of this source, nobody has looked for it. */
  const placeName = usePlaceName((item) =>
    isRegion(item)
      ? item.current
        ? nameOn(item.anchor.page, item.anchor.rects)
        : t`Marked area`
      : undefined,
  );
  const picture = (page: number, rects: Pending["rects"]) =>
    pdf !== undefined && rects[0] !== undefined ? (
      <FigurePicture doc={pdf.doc} page={page} rect={rects[0]} name={nameOn(page, rects)} />
    ) : null;
  const pictureOf = (item: Annotation) =>
    item.current && isRegion(item)
      ? picture(item.anchor.page, item.anchor.rects as unknown as Pending["rects"])
      : null;
  const gutter = useRef<HTMLDivElement>(null);
  const findButton = useRef<HTMLButtonElement>(null);

  // ---- the pages ----
  // The column lays every page out from the sizes that the pages report.
  const { sizeOf, onSize, forget } = usePageSizes();
  const doc = pdf?.doc;
  useEffect(() => {
    forget();
    if (doc === undefined) return;
    let live = true;
    void doc.getPage(1).then((first) => {
      const { width, height } = first.getViewport({ scale: 1 });
      if (live) onSize(1, { width, height });
    });
    return () => {
      live = false;
    };
  }, [doc, onSize, forget]);
  const lastPage = pdf?.pages ?? 1;
  const shown = Math.min(Math.max(1, page), lastPage);
  const { zoom, step: stepZoom, fit } = useZoom(gutter, () => sizeOf(shown), pdf !== undefined);
  useLookingIn(
    "ref" in target ? target.ref : target.path,
    pdf === undefined ? undefined : { page: shown },
  );
  // The page number follows the scroll; this is how a number, a row or a match moves it.
  const [jump, setJump] = useState<Jump>();
  const goTo = useCallback((to: number, y?: Jump["y"]) => {
    setPage(to);
    setJump((now) => ({ page: to, y, n: (now?.n ?? 0) + 1 }));
  }, []);
  const turnTo = (to: number) => goTo(Math.min(lastPage, Math.max(1, to)));

  const closeCard = useCallback(() => {
    setCard(undefined);
    setOpenId(undefined);
    setFailure(undefined);
  }, []);
  const key = JSON.stringify(target);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a different PDF starts at its first page, with nothing open.
  useEffect(() => {
    setPage(1);
    closeCard();
    setSelected(undefined);
    setChosen(undefined);
    setMoving(undefined);
    setFound(undefined);
    setClaim(undefined);
    setClaiming(undefined);
    setExtracting(undefined);
  }, [key]);
  // A link that names a page (`&page=N`) opens the PDF there once it is drawn, instead of at page 1.
  const openedAt = useRef<string>(undefined);
  const pagesOfPdf = pdf?.pages;
  useEffect(() => {
    if (pagesOfPdf !== undefined) onPages?.(pagesOfPdf);
  }, [pagesOfPdf, onPages]);
  useEffect(() => {
    if (asked.page === undefined || pagesOfPdf === undefined || openedAt.current === asked.hash)
      return;
    openedAt.current = asked.hash;
    goTo(Math.min(asked.page, pagesOfPdf), asked.quote === undefined ? undefined : "match");
  }, [asked, pagesOfPdf, goTo]);

  // ---- the text: find, the cited passage, and the notes of another file of this source ----
  const [reading, setReading] = useState(false);
  const blank = useBlankStart(doc);
  const scanText = useScan(pdf, blank);
  const { texts, scanned, withText } = usePageTexts(
    doc,
    // A long PDF has its text read only when something needs every page.
    pdf !== undefined &&
      (pdf.pages <= SCAN_ALL_UP_TO ||
        reading ||
        blank ||
        asked.quote !== undefined ||
        items.some((item) => !item.current && !isWhole(item))),
    scanText.turn,
  );
  const scan =
    pdf !== undefined &&
    scanned >= pdf.pages &&
    withText === 0 &&
    scanText.status?.read === undefined;
  // A scan has no words: there the page is moved.
  const tool = scan && taken === "select" ? "hand" : taken;
  const placements = usePlacements(items, pdf, texts, scanned);
  const find = useFind(texts, scanned, goTo);
  const finding = find.asked !== undefined;
  useEffect(() => {
    if (finding) setReading(true);
  }, [finding]);
  const openFind = () => {
    if (!scan) find.open();
  };
  const closeFind = () => {
    find.close();
    findButton.current?.focus();
  };
  const findStatus =
    find.query.trim() === ""
      ? ""
      : find.count > 0
        ? t`${find.index + 1} of ${find.count}`
        : scanned < lastPage
          ? t`Reading pages… ${scanned} of ${lastPage}`
          : t`No match`;
  // A cited passage (`&page=N&q=…`) is shown as a match on its page, once that page's text is read.
  // biome-ignore lint/correctness/useExhaustiveDependencies: recomputed as pages are read.
  const passage = useMemo(() => {
    const at = asked.page === undefined ? undefined : Math.min(asked.page, lastPage);
    const text = at === undefined ? undefined : texts.get(at);
    if (at === undefined || text === undefined || asked.quote === undefined) return undefined;
    const match = findPassage(text, asked.quote);
    return match === undefined ? undefined : { page: at, match };
  }, [asked.page, asked.quote, lastPage, texts, scanned]);
  // It goes by itself after a while, or when a find starts, the page text is pressed, or the address changes.
  const cited = usePassageHighlight(asked.hash, passage !== undefined);
  const dismissCited = cited.dismiss;
  useEffect(() => {
    if (finding) dismissCited();
  }, [finding, dismissCited]);
  const findMatchesOf = find.matchesOf;
  const citedMatch = useMemo(
    () => (passage === undefined ? NO_MATCHES : { matches: [passage.match], current: 0 }),
    [passage],
  );
  const matchesOf = useCallback(
    (number: number) => {
      if (finding || passage === undefined || !cited.shown) return findMatchesOf(number);
      return passage.page === number ? citedMatch : NO_MATCHES;
    },
    [finding, passage, citedMatch, cited.shown, findMatchesOf],
  );

  // ---- the notes ----
  const passages = useMemo(() => passagesOf(items, placements), [items, placements]);
  // One mark on one passage: what the agent noted there too is read in the same card.
  const marks = useMemo(
    () =>
      byPage(
        passages.map(({ item }) => item).filter(({ current }) => current),
        ({ anchor }) => anchor.page,
      ),
    [passages],
  );
  const openPassage =
    openId === undefined
      ? undefined
      : passages.find(({ item, also }) => [item.id, also?.id].includes(openId));
  const annotationsOf = useCallback((number: number) => marks.get(number) ?? NONE, [marks]);
  const objectsOf = useCallback((number: number) => objects.get(number) ?? NONE, [objects]);
  const notes = useRequest("notes.list", {});
  useEvent("annotations.changed", notes.reload);
  useEvent("project.changed", notes.reload);
  useEvent("ledger.changed", notes.reload);
  const known = useMemo(
    () => new Map(notes.data?.notes.map((note) => [note.path, note])),
    [notes.data],
  );
  const noteOf = (item: Annotation) => known.get(item.notePath);

  /** Runs one change, says why it could not be done, and reads the notes again. */
  const attempt = async (run: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setFailure(undefined);
    try {
      await run();
      await reload();
      return true;
    } catch (problem) {
      setFailure(messageOf(problem));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const anchorOf = (made: Pending) =>
    buildAnchor({
      asset: pdf?.byteHash ?? "",
      page: made.page,
      rects: made.rects,
      ...(made.quote === undefined ? {} : { quote: made.quote }),
    }) as never;
  const create = async (
    made: Pending,
    note: { text: string; color?: AnnotationColor; tags?: readonly string[]; title?: string },
  ) => {
    if (where === undefined) return undefined;
    const { annotation } = await bridge.request("references.create", {
      from: "pdf",
      ...where,
      // A form left without words is a highlight; a note on the whole source has nothing to highlight.
      kind: note.text.trim() === "" && made.rects.length > 0 ? "highlight" : "note",
      text: note.text,
      ...(note.title === undefined ? {} : { title: note.title }),
      ...(note.color === undefined ? {} : { color: note.color }),
      ...(note.tags === undefined || note.tags.length === 0 ? {} : { tags: [...note.tags] }),
      anchor: anchorOf(made),
    });
    return annotation?.id;
  };
  const unselect = () => {
    window.getSelection()?.removeAllRanges();
    setSelected(undefined);
    setChosen(undefined);
  };
  const highlight = async (made: Pending) => {
    unselect();
    closeCard();
    await attempt(() => create(made, { text: "", color }));
  };
  const noteOn = (made: Pending) => {
    unselect();
    closeCard();
    setCard({ kind: "new", made });
  };
  // Evidence is a passage of a reference: a PDF that no library has is no source yet.
  const notEvidence =
    target !== undefined && "ref" in target
      ? undefined
      : t`Add this PDF to a library first: evidence is a passage of a reference.`;
  /**
   * A passage becomes evidence through its highlight, so it is found again. It is marked when the evidence is added, and a
   * person who cancels leaves nothing behind; asked again after a refusal, it is already marked.
   */
  const marking = (made: Pending) => {
    let id: string | undefined;
    return async () => {
      id ??= await create(made, { text: "", color });
      await reload();
      return id ?? "";
    };
  };
  const makeEvidence = (made: Pending) => {
    unselect();
    closeCard();
    setCard({ kind: "passage", made, note: marking(made) });
  };
  /** The passage is marked, as evidence is, and the manuscript asks where it goes. */
  const intoManuscript = (made: Pending) => {
    unselect();
    closeCard();
    void attempt(() =>
      putInManuscript(
        bridge.request,
        async () => ({ kind: "passage", chosen: await marking(made)() }),
        goFile,
      ),
    );
  };
  const claimFrom = (made: Pending) => {
    unselect();
    closeCard();
    setClaiming({ words: made.words, note: marking(made) });
  };
  const showClaim = (id: string) => {
    inHand.set("claim", id);
    closeCard();
    setClaim(id);
    side.show("reference");
  };
  const save = async (fields: NoteFields) => {
    if (card === undefined || (card.kind !== "new" && card.kind !== "edit")) return;
    const chosen = fields.color ?? color;
    const tags = labelsOf(fields);
    if (card.kind === "new") {
      const { page, rects } = card.made;
      // A note with an equation and no words is called by what it is on.
      const wordless = fields.text.trim() !== "" && withoutEquations(fields.text) === "";
      const called = wordless ? { title: `${nameOn(page, rects)}, ${title}` } : {};
      if (
        await attempt(() =>
          create(card.made, { text: fields.text, color: chosen, tags, ...called }),
        )
      )
        closeCard();
      return;
    }
    const item = items.find(({ id }) => id === card.id);
    if (item === undefined) return;
    const saved = await attempt(() =>
      bridge.request("annotations.update", {
        id: item.id,
        text: fields.text,
        tags,
        ...(fields.color === undefined ? {} : { color: fields.color }),
        ...(fields.text.trim() !== "" && item.kind === "highlight" ? { kind: "note" } : {}),
      }),
    );
    if (saved) reopen(item);
  };
  /** Back to the card of a note after its form; one without a place on this file has none. */
  const reopen = (item: Annotation) =>
    setCard(hasPlace(item) ? { kind: "read", id: item.id } : undefined);
  const open = (item: Annotation) => {
    const placed = placements.get(item.id);
    setFailure(undefined);
    setOpenId(item.id);
    setCard(hasPlace(item) ? { kind: "read", id: item.id } : undefined);
    if (!isWhole(item) && placed?.state !== "unresolved")
      goTo(placed === undefined ? item.anchor.page : placed.page);
  };
  const edit = (item: Annotation) => {
    setFailure(undefined);
    setOpenId(item.id);
    if (hasPlace(item)) goTo(item.anchor.page);
    setCard({ kind: "edit", id: item.id });
  };

  const actions = useNoteActions(closeCard);
  const subjectOf = (item: Annotation): NoteSubject => {
    const note = noteOf(item);
    const words = withoutEquations(item.text) || quoteIn(item) || placeName(item);
    return {
      path: item.notePath,
      title: note?.title || excerpt(words, 60),
      uses: note?.uses ?? 0,
      map: note?.map,
      passage: notEvidence === undefined && !isWhole(item),
      onSource: item.ref !== undefined,
      insert: noteOf(item)?.insert,
      tag: ownTag(item.tags ?? [], suggestions),
      remove: async () => {
        await bridge.request("annotations.delete", { id: item.id });
        await reload();
      },
    };
  };
  const noteRows = (item: Annotation): readonly MenuRow[] => [
    { label: t`Edit…`, icon: "pencil", run: () => edit(item) },
    {
      label: t`Colour`,
      icon: "highlighter",
      sub: colourRows(
        colourNames,
        item.color ?? DEFAULT_ANNOTATION_COLOR,
        (next) =>
          void attempt(() => bridge.request("annotations.update", { id: item.id, color: next })),
      ),
    },
    ...actions.rows(subjectOf(item), { inReader: true }),
  ];

  // ---- the places of a file that was replaced ----
  const putAt = async (item: Annotation, at: number) => {
    const anchor = pdf === undefined ? undefined : await placeAgain(pdf, item, at);
    if (anchor === undefined) return false;
    await bridge.request("annotations.update", { id: item.id, anchor: anchor as never });
    return true;
  };
  const lookAgain = () =>
    attempt(async () => {
      let placed = 0;
      for (const item of items) {
        const place = placements.get(item.id);
        if (place?.state === "moved" && (await putAt(item, place.page))) placed += 1;
      }
      setFound(placed);
    });
  const keepHere = (item: Annotation, at: number) =>
    attempt(async () => {
      if (!(await putAt(item, at))) throw new Error(t`Choose the passage: it could not be placed.`);
    });
  const moveTo = async (item: Annotation, made: Pending) => {
    unselect();
    setMoving(undefined);
    setTool("select");
    if (
      await attempt(() =>
        bridge.request("annotations.update", { id: item.id, anchor: anchorOf(made) }),
      )
    )
      setOpenId(item.id);
  };

  // ---- the agent ----
  const named = "ref" in target ? `the reference ${target.ref}` : target.path;
  // What the agent is told is for it, not for the person: it is not translated.
  const onPage: AgentContext = {
    shown: t`${title} · p. ${shown}`,
    told: `About ${named}, "${title}", page ${shown} of its PDF:`,
  };
  const askAgent = (made?: Pending, text?: string) => {
    const aboutOf = (part: Pending): AgentContext => {
      const words = part.words.replace(/\s+/g, " ").trim();
      const rest = `of page ${part.page} of the PDF of ${named}, "${title}":`;
      if (part.quote !== undefined)
        return {
          icon: "quote",
          shown: excerpt(words, 160),
          told: `About this passage ${rest}\n\n> ${words}`,
        };
      const area = part.rects[0]?.map(Math.round).join(", ");
      return {
        icon: "image",
        shown: t`${nameOn(part.page, part.rects)} · p. ${part.page}`,
        told: `About the ${words === "" ? "" : "figure, table or equation in the "}area ${area} (points from the top left) ${rest}${words === "" ? "" : `\n\nIts caption: ${words}`}`,
      };
    };
    setSelected(undefined);
    setChosen(undefined);
    side.ask(made && aboutOf(made), text);
  };

  // ---- menus ----
  const copyRows = (made: Pending): readonly MenuRow[] => [
    { label: t`Copy`, icon: "copy", keys: "Ctrl+C", run: () => void copyText(made.words) },
    {
      label: t`Copy with citation`,
      icon: "quote",
      run: () => void copyText(`“${made.words}” (${title}, p. ${made.page})`),
    },
  ];
  const selectionMore = (made: Pending): readonly MenuRow[] => [
    ...copyRows(made),
    "-",
    {
      label: t`Explain this passage`,
      icon: "sparkle",
      agent: true,
      run: () =>
        askAgent(
          made,
          t`Explain this passage: what it claims, what it rests on, and anything in it that needs checking.`,
        ),
    },
    {
      label: t`New claim from this passage…`,
      icon: "target",
      ...(notEvidence === undefined ? { run: () => claimFrom(made) } : { reason: notEvidence }),
    },
    {
      label: t`Put in the manuscript…`,
      icon: "file-text",
      ...(notEvidence === undefined
        ? { run: () => intoManuscript(made) }
        : { reason: t`Add this PDF to a library first: a manuscript cites what a library has.` }),
    },
  ];
  const markRows = (made: Pending) => {
    const mark: MenuAction =
      made.quote === undefined
        ? { label: t`Mark`, icon: "image", run: () => void highlight(made) }
        : { label: t`Highlight`, icon: "highlighter", run: () => void highlight(made) };
    const note: MenuAction = {
      label: t`Note…`,
      icon: "sticky-note",
      run: () => noteOn(made),
    };
    return [
      // A figure is noted more often than it is only marked.
      ...(made.quote === undefined ? [note, mark] : [mark, note]),
      {
        label: t`Use as evidence…`,
        icon: "target",
        ...(notEvidence === undefined
          ? { run: () => makeEvidence(made) }
          : { reason: notEvidence }),
      },
      { label: t`Ask the agent`, icon: "sparkle", agent: true, run: () => askAgent(made) },
    ] satisfies MenuAction[] as readonly MenuAction[];
  };
  /** What a box is on: a table, an equation, a figure; nothing for an area where nothing was found. */
  const kindOn = (page: number, rect: Pending["rects"][number] | undefined) =>
    objectUnder(rect, objects.get(page) ?? NONE)?.kind;
  /** The box a table or an equation is read from. */
  const boxOn = (
    page: number,
    rect: Pending["rects"][number] | undefined,
  ): PrintedBox | undefined =>
    pdf === undefined || rect === undefined
      ? undefined
      : { doc: pdf.doc, handle: pdf.handle, page, rect };
  const equationOf = (page: number, rects: Pending["rects"]) => {
    const kind = kindOn(page, rects[0]);
    const box = boxOn(page, rects[0]);
    if (box === undefined || (kind !== undefined && kind !== "formula")) return undefined;
    return (text: string, change: (to: (text: string) => string) => void) => (
      <EquationOfNote box={box} known={kind === "formula"} text={text} onText={change} />
    );
  };
  /** Where what is taken out of a page is from, for the file that keeps it. */
  const sourceOf = (name: string, page: number, rect: Pending["rects"][number]) => ({
    name,
    work: title,
    page,
    box: rect,
    ...(pdf === undefined ? {} : { sha256: pdf.byteHash }),
    ...("ref" in target
      ? { ref: target.ref }
      : inboxIdOf(target) === undefined
        ? { path: target.path }
        : {}),
  });
  const extractPrinted = (made: Pending, as: "table" | "equation") => {
    setChosen(undefined);
    closeCard();
    setExtracting({ as, made });
  };
  /** The data behind a chart (ADR-0082): a file of the project, which opens in Files. */
  const extractData = async (made: Pending) => {
    const rect = made.rects[0];
    if (pdf === undefined || rect === undefined) return;
    setChosen(undefined);
    try {
      const name = nameOn(made.page, made.rects);
      const { chart, picture } = await chartOfFigure(
        pdf.doc,
        made.page,
        rect,
        sourceOf(name, made.page, rect),
        (number) => t`Series ${number}`,
      );
      const { path } = await bridge.request("charts.create", {
        name: `${title} ${name}`,
        chart,
        picture,
      });
      goFile(path);
    } catch (error) {
      setFailure(messageOf(error));
    }
  };
  const extractionOf = () => {
    if (extracting === undefined || pdf === undefined) return null;
    const { as, made } = extracting;
    const [rect] = made.rects;
    const box = boxOn(made.page, rect);
    if (rect === undefined || box === undefined) return null;
    const name = nameOn(made.page, made.rects);
    const pictureOf = (on: number, part: Pending["rects"][number]) => (
      <FigurePicture doc={pdf.doc} page={on} rect={part} name={name} drawnFor={EXTRACTED_FOR} />
    );
    const shared = {
      box,
      name,
      picture: pictureOf(made.page, rect),
      onClose: () => setExtracting(undefined),
    };
    return as === "equation" ? (
      <EquationDialog {...shared} />
    ) : (
      <TableDialog
        {...shared}
        work={title}
        source={sourceOf(name, made.page, rect)}
        nextOf={(on) =>
          goesOn(
            content?.objects ?? NONE,
            on,
            name,
            on === made.page ? rect[1] + rect[3] : undefined,
          )
        }
        pictureOf={pictureOf}
      />
    );
  };
  /** What a box can be read as: what was found there says it, and for an area of the page the person does. */
  const extractRows = (made: Pending): readonly MenuAction[] => {
    const kind = kindOn(made.page, made.rects[0]);
    const rows = {
      chart: {
        label: t`Extract data from the chart…`,
        icon: "table",
        run: () => void extractData(made),
      },
      table: {
        label: t`Extract table…`,
        icon: "table",
        run: () => extractPrinted(made, "table"),
      },
      equation: {
        label: t`Extract equation…`,
        icon: "table",
        run: () => extractPrinted(made, "equation"),
      },
    } satisfies Record<string, MenuAction>;
    if (kind === "table") return [rows.table];
    if (kind === "formula") return [rows.equation];
    return kind === undefined ? [rows.chart, rows.table, rows.equation] : [rows.chart];
  };
  /** What was asked for by its name before the figure was chosen. */
  const [wanted, setWanted] = useState(false);
  if (wanted && chosen !== undefined) setWanted(false);
  useMenuCommands(t`Reader`, () =>
    chosen === undefined
      ? [t`Extract data from the chart…`, t`Extract table…`, t`Extract equation…`].map((label) => ({
          label,
          run: () => {
            setWanted(true);
            setTool("figure");
          },
        }))
      : extractRows(chosen),
  );
  /** What a figure has besides its bar. */
  const figureRows = (made: Pending): readonly MenuRow[] => [
    {
      label: t`Copy the picture`,
      icon: "copy",
      run: () => {
        const rect = made.rects[0];
        if (pdf === undefined || rect === undefined) return;
        drawFigure(pdf.doc, made.page, rect, {
          scale: COPIED_AT,
          colours: undefined,
          urgency: URGENCY.inView,
        })
          .then((canvas) => copyCanvas(canvas, bridge as unknown as ImageClipboard))
          .catch(() => false)
          .then((copied) => copied || setFailure(t`The picture could not be copied.`));
      },
    },
    {
      label: t`Copy with citation`,
      icon: "quote",
      run: () =>
        void copyText(
          `${made.words.trim() || nameOn(made.page, made.rects)} (${title}, p. ${made.page})`,
        ),
    },
  ];
  const pageRows = (): readonly MenuRow[] => [
    {
      label: t`Previous page`,
      icon: "chevron-left",
      keys: t`PgUp`,
      run: () => turnTo(shown - 1),
    },
    { label: t`Next page`, icon: "chevron-right", keys: t`PgDn`, run: () => turnTo(shown + 1) },
    "-",
    { label: t`Mark an area`, icon: "square-dashed", run: () => setTool("figure") },
    {
      label: findEvidence().label,
      icon: "sparkle",
      agent: true,
      run: () => askAgent(undefined, findEvidence().text),
    },
    "-",
    {
      label: t`Show the document’s own colours`,
      checked: getAppearance().pdfPages === "original",
      stays: true,
      run: togglePages,
    },
  ];
  const zoomRows = (): readonly MenuRow[] => [
    { label: t`Zoom in`, icon: "zoom-in", keys: "Ctrl +", run: () => stepZoom(1) },
    { label: t`Zoom out`, icon: "zoom-out", keys: "Ctrl −", run: () => stepZoom(-1) },
    "-",
    { label: t`Fit width`, icon: "maximize", run: () => fit("width") },
    { label: t`Fit page`, icon: "file", keys: "Ctrl 0", run: () => fit("page") },
  ];

  const pageActions: PageActions = {
    onPending(made) {
      if (moving !== undefined) return void moveTo(moving, made);
      if (tool === "highlight") void highlight(made);
      else noteOn(made);
    },
    onSelected(made) {
      if (made !== undefined && moving !== undefined) return void moveTo(moving, made);
      if (made !== undefined) {
        closeCard();
        setChosen(undefined);
      }
      setSelected(made);
    },
    onFigure(made) {
      if (moving !== undefined) return made && void moveTo(moving, made);
      closeCard();
      setChosen(made);
    },
    onMenu({ x, y, made, annotation, object }) {
      const passage = made ?? selected;
      const rows =
        passage !== undefined
          ? [...markRows(passage), "-" as const, ...copyRows(passage)]
          : annotation !== undefined
            ? noteRows(annotation)
            : object !== undefined
              ? [
                  ...extractRows(object),
                  "-" as const,
                  ...markRows(object),
                  "-" as const,
                  ...figureRows(object),
                ]
              : pageRows;
      setMenu({ label: t`Page`, at: { x, y }, rows });
    },
    onOpenAnnotation(id) {
      const item = items.find((entry) => entry.id === id);
      if (item !== undefined) open(item);
    },
  };

  // The pages are drawn again when what is on them changes, not each time the reader is.
  const doing = useRef(pageActions);
  doing.current = pageActions;
  const steadyActions = useMemo<PageActions>(
    () => ({
      onPending: (made) => doing.current.onPending(made),
      onSelected: (made) => doing.current.onSelected(made),
      onFigure: (made) => doing.current.onFigure(made),
      onMenu: (spot) => doing.current.onMenu(spot),
      onOpenAnnotation: (id) => doing.current.onOpenAnnotation(id),
    }),
    [],
  );

  // ---- the keyboard ----
  const onKey = (event: KeyboardEvent) => {
    if (!isCurrent()) return;
    if (event.defaultPrevented || document.querySelector('[aria-modal="true"]') !== null) return;
    const on = event.target instanceof HTMLElement ? event.target : undefined;
    const typing = on !== undefined && /^(INPUT|TEXTAREA|SELECT)$/.test(on.tagName);
    const command = (event.ctrlKey || event.metaKey) && !event.altKey;
    if (command) {
      const pressed = event.key.toLowerCase();
      if (pressed !== "f") return;
      openFind();
      return event.preventDefault();
    }
    if (event.key === "Escape") {
      if (card !== undefined) {
        const back = openPassage?.item.id;
        closeCard();
        if (back !== undefined)
          gutter.current
            ?.querySelector<HTMLElement>(`mark[data-note="${back}"][tabindex]`)
            ?.focus();
      } else if (selected !== undefined || chosen !== undefined) unselect();
      else if (finding) closeFind();
      else if (contents.over) contents.leave();
      else {
        setMoving(undefined);
        setTool("select");
      }
      return;
    }
    if (typing || event.altKey) return;
    if (event.key === "PageDown" || event.key === "PageUp") {
      event.preventDefault();
      turnTo(shown + (event.key === "PageDown" ? 1 : -1));
    } else if (event.key.toLowerCase() === "h") setTool("hand");
  };
  /** Beside a PDF, Ctrl + − 0 are the zoom of its pages; everywhere else they are the size of the interface. */
  const onZoomKey = (event: KeyboardEvent) => {
    if (!isCurrent() || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    if (event.key === "+" || event.key === "=") stepZoom(1);
    else if (event.key === "-" || event.key === "_") stepZoom(-1);
    else if (event.key === "0") fit("page");
    else return;
    event.preventDefault();
  };
  const keys = useRef({ onKey, onZoomKey });
  keys.current = { onKey, onZoomKey };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => keys.current.onKey(event);
    const first = (event: KeyboardEvent) => keys.current.onZoomKey(event);
    window.addEventListener("keydown", listen);
    // Before the interface takes them.
    window.addEventListener("keydown", first, true);
    return () => {
      window.removeEventListener("keydown", listen);
      window.removeEventListener("keydown", first, true);
    };
  }, []);

  // ---- what stands beside a passage ----
  const cardItem =
    card === undefined || "made" in card ? undefined : items.find((item) => item.id === card.id);
  const cardPage =
    card === undefined
      ? undefined
      : "made" in card
        ? card.made.page
        : cardItem !== undefined && hasPlace(cardItem)
          ? cardItem.anchor.page
          : shown;
  const underOf = (number: number, rects: Pending["rects"]): Under => {
    const [x, y, , height] = rects.at(-1) ?? TOP_OF_PAGE[0] ?? [0, 0, 0, 0];
    return {
      left: x * zoom,
      bottom: (y + height) * zoom,
      width: sizeOf(number).width * zoom,
    };
  };
  const placeOfMade = (made: Pending) =>
    made.quote === undefined && made.rects.length > 0
      ? t`${nameOn(made.page, made.rects)} · p. ${made.page}`
      : t`p. ${made.page}`;
  const overlay = (number: number) => {
    if (card !== undefined && number === cardPage) {
      if (card.kind === "new")
        return (
          <NoteEditor
            key="new"
            isNew
            initial={{ title: "", text: "", tags: [], color }}
            under={underOf(number, card.made.rects)}
            place={placeOfMade(card.made)}
            picture={card.made.quote === undefined ? picture(number, card.made.rects) : null}
            equation={
              card.made.quote === undefined ? equationOf(number, card.made.rects) : undefined
            }
            suggestions={suggestions}
            busy={busy}
            error={failure}
            onSave={(fields) => void save(fields)}
            onClose={closeCard}
          />
        );
      if (card.kind === "passage") {
        const { made, note } = card;
        return (
          <EvidenceCard
            key="evidence"
            note={note}
            quote={made.quote === undefined ? undefined : made.words}
            picture={made.quote === undefined ? picture(number, made.rects) : null}
            under={underOf(number, made.rects)}
            place={placeOfMade(made)}
            onAdded={showClaim}
            onNew={() => claimFrom(made)}
            onClose={closeCard}
          />
        );
      }
      if (cardItem === undefined) return null;
      const rects = hasPlace(cardItem)
        ? (cardItem.anchor.rects as unknown as Pending["rects"])
        : TOP_OF_PAGE;
      const shared = {
        under: underOf(number, rects),
        place: placeName(cardItem),
        picture: pictureOf(cardItem),
        suggestions,
      };
      if (card.kind === "evidence") {
        const quote = quoteIn(cardItem);
        return (
          <EvidenceCard
            key={`evidence ${cardItem.id}`}
            note={async () => cardItem.id}
            quote={quote}
            picture={shared.picture}
            under={shared.under}
            place={shared.place}
            onAdded={showClaim}
            onNew={() => {
              closeCard();
              setClaiming({ words: quote ?? "", note: async () => cardItem.id });
            }}
            onClose={closeCard}
          />
        );
      }
      return card.kind === "read" ? (
        <NoteCard
          key={`read ${cardItem.id}`}
          {...shared}
          item={cardItem}
          also={cardItem.id === openPassage?.item.id ? openPassage.also : undefined}
          uses={noteOf(cardItem)?.uses ?? 0}
          error={failure}
          rows={() => noteRows(cardItem).slice(1)}
          onEdit={() => edit(cardItem)}
          onEvidence={() => setCard({ kind: "evidence", id: cardItem.id })}
          notEvidence={notEvidence}
          onClose={closeCard}
        />
      ) : (
        <NoteEditor
          key={`edit ${cardItem.id}`}
          {...shared}
          isNew={cardItem.text.trim() === ""}
          equation={
            isRegion(cardItem) && cardItem.current
              ? equationOf(number, cardItem.anchor.rects as unknown as Pending["rects"])
              : undefined
          }
          initial={{
            title: "",
            text: cardItem.text,
            tags: tagsOf(cardItem.tags ?? [], suggestions),
            ...(isWhole(cardItem) ? {} : { color: cardItem.color ?? DEFAULT_ANNOTATION_COLOR }),
          }}
          busy={busy}
          error={failure}
          onSave={(fields) => void save(fields)}
          onClose={() => {
            setFailure(undefined);
            reopen(cardItem);
          }}
        />
      );
    }
    if (card === undefined && selected?.page === number)
      return (
        <SelectionBar
          under={underOf(number, selected.rects)}
          rows={() => selectionMore(selected)}
          onHighlight={() => void highlight(selected)}
          onNote={() => noteOn(selected)}
          onEvidence={() => makeEvidence(selected)}
          notEvidence={notEvidence}
          onAsk={() => askAgent(selected)}
        />
      );
    if (card === undefined && chosen?.page === number)
      return (
        <FigureBar
          key={String(chosen.rects[0])}
          name={nameOn(number, chosen.rects)}
          under={underOf(number, chosen.rects)}
          focused={chosen.focused === true}
          extract={extractRows(chosen)}
          rows={() => figureRows(chosen)}
          onNote={() => noteOn(chosen)}
          onMark={() => void highlight(chosen)}
          onEvidence={() => makeEvidence(chosen)}
          notEvidence={notEvidence}
          onAsk={() => askAgent(chosen)}
        />
      );
    return null;
  };

  const subject = moving && subjectOf(moving).title;
  const body = (
    <>
      <ReaderToolbar
        page={shown}
        pages={lastPage}
        zoom={zoom}
        tool={tool}
        color={color}
        scan={scan}
        contentsOpen={contents.open}
        findOpen={finding}
        findButton={findButton}
        zoomRows={zoomRows}
        moreRows={pageRows}
        onContents={contents.turn}
        onPage={(to) => goTo(to)}
        onTool={(next) => {
          setSelected(undefined);
          setChosen(undefined);
          setTool(next);
        }}
        onColor={setColor}
        onFind={() => (finding ? closeFind() : openFind())}
      />
      {find.asked !== undefined && (
        <FindBar
          query={find.query}
          status={findStatus}
          asked={find.asked}
          onQuery={find.setQuery}
          onStep={find.step}
          onClose={closeFind}
        />
      )}
      <div id="rd-notice">
        {wanted && chosen === undefined && tool === "figure" && (
          <ReaderNotice
            actions={[
              {
                label: t`Cancel`,
                act: () => {
                  setWanted(false);
                  setTool("select");
                },
              },
            ]}
          >
            {t`Click it on the page, or draw a box around it.`}
          </ReaderNotice>
        )}
        <RetractedNotice
          qualifiedRef={target !== undefined && "ref" in target ? target.ref : undefined}
          onWhy={() => {
            setClaim(undefined);
            side.show("reference");
          }}
        />
        {moving !== undefined ? (
          <ReaderNotice
            actions={[
              {
                label: t`Cancel`,
                act: () => {
                  setMoving(undefined);
                  setTool("select");
                },
              },
            ]}
          >
            {t`Select the new passage for “${subject}”.`}
          </ReaderNotice>
        ) : scan || scanText.status?.read !== undefined ? (
          <ScanNotice key={doc?.fingerprints[0]} scan={scanText} onMark={() => setTool("figure")} />
        ) : (
          <ReplacedNotice
            placements={placements}
            found={found}
            busy={busy}
            onLook={() => void lookAgain()}
            onDone={() => setFound(undefined)}
          />
        )}
        {/* What went wrong is said in the card when one is open. */}
        {card === undefined && (failure ?? listError) !== undefined && (
          <Failure>{failure ?? listError}</Failure>
        )}
      </div>
      <div className="rd-body">
        {contents.open && (
          <ReaderContents
            pdf={pdf}
            label={title}
            page={shown}
            found={content}
            onGo={(to, y) => {
              contents.leave();
              goTo(to, y);
            }}
            onFigure={(item) => {
              contents.leave();
              closeCard();
              unselect();
              goTo(item.page, item.y);
              setChosen({ ...regionOf(item), focused: true });
            }}
          />
        )}
        {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region */}
        <div
          className="pdf-gutter"
          id="rd-gutter"
          ref={gutter}
          role="region"
          aria-label={t`Pages`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
          tabIndex={0}
          onPointerDown={(event) => {
            const on = event.target as Element;
            if (on.closest(".rd-slot") !== null) dismissCited();
            // A press on the pages closes the card; a mark that is pressed opens its own. The menu and the dialogs of the
            // card are drawn elsewhere in the window, and their presses arrive here too.
            if (
              card?.kind === "read" &&
              event.currentTarget.contains(on) &&
              on.closest(".rd-pop, .rd-marks") === null
            )
              closeCard();
          }}
        >
          {opening.state === "loading" ? (
            <p className="empty" role="status">
              {t`Opening the PDF…`}
            </p>
          ) : opening.state === "failed" ? (
            <p className="notice is-error" role="alert">
              {opening.message}
            </p>
          ) : (
            <ReaderPages
              doc={opening.pdf.doc}
              place={key}
              pages={opening.pdf.pages}
              name={title}
              zoom={zoom}
              tool={tool}
              scroller={gutter}
              sizeOf={sizeOf}
              jump={jump}
              annotationsOf={annotationsOf}
              objectsOf={objectsOf}
              matchesOf={matchesOf}
              activeId={openPassage?.item.id}
              pending={card !== undefined && "made" in card ? card.made : undefined}
              chosen={
                // While its form is open, the figure stays framed.
                card === undefined
                  ? chosen
                  : "made" in card && card.made.quote === undefined
                    ? card.made
                    : undefined
              }
              actions={steadyActions}
              withText={withText > 0 || (opening.pdf.pages > SCAN_ALL_UP_TO && !blank)}
              textTurn={scanText.turn}
              onPage={setPage}
              onSize={onSize}
              overlay={overlay}
            />
          )}
        </div>
      </div>
    </>
  );
  const details = (
    <ReaderReference
      target={target}
      pdf={pdf}
      name={title}
      ask={() => askAgent()}
      claim={claim}
      setClaim={setClaim}
    />
  );
  const notesOfSource = (
    <ReaderNotes
      placeName={placeName}
      pictureOf={pictureOf}
      passages={passages}
      placements={placements}
      openId={openId}
      onOpen={open}
      onMenu={(item, at) =>
        setMenu({
          label: t`Note`,
          rows: noteRows(item),
          at,
        })
      }
      onDelete={(item) => actions.remove(subjectOf(item))}
      onChoose={(item) => {
        closeCard();
        setMoving(item);
        setTool(scan || isRegion(item) ? "figure" : "select");
      }}
      onKeep={(item, at) => void keepHere(item, at)}
      onNew={() => setWhole(true)}
      shared={
        target !== undefined && "ref" in target ? <SharedNotes qualifiedRef={target.ref} /> : null
      }
    />
  );
  return (
    <>
      {children({ title, body, frame: reader, details, notes: notesOfSource, onPage })}
      {whole && (
        <MakeNoteDialog
          heading={t`Note on ${title}`}
          save={async ({ text }, tags) => {
            await create({ page: 1, rects: [], words: "" }, { text, tags });
            await reload();
          }}
          onClose={() => setWhole(false)}
        />
      )}
      {extractionOf()}
      {claiming !== undefined && (
        <ClaimFromDialog
          title={t`New claim from this passage`}
          quote={claiming.words === "" ? undefined : claiming.words}
          note={t`It starts as a draft with this passage as its first evidence.`}
          evidence={claiming.note}
          onMade={showClaim}
          onClose={() => setClaiming(undefined)}
        />
      )}
      {actions.dialog}
      {menu !== undefined && (
        <Menu
          label={menu.label}
          rows={menu.rows}
          at={menu.at}
          onClose={(refocus) => {
            setMenu(undefined);
            if (refocus && "opener" in menu.at) menu.at.opener.focus();
          }}
        />
      )}
    </>
  );
}

/** The note is on a passage of the file that is open: it has a mark, and its card stands under it. */
const hasPlace = (item: Annotation) => item.current && item.anchor.rects.length > 0;
