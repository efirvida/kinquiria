import type { AnnotationColor } from "@kinquiria/library/annotations";
import { type KeyboardEvent, useEffect, useState } from "react";
import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { ColourControl } from "./HighlightColours";
import type { Tool } from "./types";

export const ZOOMS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;

/** The reader's tools (reader.html): page, zoom, annotation tool, Extract table, find. */
export function ReaderToolbar({
  page,
  pages,
  zoom,
  tool,
  color,
  find,
  onPage,
  onZoom,
  onFit,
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
  find: {
    open: boolean;
    query: string;
    status: string;
    onQuery(query: string): void;
    onStep(direction: 1 | -1): void;
    onClose(): void;
  };
  onPage(page: number): void;
  onZoom(zoom: number): void;
  onFit(): void;
  onTool(tool: Tool): void;
  onColor(color: AnnotationColor): void;
  onFind(): void;
}) {
  const [typed, setTyped] = useState(String(page));
  useEffect(() => setTyped(String(page)), [page]);
  const commit = () => {
    const value = Number.parseInt(typed, 10);
    if (Number.isFinite(value)) onPage(Math.min(pages, Math.max(1, value)));
    else setTyped(String(page));
  };
  const step = (direction: 1 | -1) => {
    const index = ZOOMS.findIndex((candidate) => candidate >= zoom - 0.001);
    const next =
      direction > 0
        ? ZOOMS.find((candidate) => candidate > zoom + 0.001)
        : ZOOMS[Math.max(0, (index < 0 ? ZOOMS.length : index) - 1)];
    if (next !== undefined) onZoom(next);
  };
  const percent = Math.round(zoom * 100);
  const onFindKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      find.onStep(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      find.onClose();
    }
  };
  return (
    <div className="rd-toolbar" role="toolbar" aria-label="Reader tools">
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label="Previous page"
        title="Previous page"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        <Icon name="chevron-left" />
      </button>
      <label className="sr-only" htmlFor="page-no">
        Page number
      </label>
      <input
        className="input rd-page-no"
        id="page-no"
        type="text"
        inputMode="numeric"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
      <span className="meta tnum">of {pages}</span>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label="Next page"
        title="Next page"
        disabled={page >= pages}
        onClick={() => onPage(page + 1)}
      >
        <Icon name="chevron-right" />
      </button>
      <span className="rd-sep" aria-hidden="true" />
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label="Zoom out"
        title="Zoom out"
        onClick={() => step(-1)}
      >
        <Icon name="zoom-out" />
      </button>
      <button
        className="btn btn-ghost btn-sm rd-zoom"
        type="button"
        aria-label={`Zoom level, ${percent} percent`}
        title="Zoom level"
        onClick={() => onZoom(1)}
      >
        {percent} %
      </button>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label="Zoom in"
        title="Zoom in"
        onClick={() => step(1)}
      >
        <Icon name="zoom-in" />
      </button>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label="Fit page"
        title="Fit page"
        onClick={onFit}
      >
        <Icon name="maximize" />
      </button>
      <span className="rd-sep" aria-hidden="true" />
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group; a fieldset would restyle it */}
      <div className="seg" role="group" aria-label="Annotation tool">
        <button type="button" aria-pressed={tool === "hand"} onClick={() => onTool("hand")}>
          <Icon name="hand" />
          Hand
        </button>
        <button
          type="button"
          aria-pressed={tool === "select"}
          title="Select text to copy it or to ask about it"
          onClick={() => onTool("select")}
        >
          <Icon name="text-cursor" />
          Select
        </button>
        <button
          type="button"
          aria-pressed={tool === "highlight"}
          onClick={() => onTool(tool === "highlight" ? "hand" : "highlight")}
        >
          <Icon name="highlighter" />
          Highlight
        </button>
        <button
          type="button"
          aria-pressed={tool === "note"}
          onClick={() => onTool(tool === "note" ? "hand" : "note")}
        >
          <Icon name="sticky-note" />
          Note
        </button>
        <button
          type="button"
          aria-pressed={tool === "area"}
          title="Mark a figure, a table or an equation: drag a box over it"
          onClick={() => onTool(tool === "area" ? "hand" : "area")}
        >
          <Icon name="square-dashed" />
          Area
        </button>
      </div>
      <ColourControl color={color} onColor={onColor} />
      <span className="grow" />
      {find.open && (
        <>
          <input
            className="input rd-find"
            type="search"
            aria-label="Search this PDF"
            placeholder="Search this PDF"
            value={find.query}
            // biome-ignore lint/a11y/noAutofocus: the field opens because the person asked to find
            autoFocus
            onChange={(event) => find.onQuery(event.target.value)}
            onKeyDown={onFindKey}
          />
          <span className="meta tnum" role="status">
            {find.status}
          </span>
        </>
      )}
      <button className="btn btn-sm" type="button" {...unavailable("Extract table")}>
        <Icon name="table" />
        Extract table
      </button>
      <button
        className="btn btn-ghost btn-icon btn-sm"
        type="button"
        aria-label="Find in document"
        title="Find in document"
        onClick={onFind}
      >
        <Icon name="search" />
      </button>
    </div>
  );
}
