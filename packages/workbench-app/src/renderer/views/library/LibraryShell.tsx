import { Trans, useLingui } from "@lingui/react/macro";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { readerHref } from "../../pdf/target";
import {
  go,
  goReference,
  HREF,
  type Route,
  resultsHref,
  takePendingReference,
  takePendingReview,
  useRoute,
} from "../../route";
import { useLooking } from "../../shell/looking";
import { isoDay } from "../../ui/day";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { useDockDefault } from "../../ui/panels";
import { TabPanel, type TabSpec } from "../../ui/Tabs";
import { DiscoverPage } from "../discover/DiscoverPage";
import { sameTarget, useOpenPdfs } from "../reader/openPdfs";
import { PdfTab } from "../reader/PdfTab";
import { SystematicPage } from "../systematic/SystematicPage";
import { AddReference } from "./AddReference";
import { Bibliometrics } from "./Bibliometrics";
import { BibliometricsDetails } from "./BibliometricsDock";
import { activeLibrary } from "./bibliometrics-data";
import { CompleteLibrary } from "./CompleteLibrary";
import { EndnoteImport } from "./EndnoteImport";
import { ImportDetails, ImportMain } from "./FolderImport";
import { ImportsDock, ImportsMain, useImportsInbox } from "./ImportsInbox";
import type { AgentContext } from "./LibraryAgent";
import { LibraryContainer } from "./LibraryContainer";
import { DockScroll, LibraryDock, type LibraryDockTab } from "./LibraryDock";
import { LibraryDetails, LibraryManager } from "./LibraryManager";
import { LibrarySwitcher } from "./LibrarySwitcher";
import { inboxCounts } from "./library-import";
import { ManagerDialogs } from "./ManagerDialogs";
import { ManyReferences } from "./ManyReferences";
import { ReferenceBody } from "./ReferenceDock";
import { RetractionReview } from "./RetractionReview";
import { NO_FILTERS } from "./reference-filters";
import { TitleMatch } from "./TitleMatch";
import type { SourceDetail, SourceRow } from "./types";
import { type Program, useBibImport } from "./useBibImport";
import { useBibliometrics } from "./useBibliometrics";
import { useFolderImport } from "./useFolderImport";
import { useLibraryManager } from "./useLibraryManager";
import { useManyReferences } from "./useManyReferences";
import { useReferenceActions } from "./useReferenceActions";
import { useReviewQueue } from "./useReviewQueue";
import { useVocabulary } from "./useVocabulary";
import { isVocabularyRoute, VocabularyPages } from "./VocabularyPages";
import { ZoteroImport } from "./ZoteroImport";

// The reader brings pdf.js (and its worker); it loads only when someone opens a PDF, so the Library stays light.
const ReaderShell = lazy(() => import("../reader/ReaderShell"));

/** The views of the references, then the page a menu opened: it is a tab only while it is on screen. */
function useViewTabs(route: Route): readonly TabSpec<Route>[] {
  const { t } = useLingui();
  const views: TabSpec<Route>[] = [
    { id: "library", label: t`References`, icon: "book-open" },
    {
      id: "bibliometrics",
      label: t`Bibliometrics`,
      icon: "bar-chart",
      title: t`Who writes, when, where and with whom: charts of your library`,
    },
  ];
  if (route === "manage") views.push({ id: "manage", label: t`Libraries`, icon: "library" });
  if (route === "import") views.push({ id: "import", label: t`Import`, icon: "folder-open" });
  return views;
}

