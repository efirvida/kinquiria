import type { Rect } from "@kinquiria/library/annotations";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { memo, useEffect, useRef } from "react";
import { smallPicture } from "../../pdf/figure-picture";
import { URGENCY } from "../../pdf/page-work";
import { usePageColours } from "../../pdf/usePageColours";

/** The width a figure is drawn for, in CSS pixels: that of a note's card. */
const DRAWN_FOR = 320;

/** A figure, a table or an equation as it is on the page: what a note on it shows in place of a quote (reader.html, `rd-pic`). */
export const FigurePicture = memo(
  function FigurePicture({
    doc,
    page,
    rect,
    name,
    drawnFor = DRAWN_FOR,
  }: {
    doc: PDFDocumentProxy;
    page: number;
    rect: Rect;
    name: string;
    /** The width it is drawn for, in CSS pixels. */
    drawnFor?: number;
  }) {
    const place = useRef<HTMLCanvasElement>(null);
    const colours = usePageColours();
    const [x, y, width, height] = rect;
    // The empty picture has its size from the start: the card is placed with it.
    const scale = (drawnFor * (window.devicePixelRatio || 1)) / Math.max(1, width);
    useEffect(() => {
      const own = place.current;
      if (own === null) return;
      let live = true;
      // A long list of notes draws the figures that are in sight.
      const sight = new IntersectionObserver((entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        sight.disconnect();
        smallPicture(doc, page, [x, y, width, height], {
          scale,
          colours,
          urgency: URGENCY.near,
        }).then(
          (picture) => {
            if (!live) return;
            // A copy: the same picture may stand in the list and in the card.
            own.width = picture.width;
            own.height = picture.height;
            own.getContext("2d")?.drawImage(picture, 0, 0);
            own.dataset.drawn = "";
          },
          () => undefined, // The page itself says why it cannot be drawn.
        );
      });
      sight.observe(own);
      return () => {
        live = false;
        sight.disconnect();
      };
    }, [doc, page, x, y, width, height, scale, colours]);
    return (
      <div
        className="rd-pic"
        role="img"
        aria-label={name}
        style={colours && { background: colours.paper }}
      >
        <canvas ref={place} width={drawnFor} height={Math.round((drawnFor * height) / width)} />
      </div>
    );
  },
  (a, b) =>
    a.doc === b.doc &&
    a.page === b.page &&
    a.name === b.name &&
    a.drawnFor === b.drawnFor &&
    a.rect.every((value, at) => value === b.rect[at]),
);
