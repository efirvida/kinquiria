import type { AnnotationColor } from "@kinquiria/library/annotations";
import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import { ColourControl } from "../../pdf/HighlightColours";
import type { Tool } from "../../pdf/types";
import { Icon, type IconName } from "../../ui/Icon";
import { MenuButton, type MenuRow } from "../../ui/Menu";
import { tipNow } from "../../ui/own-keys";

export const ZOOMS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;

/** The reader's tools (reader.html): the page, the zoom, the tool in the hand, find, and the rest behind "…". */
export function ReaderToolbar({
  page,
  pages,
  zoom,
  tool,
  color,
  scan,
  contentsOpen,
  findOpen,
  findButton,
  zoomRows,
  moreRows,
  onContents,
  onPage,
  onTool,
  onColor,
  onFind,
}: {
  page: number;
  pages: number;
  zoom: number;
  tool: Tool;
  /** The colour new highlights get. */
  color: AnnotationColor;
  /** The PDF is a picture of its pages: it has no text to select or to search. */
  scan: boolean;
  contentsOpen: boolean;
  findOpen: boolean;
  findButton: RefObject<HTMLButtonElement | null>;
  zoomRows(): readonly MenuRow[];
  moreRows(): readonly MenuRow[];
  onContents(): void;
  onPage(page: number): void;
  onTool(tool: Tool): void;
  onColor(color: AnnotationColor): void;
  onFind(): void;
}) {
  const { t } = useLingui();
  const [typed, setTyped] = useState(String(page));
  useEffect(() => setTyped(String(page)), [page]);
  const commit = () => {
    const value = Number.parseInt(typed, 10);
    if (Number.isFinite(value)) onPage(Math.min(pages, Math.max(1, value)));
    else setTyped(String(page));
  };
  const percent = Math.round(zoom * 100);
  const noText = t`This PDF is a scan: it has no text to select`;
  const tools: readonly { id: Tool; label: string; icon: IconName; title: string }[] = [
    { id: "hand", label: t`Hand`, icon: "hand", title: t`Move the page` },
    {
      id: "select",
      label: t`Select`,
      icon: "text-cursor",
      title: scan ? noText : t`Select text`,
    },
    {
      id: "highlight",
      label: t`Highlight`,
      icon: "highlighter",
      title: scan ? noText : t`Drag over text`,
    },
    { id: "note", label: t`Note`, icon: "sticky-note", title: t`Drag over text to note it` },
    {
      id: "figure",
      label: t`Figure`,
      icon: "image",
      title: t`Click a figure, a table or an equation, or drag a box around one`,
    },
  ];
  return (
    <div className="rd-toolbar" role="toolbar" aria-label={t`Reader tools`}>
      <button
        className="btn btn-ghost btn-sm rd-toc-btn"
        type="button"
        id="rd-contents"
        aria-label={t`Contents`}
        title={t`Contents`}
        aria-expanded={contentsOpen}
        aria-controls="rd-toc"
        onClick={onContents}
      >
        <Icon name="list-tree" />
        <span>
          <Trans>Contents</Trans>
        </span>
      </button>
      <input
        className="input rd-page-no"
        id="page-no"
        aria-label={t`Page number`}
        type="text"
        inputMode="numeric"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
      <span className="meta tnum">{t`of ${pages}`}</span>
      <MenuButton
        commands={t`Reader`}
        align="start"
        id="rd-zoom"
        className="btn btn-ghost btn-sm rd-zoom"
        label={t`Zoom`}
        name={t`Zoom, ${percent} percent`}
        title={t`Zoom`}
        rows={zoomRows}
      >
        <span>{percent} %</span>
        <Icon name="chevron-down" size="sm" />
      </MenuButton>
      <span className="grow" />
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group; a fieldset would restyle it */}
      <div className="seg" role="group" aria-label={t`Tool`} id="rd-tools">
        {tools.map(({ id, label, icon, title }) => {
          const off = scan && (id === "select" || id === "highlight");
          return (
            <button
              key={id}
              type="button"
              title={title}
              aria-pressed={tool === id}
              aria-disabled={off || undefined}
              // Pressing the marking tool in use puts it down (ADR-0056 decision 13).
              onClick={() => !off && onTool(tool === id && id !== "hand" ? "select" : id)}
            >
              <Icon name={icon} />
              {label}
            </button>
          );
        })}
      </div>
      {(tool === "highlight" || tool === "note") && (
        <ColourControl color={color} onColor={onColor} />
      )}
      <span className="grow" />
      <button
        ref={findButton}
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        id="rd-find"
        aria-label={t`Find in this document`}
        title={tipNow(t`Find (Ctrl+F)`)}
        aria-expanded={findOpen}
        aria-controls="find-bar"
        aria-disabled={scan || undefined}
        disabled={scan}
        onClick={onFind}
      >
        <Icon name="search" />
      </button>
      <MenuButton
        commands={t`Reader`}
        align="start"
        id="rd-more"
        className="btn btn-ghost btn-icon btn-sm"
        label={t`More`}
        name={t`More`}
        title={t`More`}
        rows={moreRows}
      >
        <Icon name="more" />
      </MenuButton>
    </div>
  );
}

/** The find bar under the toolbar (reader.html #find). */
export function FindBar({
  query,
  status,
  asked,
  onQuery,
  onStep,
  onClose,
}: {
  query: string;
  status: string;
  /** A new object puts the caret in the box again (Ctrl+F while it is open). */
  asked: object;
  onQuery(query: string): void;
  onStep(direction: 1 | -1): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const input = useRef<HTMLInputElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `asked` is the request to put the caret here
  useEffect(() => input.current?.select(), [asked]);
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    onStep(event.shiftKey ? -1 : 1);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=search
    <div className="rd-find" id="find-bar" role="search" aria-label={t`Find in this document`}>
      <div className="field">
        <Icon name="search" />
        <input
          ref={input}
          className="input"
          id="find-text"
          type="search"
          aria-label={t`Find in this document`}
          placeholder={t`Find in this document`}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
      </div>
      <span className="meta tnum" id="find-count" role="status">
        {status}
      </span>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label={t`Previous match`}
        title={t`Previous (Shift+Enter)`}
        onClick={() => onStep(-1)}
      >
        <Icon name="chevron-left" />
      </button>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label={t`Next match`}
        title={t`Next (Enter)`}
        onClick={() => onStep(1)}
      >
        <Icon name="chevron-right" />
      </button>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label={t`Close find`}
        title={t`Close (Esc)`}
        onClick={onClose}
      >
        <Icon name="x" />
      </button>
    </div>
  );
}
