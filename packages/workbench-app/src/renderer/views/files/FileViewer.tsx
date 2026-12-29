import { Trans, useLingui } from "@lingui/react/macro";
import { type ComponentType, lazy, type ReactNode, Suspense } from "react";
import { ConflictCard } from "../../ui/ConflictCard";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { type Come, Opening } from "../../ui/Opening";
import { VIEWERS } from "../../viewers";
import type {
  DocumentHandle,
  GoTo,
  HostApi,
  ViewerDefinition,
  ViewerProps,
} from "../../viewers/types";
import { type Against, Compare } from "./Compare";
import { extensionOf } from "./menus";
import { OriginalNotice } from "./Original";

/** The viewers that are a page of the application: there is one reader of PDFs, that of the Library. */
const PAGES: Readonly<Record<string, NonNullable<ViewerDefinition["load"]>>> = {
  pdf: () => import("../reader/FileReader"),
};

/** Each viewer is loaded once, the first time a file of its format is shown. */
const loaded = new Map<string, ComponentType<ViewerProps>>();
function componentOf(viewer: ViewerDefinition): ComponentType<ViewerProps> | undefined {
  let component = loaded.get(viewer.id);
  const load = viewer.load ?? PAGES[viewer.id];
  if (component === undefined && load !== undefined) {
    component = lazy(load);
    loaded.set(viewer.id, component);
  }
  return component;
}

/** The viewers that edit a text, and say so when they only show it. */
const LOCKED = new Set(["text", "markdown", "csv", "manuscript"]);

/** The viewer a rule of the project names and this computer does not have; `undefined` when there is none to say. */
export const missingViewer = (document: DocumentHandle | undefined): string | undefined =>
  document?.read.viewerFrom === "association" &&
  document.viewer === document.read.viewer &&
  !VIEWERS.some((viewer) => viewer.id === document.viewer)
    ? document.viewer
    : undefined;

/** The open file: what must be known before reading it, then its viewer. The host keeps the chrome around it. */
export function FileViewer({
  path,
  come,
  document,
  viewer,
  host,
  error,
  goTo,
  limited,
  comparing,
  onCompare,
  ruleSeen,
  onRule,
  onRuleSeen,
  onSaveCopy,
  onDeleteKept,
}: {
  path: string;
  /** How much of it is here, of one that comes from another computer. */
  come?: Come | undefined;
  document: DocumentHandle | undefined;
  viewer: ViewerDefinition | undefined;
  host: HostApi;
  error: string | undefined;
  goTo: GoTo | undefined;
  /** What is said of a text that is only to read, when it is not the one of the project. */
  limited?: ReactNode;
  /** What the text is compared with, in place of its viewer. */
  comparing: Against | undefined;
  onCompare(against: Against | undefined): void;
  /** The notice of a rule that could not be followed was read. */
  ruleSeen?: boolean;
  onRule?(): void;
  onRuleSeen?(): void;
  /** Saves a copy of a kept result where the person can change it, and opens it. */
  onSaveCopy?(): void;
  /** Asks to delete a kept result, or says what uses it. */
  onDeleteKept?(): void;
}) {
  const { t } = useLingui();
  const Body = viewer === undefined ? undefined : componentOf(viewer);
  const problem = error ?? document?.failure;
  const missing = missingViewer(document);
  const ext = document === undefined ? "" : extensionOf(document.path);
  const opened = viewer && document ? viewer.label(document).toLowerCase() : "";
  /** The conflict is over, and with it the comparison with the other version. */
  const answered = () => comparing === "disk" && onCompare(undefined);
  return (
    <>
      <div id="notices">
        {problem !== undefined && <Failure>{problem}</Failure>}
        {document?.conflict && (
          <ConflictCard
            busy={document.saving}
            words={{
              title: t`The file changed outside the application`,
              note:
                viewer?.id === "csv"
                  ? t`Your changes are still here and have not been saved.`
                  : t`Your text is still here and has not been saved.`,
              theirs: t`Use the other version`,
              mine: t`Keep mine`,
              compare: t`Compare`,
            }}
            onReload={() => {
              answered();
              void document.reload();
            }}
            onOverwrite={() => {
              answered();
              void document.save(document.conflict?.revision);
            }}
            onCompare={
              comparing === undefined && document.text !== undefined
                ? () => onCompare("disk")
                : undefined
            }
          />
        )}
        {missing !== undefined && !ruleSeen && (
          <div className="notice is-slim is-warn" role="status">
            <Icon name="alert" />
            <p>
              <Trans>
                .{ext} files should open in “{missing}”, which is not installed. This one opened as{" "}
                {opened}.
              </Trans>
            </p>
            <button className="btn btn-sm" type="button" onClick={onRule}>
              <Trans>Change the rule…</Trans>
            </button>
            <button className="btn btn-sm btn-ghost" type="button" onClick={onRuleSeen}>
              <Trans>OK</Trans>
            </button>
          </div>
        )}
        {document?.read.kept && (
          <div className="notice is-slim" role="status">
            <Icon name="lock" />
            <p>
              <Trans>
                <b>Read only.</b> This is a kept result. To change it, save a copy in the folder of
                the project.
              </Trans>
            </p>
            <button className="btn btn-sm" type="button" onClick={onSaveCopy}>
              <Trans>Save a copy</Trans>
            </button>
            <button className="btn btn-sm btn-ghost" type="button" onClick={onDeleteKept}>
              <Trans>Delete…</Trans>
            </button>
          </div>
        )}
        {document?.read.original !== undefined && (
          <OriginalNotice {...document.read.original} onSaveCopy={() => onSaveCopy?.()} />
        )}
        {document?.read.limit !== undefined &&
          document.read.original === undefined &&
          !document.read.kept &&
          LOCKED.has(viewer?.id ?? "") && (
            <div className="notice is-slim" role="status">
              <Icon name="lock" />
              <p>
                {limited ||
                  (viewer?.id === "csv" ? (
                    <Trans>
                      <b>Read only.</b> Files over 2 MB open for reading. All rows are here; you can
                      order, filter, search and copy.
                    </Trans>
                  ) : (
                    <Trans>
                      <b>Read only.</b> Files over 2 MB open for reading. You can search and copy.
                    </Trans>
                  ))}
              </p>
            </div>
          )}
      </div>
      {document === undefined && problem === undefined && <Opening path={path} come={come} />}
      {document && viewer && Body && (
        <Suspense fallback={<Opening path={path} />}>
          <Body key={viewer.id} document={document} host={host} goTo={goTo} />
        </Suspense>
      )}
      {document && comparing !== undefined && (
        <Compare document={document} against={comparing} onBack={() => onCompare(undefined)} />
      )}
    </>
  );
}