/** The Library activity: side panel, tabs, dock. It owns what the screens share. */
export function LibraryShell() {
  const { t } = useLingui();
  const route = useRoute();
  const bridge = useBridge();
  const pdfs = useOpenPdfs();
  // The width of the dock in the Library mockups.
  useDockDefault(380);
  const libraries = useRequest("library.libraries", {});
  useEvent("library.changed", libraries.reload);
  const [libraryId, setLibraryId] = useState<string | null>(null);
  // The document kind chosen under a library (Bibliometrics' key); it belongs to that library only.
  const [workKind, setWorkKind] = useState<string>();
  // A reference another view sent here (a wikilink on a map) is opened and selected from the start.
  const [asked] = useState(takePendingReference);
  const [selected, setSelected] = useState<string | undefined>(asked);
  // The ones taken together with it, when they are several.
  const [picked, setPicked] = useState<readonly SourceRow[]>([]);
  const [filters, setFilters] = useState(NO_FILTERS);
  useLooking(
    picked.length > 1
      ? { ids: picked.map(({ qualifiedRef }) => qualifiedRef) }
      : selected === undefined
        ? {}
        : { ids: [selected] },
  );
  const open = (ref: string) => {
    setSelected(ref);
    setPicked([]);
    setDock(takePendingReview() ? "review" : "reference");
  };
  // Asked for while the Library is the page on screen: the search box.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `open` only sets state
  useEffect(() => {
    const onReference = () => {
      const ref = takePendingReference();
      if (ref === undefined) return;
      open(ref);
    };
    window.addEventListener("kinquiria-reference", onReference);
    return () => window.removeEventListener("kinquiria-reference", onReference);
  }, []);
  const [wanted, setDock] = useState<LibraryDockTab>(() =>
    takePendingReview() ? "review" : "reference",
  );
  // What waits for a decision about the reference selected: a retraction somebody reports, or a DOI found by its title.
  const chosen = useRequest(
    "library.source",
    route === "library" && selected !== undefined ? { qualifiedRef: selected } : null,
  );
  useEvent("library.changed", chosen.reload);
  const looked = chosen.data?.qualifiedRef === selected ? chosen.data : undefined;
  const reported = looked?.metadata.retraction?.mark === "reported" ? looked : undefined;
  const match = reported === undefined ? looked?.metadata.doiMatch : undefined;
  const settled = looked !== undefined && reported === undefined && match === undefined;
  // Nothing waits: Review has nothing to show. It is not left behind, for the next reference may have something.
  const dock = settled && wanted === "review" ? "reference" : wanted;
  const [about, setAbout] = useState<AgentContext>();
  const [dialog, setDialog] = useState<"add" | "complete" | "retractions" | Program>();
  const actions = useReferenceActions();
  const many = useManyReferences(
    picked,
    actions.merge,
    { path: libraries.data?.path ?? [], registered: libraries.data?.registered ?? [] },
    () => {
      setPicked([]);
      setSelected(undefined);
    },
  );
  const several = route === "library" && picked.length > 1;
  // A link may name a reference by a record that was joined with another one: the one it is part of is selected.
  const partOf = selected === undefined ? undefined : actions.partOf(selected);
  useEffect(() => {
    if (partOf !== undefined) setSelected(partOf);
  }, [partOf]);
  // Two of the several selected were joined: what is left is one reference.
  const joined = picked.some(({ qualifiedRef }) => actions.partOf(qualifiedRef) !== undefined);
  useEffect(() => {
    if (joined) setPicked([]);
  }, [joined]);
  const queue = useReviewQueue(route === "review-queue");
  const inbox = useImportsInbox();
  const path = libraries.data?.path ?? [];
  // `null` is the ADR-0013 cross-library References scope; an explicit id selects one path entry.
  const scopeLocation = libraryId === null ? undefined : activeLibrary(path, libraryId);
  // The keywords of every library: the side panel counts them, and the pages of the vocabulary open on them.
  const everything = useVocabulary(path, null);
  const inScope = useVocabulary(path, scopeLocation?.id);
  const counted = scopeLocation === undefined ? everything : inScope;
  // The theme count of the Taxonomy row: the three places that always exist are not themes.
  const themeList = useRequest("taxonomy.get", {});
  useEvent("taxonomy.changed", themeList.reload);
  useEvent("vocabulary.changed", themeList.reload);
  const taxonomyCount = themeList.data?.themes.filter((theme) => !theme.reserved).length;
  const waitingDocuments =
    inbox.error === undefined && inbox.loaded ? inboxCounts(inbox.documents).waiting : undefined;
  const bib = useBibImport(path);
  const bibliometrics = useBibliometrics(route === "bibliometrics", path, () =>
    setDock("reference"),
  );
  const manager = useLibraryManager(libraries.data, libraries.reload);
  // What was done to a library from the side panel is said, and undone, in Manage libraries.
  const { said } = manager;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when something new is said
  useEffect(() => {
    if (said !== undefined && route !== "manage") go("manage");
  }, [said]);
  const folderImport = useFolderImport(route === "import", path, inbox);
  const askAbout = ({ qualifiedRef, metadata }: SourceDetail) => {
    // What the agent is told is for it, not for the person: it is not translated.
    setAbout({
      shown: metadata.title,
      told: `About the reference ${qualifiedRef}, "${metadata.title}":`,
    });
    setDock("agent");
  };

  // A reference sent here from the documents to review arrives while this shell is already mounted.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `open` is re-created every render; the effect runs when the route becomes the library.
  useEffect(() => {
    if (route !== "library") return;
    const ref = takePendingReference();
    if (ref !== undefined) open(ref);
  }, [route]);

  /** Keeps the answer, and goes to the next reference whose DOI waits. */
  const decideDoi = async (qualifiedRef: string, accepted: boolean) => {
    const decision = accepted ? "accepted" : "rejected";
    await bridge.request("library.dois.decide", { qualifiedRef, decision });
    const [next] = (await bridge.request("library.dois.list", {})).pending;
    if (next !== undefined) return goReference(next.qualifiedRef, true);
    setDock("reference");
    actions.tell(
      qualifiedRef,
      accepted ? t`The DOI is added.` : t`Not added. This work is not suggested again.`,
    );
  };

  const discover = route === "discover";
  const systematic = route === "systematic";
  const mainLabel =
    {
      manage: t`Libraries`,
      import: t`Import`,
      imports: t`Documents to review`,
    }[route as string] ?? t`Library`;
  const failed = libraries.error !== undefined && libraries.data === undefined;
  let screen = null;
  if (libraries.data !== undefined) {
    switch (route) {
      case "library":
        screen = (
          <LibraryContainer
            path={path}
            libraryId={scopeLocation?.id ?? null}
            workKind={scopeLocation === undefined ? undefined : workKind}
            selected={selected}
            picked={picked}
            filters={filters}
            onFilters={setFilters}
            actions={actions}
            many={many}
            onSelect={(ref, rows) => {
              setSelected(ref);
              setPicked(rows.length > 1 ? rows : []);
              many.clear();
              if (rows.length > 1) setDock("reference");
            }}
            onComplete={() => setDialog("complete")}
            onRetractions={() => setDialog("retractions")}
            onAddReference={() => setDialog("add")}
            onImportBib={bib.start}
            onImportFrom={setDialog}
          />
        );
        break;
      case "bibliometrics":
        screen = (
          <Bibliometrics
            state={bibliometrics}
            onComplete={() => {
              // The answers show in References, where the dialog belongs.
              go("library");
              setDialog("complete");
            }}
          />
        );
        break;
      case "manage":
        screen = (
          <div className="mgr">
            <LibraryManager manager={manager} />
          </div>
        );
        break;
      case "imports":
        screen = <ImportsMain inbox={inbox} path={path} bib={bib} onImportFrom={setDialog} />;
        break;
      case "import":
        screen = (
          <div className="imp">
            <ImportMain state={folderImport} inbox={inbox} path={path} />
          </div>
        );
        break;
    }
  }

  // The views strip (library.html, reader.html): the four Library views, then one closeable tab for each open PDF.
  // The PDF shown is the selected tab on the reader route; on every other route the PDFs are links back to their pages.
  const reading = route === "reader";
  const tabs = useViewTabs(route);
  const strip = useRef<HTMLElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the strip is looked at again when what is shown changes
  useEffect(() => {
    strip.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [route, pdfs.active, pdfs.tabs.length]);
  const viewsNav = (
    <nav
      ref={strip}
      className="tabbar library-views"
      onWheel={(event) => {
        if (event.deltaX === 0) event.currentTarget.scrollLeft += event.deltaY;
      }}
      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws this nav as role=tablist (docs/design/mockups/library.html)
      role="tablist"
      aria-label={t`Library views`}
      onKeyDown={(event) => {
        const links = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
        const index = links.indexOf(document.activeElement as HTMLElement);
        const next =
          event.key === "ArrowRight"
            ? (index + 1) % links.length
            : event.key === "ArrowLeft"
              ? (index + links.length - 1) % links.length
              : event.key === "Home"
                ? 0
                : event.key === "End"
                  ? links.length - 1
                  : -1;
        if (next < 0) return;
        // SharedUI.rovingTabs (shared-ui.js): arrows, Home and End move focus only; Enter follows the real link.
        event.preventDefault();
        links.forEach((link, i) => {
          link.tabIndex = i === next ? 0 : -1;
        });
        links[next]?.focus();
      }}
    >
      {tabs.map((tab) => (
        <a
          key={tab.id}
          className="tab"
          role="tab"
          id={`tab-main-${tab.id}`}
          href={HREF[tab.id]}
          aria-label={tab.label}
          aria-selected={route === tab.id}
          aria-current={route === tab.id ? "page" : undefined}
          tabIndex={route === tab.id ? 0 : -1}
        >
          {tab.icon !== undefined && <Icon name={tab.icon} />}
          {tab.label}
        </a>
      ))}
      {pdfs.tabs.map((target) => (
        <PdfTab
          key={readerHref(target)}
          target={target}
          selected={reading && pdfs.active !== undefined && sameTarget(pdfs.active, target)}
        />
      ))}
    </nav>
  );

  const ImportFrom = dialog === "endnote" ? EndnoteImport : ZoteroImport;
  return (
    <>
      <ManagerDialogs manager={manager} />
      <aside className="sidepanel" aria-label={t`Library side panel`}>
        <LibrarySwitcher
          path={path}
          manager={manager}
          selected={scopeLocation?.id ?? null}
          workKind={scopeLocation === undefined ? undefined : workKind}
          onAddReference={() => setDialog("add")}
          onImportBib={bib.start}
          onImportFrom={setDialog}
          waitingDocuments={waitingDocuments}
          keywordGroupCount={counted.loading ? undefined : counted.groups.length}
          pendingProposals={queue.waiting}
          taxonomyCount={taxonomyCount}
          readingList={route === "library" && filters.reading === "to_read"}
          onReadingList={() => {
            setLibraryId(null);
            setWorkKind(undefined);
            setFilters({ ...NO_FILTERS, reading: "to_read" });
            go("library");
          }}
          onSaved={(id) => {
            window.location.hash = resultsHref({ kind: "saved", id });
          }}
          onSelect={(id, kind) => {
            // A library row opens References with that scope, from every Library page (library-sidepanel.js).
            // A library row clears only the type; a type row sets it.
            setLibraryId(id);
            setWorkKind(kind);
            // The row "To read" set this filter; another row takes it off.
            if (filters.reading === "to_read") setFilters({ ...filters, reading: "" });
            if (route !== "library" && route !== "bibliometrics") go("library");
          }}
        />
      </aside>
      {route === "reader" && (
        <Suspense
          fallback={
            <main className="main literature-main" aria-label={t`Reader`}>
              {viewsNav}
              <p className="empty">
                <Trans>Loading…</Trans>
              </p>
            </main>
          }
        >
          <ReaderShell views={viewsNav} />
        </Suspense>
      )}
      {isVocabularyRoute(route) && (
        <VocabularyPages
          route={route}
          path={path}
          libraryId={scopeLocation?.id ?? null}
          everything={everything}
          queue={queue}
          failure={failed ? libraries.error : undefined}
          onFullTexts={() => setDialog("complete")}
        />
      )}
      {discover && (
        <DiscoverPage
          path={path}
          libraryId={scopeLocation?.id ?? null}
          everything={everything}
          onImportFile={bib.start}
        />
      )}
      {systematic && (
        <SystematicPage
          path={path}
          onFullTexts={() => {
            // The dialog belongs to References, as it does for Bibliometrics.
            go("library");
            setDialog("complete");
          }}
        />
      )}
      {route !== "reader" && !discover && !systematic && !isVocabularyRoute(route) && (
        <main
          className={`main literature-main${route === "bibliometrics" ? " bibliometrics" : route === "imports" ? " inbox" : ""}`}
          aria-label={mainLabel}
        >
          {route !== "imports" && viewsNav}
          {route === "bibliometrics" && failed && <Failure>{libraries.error}</Failure>}
          {route === "bibliometrics" ? (
            screen
          ) : route === "imports" ? (
            <>
              {failed && <Failure>{libraries.error}</Failure>}
              {screen}
            </>
          ) : (
            <TabPanel prefix="main" id={route} className="tab-fill" focusable={route !== "library"}>
              {failed && <Failure>{libraries.error}</Failure>}
              {screen}
            </TabPanel>
          )}
        </main>
      )}
      {route === "imports" ? (
        <ImportsDock inbox={inbox} path={path} />
      ) : (
        !discover &&
        !systematic &&
        route !== "reader" &&
        !isVocabularyRoute(route) && (
          <LibraryDock
            tab={dock}
            onTab={setDock}
            about={about}
            icon={route === "manage" ? "library" : "file-text"}
            review={
              route !== "library" || several ? undefined : reported !== undefined ? (
                <RetractionReview
                  key={reported.qualifiedRef}
                  detail={reported}
                  readOnly={actions.readOnly(reported.qualifiedRef)}
                  onDecided={(accepted) => {
                    setDock("reference");
                    if (!accepted)
                      actions.tell(
                        reported.qualifiedRef,
                        t`Not marked. Your reason is kept in its history.`,
                      );
                  }}
                />
              ) : looked !== undefined && match !== undefined ? (
                <TitleMatch
                  key={looked.qualifiedRef}
                  work={{ ...match, sameTitle: true }}
                  by={match.by}
                  when={isoDay(match.asOf)}
                  readOnly={actions.readOnly(looked.qualifiedRef)}
                  onAnswer={(doi) => decideDoi(looked.qualifiedRef, doi !== undefined)}
                />
              ) : undefined
            }
          >
            {route === "manage" ? (
              <LibraryDetails
                manager={manager}
                onOpen={(id) => {
                  setLibraryId(id);
                  setWorkKind(undefined);
                  go("library");
                }}
              />
            ) : route === "import" ? (
              <ImportDetails state={folderImport} inbox={inbox} path={path} />
            ) : route === "bibliometrics" ? (
              <BibliometricsDetails state={bibliometrics} />
            ) : (
              <DockScroll>
                {route === "library" && many.notice}
                {several ? (
                  <ManyReferences many={picked} actions={many} />
                ) : (
                  <ReferenceBody qualifiedRef={selected} actions={actions} ask={askAbout} />
                )}
              </DockScroll>
            )}
          </LibraryDock>
        )
      )}
      {actions.dialogs}
      {many.dialog}
      {dialog === "add" && (
        <AddReference
          path={path}
          libraryId={scopeLocation?.id ?? null}
          onClose={() => setDialog(undefined)}
        />
      )}
      {(dialog === "zotero" || dialog === "endnote") && (
        <ImportFrom
          path={path}
          libraryId={scopeLocation?.id ?? null}
          onRead={(report, aside) => {
            if (!aside) setDialog(undefined);
            bib.arrived(report, aside);
          }}
          onClose={() => setDialog(undefined)}
        />
      )}
      {(dialog === "complete" || dialog === "retractions") && (
        <CompleteLibrary
          only={dialog === "retractions" ? "retractions" : undefined}
          libraryId={scopeLocation?.id ?? null}
          path={path}
          onClose={() => setDialog(undefined)}
        />
      )}
    </>
  );
}
