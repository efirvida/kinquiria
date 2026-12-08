import {
  type AnnotationColor,
  buildAnchor,
  DEFAULT_ANNOTATION_COLOR,
  isAnnotationColor,
  quoteOf,
} from "@kinquiria/library/annotations";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { togglePanel } from "../../ui/panels";
import { usePublishStatus } from "../../ui/viewStatus";
import "../../../../../../docs/design/mockups/reader.css";
import "./chrome.css";
import { ContextMenu, type MenuItem } from "../../ui/ContextMenu";
import { NO_SUGGESTIONS, type TagSuggestions } from "../notes/note-tags";
import { excerpt, findMatches, findPassage, locatorText, type Match, shortName } from "./anchor";
import { NoteCard } from "./NoteCard";
import { usePassageHighlight } from "./passage-highlight";
import { ReaderAnnotations } from "./ReaderAnnotations";
import { type DockTab, ReaderDock } from "./ReaderDock";
import { FALLBACK_SIZE, ReaderPages, type Size } from "./ReaderPages";
import { ReaderReference } from "./ReaderReference";
import { ReaderToolbar, ZOOMS } from "./ReaderToolbar";
import { SelectionPopover } from "./SelectionPopover";
import { useReaderPage, useReaderTarget } from "./target";
import type { Annotation, DetectedObject, Pending, Tool } from "./types";
import {
  SCAN_ALL_UP_TO,
  useAnnotations,
  useOpenPdf,
  usePageTexts,
  usePlacements,
} from "./useReader";

const POPOVER_WIDTH = 340;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

interface Editing {
  readonly id: string;
}

type MenuState =
  | { readonly x: number; readonly y: number; readonly of: "selection"; readonly made?: Pending }
  | {
      readonly x: number;
      readonly y: number;
      readonly of: "note";
      readonly annotation: Annotation;
    };

/**
 * The reader (reader.html): a tab of the Library. The Library shell draws its side panel and hands this the
 * views strip (with this PDF's tab selected); this draws the PDF with its tools, and the dock.
 */
