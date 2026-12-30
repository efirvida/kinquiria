import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { goReference } from "../../route";
import { copyText } from "../../ui/clipboard";
import type { MenuRow } from "../../ui/Menu";
import type { RowActions } from "./LibraryTable";
import { MergeDialog, SplitDialog } from "./MergeReference";
import type { DetailActions } from "./ReferenceDetail";
import { AcceptedReferenceEditor, type EditorLayout } from "./ReferenceEditor";
import { ReferenceHistory } from "./ReferenceHistory";
import { ActNotice, useRemoveReference } from "./RemoveReference";
import { isReadOnly, isWritable, nameOf, providerName, type SourceRow } from "./types";
import { useFieldLabels } from "./useFieldLabels";

type FullText = Methods["library.fullText"]["result"];
type Enrich = Methods["library.enrich"]["result"];

const libraryOf = (ref: string) => ref.slice(0, ref.indexOf(":"));
const sourceOf = (ref: string) => ref.slice(ref.indexOf(":") + 1);

export interface ReferenceActions extends RowActions, Omit<DetailActions, "ask"> {
  /** The rows of its "…" beside its own PDF: the way to the Library, where the rest is. */
  readerItems(ref: string): readonly MenuRow[];
  /** The ways to take it out of its library. */
  removeItems(ref: string): readonly MenuRow[];
  /** The reference this ref was joined to, when a person said both are one work. */
  partOf(ref: string): string | undefined;
  /** Opens the merge of two that are already chosen. */
  merge(ref: string, other: SourceRow): void;
  /** What the last action did to this reference. */
  noticeOf(ref: string | undefined): ReactNode;
  /** Says what was done to a reference somewhere else than here. */
  tell(ref: string, text: string): void;
  /** The editor, while a reference is edited in its place (`inline`); as a dialog it is one of `dialogs`. */
  editor: ReactNode;
  /** The dialogs of the actions: edit, history, delete. */
  dialogs: ReactNode;
}

/**
 * Everything a person can do with one reference, and what came of it (library.js `refRows`): the rows of its "…" and of a
 * right-click, its keys, and the buttons of its details. The table, the dock and the reference window ask the same.
 */