export default function ReaderShell({ views }: { views: ReactNode }) {
  const target = useReaderTarget();
  const bridge = useBridge();
  const opening = useOpenPdf(target);
  const pdf = opening.state === "ready" ? opening.pdf : undefined;
  // The figures, tables and formulas the reader found in this PDF; Highlight and Note select one with a click.
  const [objects, setObjects] = useState<ReadonlyMap<number, readonly DetectedObject[]>>(new Map());
  const handle = pdf?.handle;
  useEffect(() => {
    setObjects(new Map());
    if (handle === undefined) return;
    let live = true;
    bridge.request("reader.objects", { handle }).then(
      (found) => {
        if (!live) return;
        const byPage = new Map<number, DetectedObject[]>();
        for (const item of found.objects)
          byPage.set(item.page, [...(byPage.get(item.page) ?? []), item]);
        setObjects(byPage);
      },
      () => undefined, // No boxes is a reader without the shortcut: the text and the Area tool still work.
    );
    return () => {
      live = false;
    };
  }, [bridge, handle]);
  const objectsOf = useCallback((number: number) => objects.get(number) ?? [], [objects]);
  const { items, error: listError, reload, where } = useAnnotations(target, pdf?.byteHash);
  const [findOpen, setFindOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [currentHit, setCurrentHit] = useState(0);
  // A long PDF has its text read only when a search or a note from another revision needs every page.
  const asked = useReaderPage();
  const scanning =
    pdf !== undefined &&
    (pdf.pages <= SCAN_ALL_UP_TO ||
      findOpen ||
      asked.quote !== undefined ||
      items.some((item) => !item.current));
  const { texts, scanned, withText } = usePageTexts(pdf?.doc, scanning);
  const placements = usePlacements(items, pdf, texts, scanned);
  const source = useRequest(
    "library.source",
    target !== undefined && "ref" in target ? { qualifiedRef: target.ref } : null,
  );

  const [page, setPage] = useState(1);
  const pageNow = useRef(1);
  pageNow.current = page;
  const [zoom, setZoom] = useState(1.1);
  // Hand, the reading cursor, is the tool until the person turns Highlight or Note on (ADR-0056 decision 13).
  const [tool, setTool] = useState<Tool>("hand");
  // The colour new highlights get: yellow until the person picks another, and remembered for the session.
  const [color, setColorNow] = useState<AnnotationColor>(() => {
    try {
      const kept = window.sessionStorage.getItem("kinquiria.highlightColour");
      if (isAnnotationColor(kept)) return kept;
    } catch {
      // Storage may be unavailable; the colour then lasts until the reload.
    }
    return DEFAULT_ANNOTATION_COLOR;
  });
  const setColor = useCallback((next: AnnotationColor) => {
    setColorNow(next);
    try {
      window.sessionStorage.setItem("kinquiria.highlightColour", next);
    } catch {
      // See above.
    }
  }, []);
  const [pending, setPending] = useState<Pending>();
  const [editing, setEditing] = useState<Editing>();
  // The note whose read-only card is open; Edit turns it into `editing`, and Cancel or Save turns it back.
  const [viewing, setViewing] = useState<Editing>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [menu, setMenu] = useState<MenuState>();
  const [dockTab, setDockTab] = useState<DockTab>("reference");
  /** The agent session started from this PDF (Ask the agent, Explain). */
  const [agentSession, setAgentSession] = useState<string>();
  const agentStatus = useRequest("agent.status", {});
  // The tags already used on notes, and the project's keywords and themes, which the tags field suggests (ADR-0030).
  const tagSuggestions = useRequest("notes.tagSuggestions", {});
  const suggestions = useMemo<TagSuggestions>(
    () =>
      tagSuggestions.data === undefined
        ? NO_SUGGESTIONS
        : {
            used: tagSuggestions.data.used,
            keywords: tagSuggestions.data.keywords,
            themes: tagSuggestions.data.themes.map((theme) => ({ label: theme.label })),
          },
    [tagSuggestions.data],
  );
  const gutter = useRef<HTMLDivElement>(null);
  // The size of each page at scale 1, as the pages report it; the column lays every page out from these.
  const [sizes, setSizes] = useState<ReadonlyMap<number, Size>>(new Map());
  const onSize = useCallback((number: number, size: Size) => {
    setSizes((known) => {
      const had = known.get(number);
      if (
        had !== undefined &&
        Math.abs(had.width - size.width) < 0.5 &&
        Math.abs(had.height - size.height) < 0.5
      )
        return known;
      return new Map(known).set(number, size);
    });
  }, []);
  const firstSize = sizes.get(1) ?? FALLBACK_SIZE;
  const sizeOf = useCallback(
    (number: number): Size => sizes.get(number) ?? firstSize,
    [sizes, firstSize],
  );
  const doc = pdf?.doc;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a different PDF has its own page sizes.
  useEffect(() => {
    setSizes(new Map());
    if (doc === undefined) return;
    let live = true;
    void doc.getPage(1).then((first) => {
      const native = first.getViewport({ scale: 1 });
      if (live) onSize(1, { width: native.width, height: native.height });
    });
    return () => {
      live = false;
    };
  }, [doc]);
  // A request to scroll the column to a page. The page number follows the scroll; this is how a number, a row or a hit moves it.
  const [jump, setJump] = useState<{ page: number; n: number }>();
  const goTo = useCallback((to: number) => {
    setPage(to);
    setJump((now) => ({ page: to, n: (now?.n ?? 0) + 1 }));
  }, []);
  const key = JSON.stringify(target);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a different PDF starts at its first page.
  useEffect(() => {
    setPage(1);
    setPending(undefined);
    setEditing(undefined);
    setViewing(undefined);
  }, [key]);

  // A link that names a page (`&page=N`) opens the PDF there once it is drawn, instead of at page 1.
  const openedAt = useRef<string>(undefined);
  const pagesOfPdf = pdf?.pages;
  useEffect(() => {
    if (asked.page === undefined || pagesOfPdf === undefined || openedAt.current === asked.hash)
      return;
    openedAt.current = asked.hash;
    goTo(Math.min(asked.page, pagesOfPdf));
  }, [asked, pagesOfPdf, goTo]);

  // ---- find in document ----
  // biome-ignore lint/correctness/useExhaustiveDependencies: recomputed as pages are read.
  const hits = useMemo(() => {
    const found: { page: number; match: Match }[] = [];
    if (!findOpen || query.trim() === "") return found;
    for (const [number, text] of texts)
      for (const match of findMatches(text.text, query)) found.push({ page: number, match });
    return found.sort((a, b) => a.page - b.page || a.match.start - b.match.start);
    // `scanned` stands for the growing text map.
  }, [findOpen, query, texts, scanned]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new query starts at its first hit.
  useEffect(() => setCurrentHit(0), [query]);
  const hit = hits[Math.min(currentHit, Math.max(0, hits.length - 1))];
  const lastFollowed = useRef("");
  useEffect(() => {
    // The page follows the current hit when the person moves between hits or types a new query.
    const signature = `${query}|${currentHit}|${hit?.page}`;
    if (hit !== undefined && signature !== lastFollowed.current) {
      lastFollowed.current = signature;
      goTo(hit.page);
    }
  }, [hit, query, currentHit, goTo]);
  // A cited passage (`&page=N&q=…`) is shown with the find-hit highlight on its page, once that page's text is read.
  // biome-ignore lint/correctness/useExhaustiveDependencies: recomputed as pages are read.
  const passage = useMemo(() => {
    const at =
      asked.page === undefined ? undefined : Math.min(asked.page, pdf?.pages ?? asked.page);
    const text = at === undefined ? undefined : texts.get(at);
    if (at === undefined || text === undefined || asked.quote === undefined) return undefined;
    const match = findPassage(text.text, asked.quote);
    return match === undefined ? undefined : { page: at, match };
  }, [asked.page, asked.quote, pdf?.pages, texts, scanned]);
  // The cited passage is temporary: 8 seconds, or until a find starts, a click in the page text, or the address changes.
  const cited = usePassageHighlight(asked.hash, passage !== undefined);
  const dismissCited = cited.dismiss;
  useEffect(() => {
    if (findOpen) dismissCited();
  }, [findOpen, dismissCited]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the listener re-binds when another PDF mounts the gutter.
  useEffect(() => {
    const box = gutter.current;
    if (box === null) return;
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".rd-slot") !== null)
        dismissCited();
    };
    box.addEventListener("pointerdown", onDown);
    return () => box.removeEventListener("pointerdown", onDown);
  }, [dismissCited, opening.state]);
  const matchesOf = useCallback(
    (number: number) => {
      if (!findOpen && passage !== undefined && cited.shown)
        return passage.page === number
          ? { matches: [passage.match], current: 0 }
          : { matches: [], current: undefined };
      const matches = hits.filter((item) => item.page === number).map((item) => item.match);
      const current =
        hit !== undefined && hit.page === number
          ? matches.findIndex((m) => m.start === hit.match.start)
          : undefined;
      return { matches, current };
    },
    [hits, hit, findOpen, passage, cited.shown],
  );
  const findStatus =
    query.trim() === ""
      ? ""
      : hits.length > 0
        ? `${Math.min(currentHit, hits.length - 1) + 1} of ${hits.length}`
        : pdf !== undefined && scanned < pdf.pages
          ? `Reading pages… ${scanned} of ${pdf.pages}`
          : "No matches";

  // ---- annotations ----
  const byPage = useMemo(() => {
    const map = new Map<number, Annotation[]>();
    for (const item of items)
      if (item.current) map.set(item.anchor.page, [...(map.get(item.anchor.page) ?? []), item]);
    return map;
  }, [items]);
  const annotationsOf = useCallback((number: number) => byPage.get(number) ?? [], [byPage]);
  const onThisPage = useMemo(() => byPage.get(page) ?? [], [byPage, page]);
  const closePopover = useCallback(() => {
    setPending(undefined);
    setEditing(undefined);
    setViewing(undefined);
    setFailure(undefined);
  }, []);

  const create = useCallback(
    async (
      made: Pending,
      kind: "highlight" | "note",
      text: string,
      chosen: AnnotationColor = color,
      tags: readonly string[] = [],
    ) => {
      if (pdf === undefined || where === undefined) return;
      setBusy(true);
      try {
        await bridge.request("references.create", {
          from: "pdf",
          ...where,
          kind,
          text,
          color: chosen,
          ...(tags.length === 0 ? {} : { tags: [...tags] }),
          anchor: buildAnchor({
            asset: pdf.byteHash,
            page: made.page,
            rects: made.rects,
            ...(made.quote === undefined ? {} : { quote: made.quote }),
          }) as never,
        });
        closePopover();
        await reload();
        tagSuggestions.reload();
      } catch (problem) {
        setFailure(messageOf(problem));
      } finally {
        setBusy(false);
      }
    },
    [bridge, pdf, where, reload, closePopover, color, tagSuggestions],
  );

  const onPending = useCallback(
    (made: Pending) => {
      setEditing(undefined);
      setFailure(undefined);
      window.getSelection()?.removeAllRanges();
      if (tool === "highlight") void create(made, "highlight", "");
      else setPending(made);
    },
    [tool, create],
  );

  const save = async (text: string, chosen: AnnotationColor, tags: readonly string[]) => {
    setBusy(true);
    setFailure(undefined);
    try {
      if (pending !== undefined) {
        await create(pending, text.trim() === "" ? "highlight" : "note", text, chosen, tags);
        return;
      }
      const item = items.find((entry) => entry.id === editing?.id);
      if (item === undefined) return;
      await bridge.request("annotations.update", {
        id: item.id,
        text,
        color: chosen,
        tags: [...tags],
        ...(text.trim() !== "" && item.kind === "highlight" ? { kind: "note" as const } : {}),
      });
      // Saved: back to the read-only card of the note.
      setEditing(undefined);
      setFailure(undefined);
      setViewing({ id: item.id });
      await reload();
      tagSuggestions.reload();
    } catch (problem) {
      setFailure(messageOf(problem));
    } finally {
      setBusy(false);
    }
  };

  const remove = useCallback(
    async (item: Annotation) => {
      try {
        await bridge.request("annotations.delete", { id: item.id });
        if (editing?.id === item.id || viewing?.id === item.id) closePopover();
        await reload();
      } catch (problem) {
        setFailure(messageOf(problem));
      }
    },
    [bridge, editing, viewing, closePopover, reload],
  );

  const open = useCallback(
    (item: Annotation) => {
      const placed = placements.get(item.id);
      const at =
        placed !== undefined && placed.state !== "unresolved" ? placed.page : item.anchor.page;
      goTo(at);
      if (!item.current) return;
      setPending(undefined);
      setFailure(undefined);
      setEditing(undefined);
      setViewing({ id: item.id });
    },
    [placements, goTo],
  );

  // ---- popover position ----
  const subject = useMemo(() => {
    if (pending !== undefined)
      return {
        mode: "edit" as const,
        page: pending.page,
        rects: pending.rects,
        words: pending.words,
        text: "",
        item: undefined,
      };
    const item = items.find((entry) => entry.id === (editing ?? viewing)?.id);
    if (item !== undefined)
      return {
        mode: editing === undefined ? ("view" as const) : ("edit" as const),
        page: item.anchor.page,
        rects: item.anchor.rects as unknown as Pending["rects"],
        words: quoteOf(item.anchor as never)?.exact ?? "",
        text: item.text,
        item,
      };
    return undefined;
  }, [pending, editing, viewing, items]);
  const popoverBox = useMemo(() => {
    if (subject === undefined) return undefined;
    const last = subject.rects.at(-1);
    if (last === undefined) return undefined;
    const x = last[0] * zoom;
    const width = sizeOf(subject.page).width * zoom;
    const left = Math.max(-48, Math.min(x - 24, width - POPOVER_WIDTH + 48));
    return {
      style: { left, top: (last[1] + last[3]) * zoom + 10 } satisfies CSSProperties,
      arrow: Math.max(12, Math.min(x - left, POPOVER_WIDTH - 24)),
    };
  }, [subject, zoom, sizeOf]);

  // ---- menus ----
  /** Starts an agent session about the passage and shows it in the dock's Agent tab. */
  const explain = async (made: Pending) => {
    try {
      const { sessionId } = await bridge.request("agent.session.create", { kind: "research" });
      setAgentSession(sessionId);
      setDockTab("agent");
      togglePanel("dock", false);
      await bridge.request("agent.prompt", {
        sessionId,
        text: `Explain this passage from "${title}", page ${made.page}. Say what it claims, what it rests on, and anything in it that needs checking.\n\n> ${made.words.replace(/\n+/g, " ")}`,
      });
    } catch (failure) {
      setFailure(messageOf(failure));
    }
  };
  const copy = (text: string) => void navigator.clipboard?.writeText(text).catch(() => undefined);
  const selectionRows = (made: Pending | undefined): MenuItem[] => {
    const words = made?.words ?? window.getSelection()?.toString() ?? "";
    return [
      {
        label: "Copy",
        hint: "Ctrl+C",
        ...(words === "" ? {} : { run: () => copy(words) }),
        reason: "select a passage first",
      },
      {
        label: "Copy with locator",
        hint: "Ctrl+Shift+C",
        ...(words === "" ? {} : { run: () => copy(`${words}\n(page ${made?.page ?? page})`) }),
        reason: "select a passage first",
      },
      {
        label: "Highlight",
        hint: "H",
        before: true,
        ...(made === undefined ? {} : { run: () => void create(made, "highlight", "") }),
        reason: "select a passage first",
      },
      {
        label: "Add note",
        hint: "N",
        ...(made === undefined ? {} : { run: () => setPending(made) }),
        reason: "select a passage first",
      },
      { label: "Use as evidence for…", reason: "claims are not built (ADR-0033)" },
      {
        label: "Ask the agent",
        icon: "sparkle",
        before: true,
        up: true,
        children: [
          {
            label: "Explain",
            ...(made === undefined || agentStatus.data?.available !== true
              ? {}
              : { run: () => void explain(made) }),
            reason:
              made === undefined
                ? "select a passage first"
                : (agentStatus.data?.reason ?? "the agent is not available"),
          },
          { label: "Check against claim", reason: "claims are not built (ADR-0033)" },
        ],
      },
    ];
  };
  const noteRows = (item: Annotation): MenuItem[] => [
    { label: "Open", hint: "Enter", run: () => open(item) },
    { label: "Open in map", reason: "notes on PDFs are not on a map yet" },
    {
      label: "Copy link […]",
      before: true,
      reason: "notes made in the reader have no link target yet",
    },
    {
      label: "Copy with locator",
      run: () => copy(`${item.text}\n(${locatorText(item.anchor as never)})`),
    },
    { label: "Show backlinks", before: true, reason: "backlinks are not built" },
    { label: "Turn into draft claim…", reason: "claims are not built (ADR-0033)" },
    {
      label: "Ask the agent",
      icon: "sparkle",
      popup: true,
      before: true,
      reason: "the reader has no agent session",
    },
    { label: "Delete note…", hint: "Del", before: true, run: () => void remove(item) },
  ];

  // ---- keyboard ----
  // biome-ignore lint/correctness/useExhaustiveDependencies: `stepZoom` only calls `setZoom` with a function, so a stale closure is harmless; the listener re-binds with the PDF.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing =
        event.target instanceof HTMLElement &&
        /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setFindOpen(true);
      } else if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        (event.key === "+" || event.key === "=")
      ) {
        event.preventDefault();
        stepZoom(1);
      } else if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        (event.key === "-" || event.key === "_")
      ) {
        event.preventDefault();
        stepZoom(-1);
      } else if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key === "0") {
        event.preventDefault();
        setZoom(1);
      } else if (
        !typing &&
        pdf !== undefined &&
        (event.key === "PageDown" || event.key === "PageUp")
      ) {
        event.preventDefault();
        goTo(
          Math.min(pdf.pages, Math.max(1, pageNow.current + (event.key === "PageDown" ? 1 : -1))),
        );
      } else if (event.key === "Escape") {
        setTool("hand");
      } else if (
        !typing &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        event.key.toLowerCase() === "h"
      ) {
        setTool("hand");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pdf, goTo]);

  // Ctrl+wheel (and a trackpad pinch, which arrives as a Ctrl+wheel) zooms the page instead of the window.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `clampZoom` is a pure function; the listener re-binds when another PDF mounts the gutter.
  useEffect(() => {
    const box = gutter.current;
    if (box === null) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setZoom((now) => clampZoom(now * Math.exp(-event.deltaY * 0.002)));
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
  }, [pdf]);

  const clampZoom = (value: number) => Math.max(0.25, Math.min(4, Math.round(value * 100) / 100));
  const stepZoom = (direction: 1 | -1) =>
    setZoom((now) => {
      const index = ZOOMS.findIndex((candidate) => candidate >= now - 0.001);
      const next =
        direction > 0
          ? ZOOMS.find((candidate) => candidate > now + 0.001)
          : ZOOMS[Math.max(0, (index < 0 ? ZOOMS.length : index) - 1)];
      return next ?? now;
    });

  const fit = () => {
    const box = gutter.current;
    if (box === null) return;
    const { width, height } = sizeOf(page);
    const next = Math.min((box.clientWidth - 32) / width, (box.clientHeight - 32) / height);
    setZoom(Math.max(0.25, Math.min(4, Math.round(next * 100) / 100)));
  };
  // The page shown stays inside the file when a different one is opened.
  const lastPage = pdf?.pages ?? 1;
  const shown = Math.min(Math.max(1, page), lastPage);

  // ---- tabs and status ----
  const title = shortName(source.data?.metadata, {
    title: pdf?.title,
    name: pdf?.name ?? (target !== undefined && "path" in target ? target.path : undefined),
  });
  const agentCount = onThisPage.filter((item) => item.author === "agent").length;
  const status = useMemo(() => {
    const done = pdf !== undefined && scanned >= pdf.pages;
    const lazy = pdf !== undefined && !scanning;
    return {
      items: [
        {
          icon: "file-text" as const,
          text: pdf === undefined ? title : `${excerpt(title, 28)} · page ${shown} of ${pdf.pages}`,
          title: "Open reference",
        },
        pdf === undefined
          ? undefined
          : lazy
            ? {
                icon: "check" as const,
                text: "text layer · read by page",
                title: "A long PDF is read page by page as it is shown; a search reads all of it",
              }
            : done
              ? withText > 0
                ? {
                    icon: "check" as const,
                    text: `text layer · ${plural(withText, "page", "pages")}`,
                    title: "Text layer extracted with block geometry, used to resolve locators",
                  }
                : {
                    icon: "alert" as const,
                    text: "no text layer",
                    title:
                      "This PDF has no text to select or search; draw a region to annotate a page",
                  }
              : {
                  icon: "clock" as const,
                  text: `reading text · ${scanned} of ${pdf.pages}`,
                  title: "Reading the text of every page, for search and for re-anchoring",
                },
        pdf === undefined
          ? undefined
          : {
              icon: "highlighter" as const,
              text: `${plural(onThisPage.length - agentCount, "highlight", "highlights")} · ${plural(agentCount, "suggestion", "suggestions")} · ${plural(0, "table", "tables")}`,
              title: "On this page",
            },
      ].filter((item): item is NonNullable<typeof item> => item !== undefined),
      end: [],
    };
  }, [pdf, scanning, scanned, withText, shown, title, onThisPage, agentCount]);
  usePublishStatus(status, JSON.stringify(status));

  const body = (() => {
    if (opening.state === "loading")
      return (
        <p className="empty" role="status">
          Opening the PDF…
        </p>
      );
    if (opening.state === "failed")
      return (
        <p className="notice is-error" role="alert">
          {opening.message}
        </p>
      );
    return (
      <ReaderPages
        doc={opening.pdf.doc}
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
        activeId={(editing ?? viewing)?.id}
        pending={pending}
        onPage={setPage}
        onSize={onSize}
        onMenu={(made, x, y) => {
          const chosen = made ?? pending;
          setMenu({ x, y, of: "selection", ...(chosen === undefined ? {} : { made: chosen }) });
        }}
        onPending={(made) => {
          onPending(made);
        }}
        onOpenAnnotation={(id) => {
          const item = items.find((entry) => entry.id === id);
          if (item !== undefined) open(item);
        }}
        overlay={(number) =>
          subject !== undefined && subject.page === number && popoverBox !== undefined ? (
            subject.mode === "view" && subject.item !== undefined ? (
              <NoteCard
                key={`card-${subject.item.id}`}
                item={subject.item}
                suggestions={suggestions}
                words={subject.words}
                style={popoverBox.style}
                arrow={popoverBox.arrow}
                busy={busy}
                error={failure}
                onEdit={() => {
                  setFailure(undefined);
                  setEditing(viewing);
                  setViewing(undefined);
                }}
                onColor={(next) => {
                  const shown = subject.item;
                  if (shown === undefined) return;
                  setFailure(undefined);
                  void bridge
                    .request("annotations.update", { id: shown.id, color: next })
                    .then(() => reload())
                    .catch((problem: unknown) => setFailure(messageOf(problem)));
                }}
                onDelete={() => subject.item !== undefined && void remove(subject.item)}
                onClose={closePopover}
              />
            ) : (
              <SelectionPopover
                // A different passage is a new form.
                key={subject.item?.id ?? "pending"}
                page={number}
                words={subject.words}
                initial={subject.text}
                color={
                  subject.item === undefined
                    ? color
                    : (subject.item.color ?? DEFAULT_ANNOTATION_COLOR)
                }
                notePath={subject.item?.notePath}
                initialTags={subject.item?.tags ?? []}
                suggestions={suggestions}
                style={popoverBox.style}
                arrow={popoverBox.arrow}
                busy={busy}
                error={failure}
                onSave={(text, chosen, tags) => void save(text, chosen, tags)}
                // Cancel in the editor of an existing note returns to its card; a new passage just closes.
                onClose={() => {
                  const back = editing;
                  closePopover();
                  if (back !== undefined) setViewing(back);
                }}
              />
            )
          ) : null
        }
      />
    );
  })();

  return (
    <>
      <main className="main literature-main" aria-label="Reader">
        {views}
        <ReaderToolbar
          page={shown}
          pages={lastPage}
          zoom={zoom}
          tool={tool}
          color={color}
          find={{
            open: findOpen,
            query,
            status: findStatus,
            onQuery: setQuery,
            onStep: (direction) =>
              hits.length > 0 &&
              setCurrentHit((now) => (now + direction + hits.length) % hits.length),
            onClose: () => {
              setFindOpen(false);
              setQuery("");
            },
          }}
          onPage={goTo}
          onZoom={setZoom}
          onFit={fit}
          onTool={setTool}
          onColor={setColor}
          onFind={() => setFindOpen((now) => !now)}
        />
        <div className="pdf-gutter" ref={gutter}>
          {listError !== undefined && (
            <p className="notice is-error" role="alert">
              {listError}
            </p>
          )}
          {body}
        </div>
      </main>
      <ReaderDock
        tab={dockTab}
        onTab={setDockTab}
        sessionId={agentSession}
        reference={<ReaderReference target={target} pdf={pdf} />}
        annotations={
          <ReaderAnnotations
            pdf={pdf}
            label={title}
            page={shown}
            annotations={items}
            placements={placements}
            editingId={editing?.id}
            openId={viewing?.id}
            onGo={goTo}
            onOpen={open}
            onMenu={(annotation, x, y) => setMenu({ x, y, of: "note", annotation })}
            onDelete={(annotation) => void remove(annotation)}
          />
        }
      />
      {menu !== undefined && (
        <ContextMenu
          label={menu.of === "selection" ? "PDF selection" : "Note"}
          x={menu.x}
          y={menu.y}
          items={menu.of === "selection" ? selectionRows(menu.made) : noteRows(menu.annotation)}
          onClose={() => setMenu(undefined)}
        />
      )}
    </>
  );
}