export function useReferenceActions(layout: EditorLayout = "dialog"): ReferenceActions {
  const { t } = useLingui();
  const bridge = useBridge();
  const native = desktop(bridge);
  const labels = useFieldLabels();
  const libraries = useRequest("library.libraries", {});
  const [dialog, setDialog] = useState<{
    kind: "edit" | "history" | "merge" | "split";
    ref: string;
    /** The one it is joined with, when both were chosen before. */
    other?: SourceRow;
  }>();
  // Which references a person joined, and can split again.
  const merges = useRequest("library.merge.list", {});
  useEvent("library.changed", merges.reload);
  const joined = merges.data?.joined ?? [];
  const [said, setSaid] = useState<{ ref: string; notice: ReactNode }>();
  const [busy, setBusy] = useState<DetailActions["busy"]>();
  const locationOf = (ref: string) =>
    libraries.data?.path.find((entry) => entry.id === libraryOf(ref));
  const libraryName = (ref: string) => {
    const location = locationOf(ref);
    return location === undefined ? libraryOf(ref) : nameOf(location);
  };
  const readOnly = (ref: string) => {
    const location = locationOf(ref);
    return location !== undefined && isReadOnly(location);
  };
  const removal = useRemoveReference(libraryName);

  const say = (ref: string, notice: ReactNode) => {
    removal.clear();
    setSaid({ ref, notice });
  };
  /** Runs one request for a reference and says what came of it, or why it could not be done. */
  const attempt = async (
    ref: string,
    run: () => Promise<ReactNode>,
    working?: DetailActions["busy"],
  ) => {
    setBusy(working);
    try {
      const notice = await run();
      if (notice !== undefined) say(ref, notice);
    } catch (failure) {
      say(ref, <ActNotice tone="error">{messageOf(failure)}</ActNotice>);
    } finally {
      setBusy(undefined);
    }
  };

  const copy = async (ref: string, text: string) =>
    say(
      ref,
      (await copyText(text)) ? (
        <ActNotice>{t`Copied.`}</ActNotice>
      ) : (
        <ActNotice tone="error">{t`It could not be copied.`}</ActNotice>
      ),
    );
  const cite = (ref: string, form: "text" | "bibtex" | "key") =>
    void attempt(ref, async () => {
      const citation = await bridge.request("library.source.citation", { qualifiedRef: ref });
      await copy(ref, citation[form]);
      return undefined;
    });

  const target = (ref: string) => ({ libraryId: libraryOf(ref), sourceId: sourceOf(ref) });
  const completed = (result: Enrich): ReactNode => {
    if (result.status === "failed")
      return (
        <ActNotice tone="error">
          {result.problems.join("; ") || t`The sources did not answer. Try again in a minute.`}
        </ActNotice>
      );
    if (result.status === "not_found")
      return <ActNotice tone="warn">{t`No source knows this reference.`}</ActNotice>;
    if (result.filled.length === 0)
      return <ActNotice>{t`The sources had nothing new for this reference.`}</ActNotice>;
    const who = result.coverage
      .filter((asked) => asked.outcome === "answered")
      .map((asked) => providerName(asked.provider))
      .join(", ");
    const fields = result.filled.map((field) => labels[field]).join(", ");
    return <ActNotice>{t`${who} filled: ${fields}.`}</ActNotice>;
  };
  const complete = (ref: string) =>
    void attempt(
      ref,
      async () => completed(await bridge.request("library.enrich", target(ref))),
      "complete",
    );
  const getFullText = (ref: string) =>
    void attempt(
      ref,
      async () => <FullTextNotice result={await bridge.request("library.fullText", target(ref))} />,
      "fulltext",
    );
  const attach = (ref: string) =>
    void attempt(ref, async () => {
      const path = await native.request("dialog.chooseDocument", {});
      if (path === null) return undefined;
      const result = await bridge.request("library.attachFile", { ...target(ref), path });
      return result.accepted ? (
        <ActNotice>{t`The file is attached.`}</ActNotice>
      ) : (
        <ActNotice tone="error">
          {result.problems.join("; ") || t`The file was not attached.`}
        </ActNotice>
      );
    });
  const openDoi = (ref: string) =>
    void attempt(ref, async () => {
      const detail = await bridge.request("library.source", { qualifiedRef: ref });
      const doi = detail.metadata.identifiers.find((id) => id.scheme === "doi")?.value;
      if (doi === undefined)
        return <ActNotice tone="warn">{t`This reference has no DOI.`}</ActNotice>;
      await native.request("shell.openExternal", { url: `https://doi.org/${doi}` });
      return undefined;
    });

  const citation = (ref: string): MenuRow => ({
    label: t`Copy citation`,
    icon: "quote",
    sub: [
      { label: t`As text (APA)`, hint: t`Ctrl C`, run: () => cite(ref, "text") },
      { label: t`As BibTeX`, run: () => cite(ref, "bibtex") },
      { label: t`Key for the manuscript`, run: () => cite(ref, "key") },
    ],
  });
  const copyTo = (ref: string, library: { readonly id: string; readonly name: string }) =>
    void attempt(ref, async () => {
      const { action } = await bridge.request("library.copy", {
        qualifiedRef: ref,
        targetLibraryId: library.id,
      });
      if (action === "reused")
        return <ActNotice>{t`${library.name} already had this reference.`}</ActNotice>;
      if (action === "pending")
        return (
          <ActNotice tone="warn">
            {t`${library.name} may already have this reference. It waits for your decision in Documents to review.`}
          </ActNotice>
        );
      return <ActNotice>{t`Copied to ${library.name}.`}</ActNotice>;
    });
  /** The other libraries it can be copied to; with none there is no row. */
  const copyItem = (ref: string): MenuRow[] => {
    // The project's own first, and then the ones of this computer that the project does not use.
    const { path = [], registered = [] } = libraries.data ?? {};
    const others = [
      ...path,
      ...registered.filter(({ id }) => !path.some((location) => location.id === id)),
    ].filter((location) => location.id !== libraryOf(ref) && isWritable(location));
    return others.length === 0
      ? []
      : [
          {
            label: t`Copy to another library`,
            icon: "library",
            sub: others.map((location) => ({
              label: nameOf(location),
              run: () => copyTo(ref, { id: location.id, name: nameOf(location) }),
            })),
          },
        ];
  };
  // It only works in the desktop application, which can open a browser.
  const doiItem = (ref: string): MenuRow[] =>
    !isDesktop()
      ? []
      : [{ label: t`Open DOI in browser`, icon: "external", run: () => openDoi(ref) }];
  const removeItems = (ref: string): readonly MenuRow[] => [
    {
      label: t`Exclude from library`,
      icon: "inbox",
      run: () => {
        setSaid(undefined);
        removal.exclude(ref);
      },
    },
    { label: t`Delete…`, icon: "trash", hint: t`Del`, run: () => remove(ref) },
    {
      note: t`Exclude sends it to Documents to review. Delete removes it and its PDF copy for good.`,
    },
  ];

  const items = (ref: string): readonly MenuRow[] => {
    const shared = [citation(ref)];
    const history: MenuRow = {
      label: t`History…`,
      icon: "history",
      run: () => setDialog({ kind: "history", ref }),
    };
    const browser = doiItem(ref);
    if (readOnly(ref))
      return [
        ...shared,
        ...copyItem(ref),
        history,
        ...browser,
        {
          note: t`${libraryName(ref)} is read-only: its references cannot be edited or removed here.`,
        },
      ];
    return [
      ...shared,
      { label: t`Edit metadata…`, icon: "pencil", hint: "E", run: () => edit(ref) },
      { label: t`Complete this reference`, icon: "download", run: () => complete(ref) },
      ...copyItem(ref),
      history,
      joined.some(({ qualifiedRef }) => qualifiedRef === ref)
        ? {
            label: t`Split into 2 records…`,
            icon: "split",
            run: () => setDialog({ kind: "split", ref }),
          }
        : {
            label: t`Merge with another…`,
            icon: "merge",
            run: () => setDialog({ kind: "merge", ref }),
          },
      ...browser,
      "-",
      ...removeItems(ref),
    ];
  };
  const edit = (ref: string) => {
    if (!readOnly(ref)) setDialog({ kind: "edit", ref });
  };
  const remove = (ref: string) => {
    if (readOnly(ref)) return;
    setSaid(undefined);
    removal.remove(ref);
  };

  const editor = dialog?.kind === "edit" && (
    <AcceptedReferenceEditor
      qualifiedRef={dialog.ref}
      layout={layout}
      onSaved={() => setDialog(undefined)}
      onCancel={() => setDialog(undefined)}
    />
  );
  return {
    editor: layout === "inline" ? editor : undefined,
    items,
    readerItems: (ref) => [
      { label: t`Open in Library`, icon: "library", run: () => goReference(ref) },
      citation(ref),
      ...doiItem(ref),
    ],
    removeItems,
    partOf: (ref) => joined.find(({ others }) => others.includes(ref))?.qualifiedRef,
    edit,
    remove,
    /** Opens the merge of two that are already chosen. */
    merge: (ref: string, other: SourceRow) => setDialog({ kind: "merge", ref, other }),
    cite: (ref) => cite(ref, "text"),
    copy: (ref, text) => void copy(ref, text),
    complete,
    getFullText,
    attach,
    readOnly,
    busy,
    tell: (ref, text) => say(ref, <ActNotice>{text}</ActNotice>),
    noticeOf: (ref) =>
      said !== undefined && said.ref === ref ? said.notice : removal.noticeOf(ref),
    dialogs: (
      <>
        {layout === "dialog" && editor}
        {dialog?.kind === "history" && (
          <ReferenceHistory
            qualifiedRef={dialog.ref}
            readOnly={readOnly(dialog.ref)}
            onClose={() => setDialog(undefined)}
          />
        )}
        {(dialog?.kind === "merge" || dialog?.kind === "split") && (
          <JoinDialog
            kind={dialog.kind}
            qualifiedRef={dialog.ref}
            other={dialog.other}
            onClose={() => setDialog(undefined)}
            onDone={() => {
              const { kind, ref } = dialog;
              setDialog(undefined);
              say(
                ref,
                kind === "merge" ? (
                  <ActNotice>
                    <Trans>
                      Merged.{" "}
                      <button
                        className="link"
                        type="button"
                        onClick={() => setDialog({ kind: "split", ref })}
                      >
                        Split them again
                      </button>
                    </Trans>
                  </ActNotice>
                ) : (
                  <ActNotice>{t`Split. Both records are in ${libraryName(ref)}.`}</ActNotice>
                ),
              );
            }}
          />
        )}
        {removal.dialog}
      </>
    ),
  };
}

/** Merging a reference with another one, or splitting it, once what it says is read. */
function JoinDialog({
  kind,
  qualifiedRef,
  other,
  onDone,
  onClose,
}: {
  kind: "merge" | "split";
  qualifiedRef: string;
  other: SourceRow | undefined;
  onDone(): void;
  onClose(): void;
}) {
  const detail = useRequest("library.source", { qualifiedRef }).data;
  if (detail === undefined) return null;
  return kind === "merge" ? (
    <MergeDialog detail={detail} chosen={other} onMerged={onDone} onClose={onClose} />
  ) : (
    <SplitDialog detail={detail} onSplit={onDone} onClose={onClose} />
  );
}

/** What came of looking for a full text; when nothing was found, what each place answered can be opened. */
function FullTextNotice({ result }: { result: FullText }) {
  const { t } = useLingui();
  const place = (id: string) =>
    id === "metadata"
      ? t`The publisher's link`
      : id === "landing-page"
        ? t`The article page`
        : providerName(id);
  const tried = result.attempts.length;
  const words =
    result.status === "attached"
      ? result.textStatus === "extracted"
        ? t`The full text is here, and it can be searched.`
        : t`The full text is here. No text could be read from it: it may be a scan.`
      : result.status === "offline"
        ? t`The network is off, so nothing was asked.`
        : result.status === "budget_exhausted"
          ? t`It stopped before an open copy was found. Try again later.`
          : result.status === "rejected"
            ? t`The library did not accept this file.`
            : t`No open copy found. ${plural(tried, { one: "# place was asked.", other: "# places were asked." })}`;
  return (
    <ActNotice tone={result.status === "attached" ? "done" : "warn"}>
      {words}
      {result.status === "not_found" && tried > 0 && (
        <details>
          <summary>{t`What each place answered`}</summary>
          <ul>
            {result.attempts.map((attempt) => (
              <li key={`${attempt.source}-${attempt.outcome}-${attempt.detail ?? ""}`}>
                {place(attempt.source)}: {attempt.outcome.replaceAll("_", " ")}
                {attempt.detail ? ` (${attempt.detail})` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
    </ActNotice>
  );
}
