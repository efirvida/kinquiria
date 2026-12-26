import { type Placement, withoutEquations } from "@kinquiria/library/annotations";
import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type ReactNode, useRef } from "react";
import { excerpt } from "../../pdf/anchor";
import { ColourDot, colourOf } from "../../pdf/HighlightColours";
import { isWhole, type Passage, quoteIn } from "../../pdf/passages";
import type { Annotation } from "../../pdf/types";
import { Icon, type IconName } from "../../ui/Icon";
import type { MenuPlace } from "../../ui/Menu";
import { ByAgent } from "../notes/NoteParts";

/** Where a note is, in words: "p. 3", "Figure 5 · p. 3", or the whole source. */
export function usePlaceName(
  /** The name of the figure a note is on; nothing for a note on words. */
  figureOf: (item: Annotation) => string | undefined,
): (item: Annotation) => string {
  const { t } = useLingui();
  return (item) => {
    if (isWhole(item)) return t`The whole source`;
    const figure = figureOf(item);
    return figure === undefined ? t`p. ${item.anchor.page}` : t`${figure} · p. ${item.anchor.page}`;
  };
}

/** What became of a note's place when the file was replaced: its sign, its words and what a person can do. */
function usePlaceState() {
  const { t } = useLingui();
  return (
    item: Annotation,
    placed: Placement | undefined,
  ): { label: string; look: string; icon: IconName; why: string } | undefined => {
    if (placed === undefined || placed.state === "anchored") return undefined;
    if (placed.state === "moved")
      return {
        label: t`Moved`,
        look: "is-off",
        icon: "arrow-right",
        why: placed.samePage
          ? t`Still on p. ${placed.page}. The words are the same.`
          : t`Now on p. ${placed.page}. The words are the same.`,
      };
    if (placed.state === "needs-review")
      return {
        label: t`Needs review`,
        look: "is-doubt",
        icon: "circle-half",
        why:
          placed.reason === "found-more-than-once"
            ? t`The new file has these words in ${placed.matches} places.`
            : t`The new file has these words on p. ${placed.page}, far from p. ${item.anchor.page}.`,
      };
    return {
      label: t`Lost its place`,
      look: "is-error",
      icon: "link-off",
      why: t`The passage is not in the new file. The note is kept.`,
    };
  };
}

/** The Notes tab of the reader's dock (reader.html): what was noted on this source. */
export function ReaderNotes({
  passages,
  placements,
  openId,
  placeName,
  pictureOf,
  onOpen,
  onMenu,
  onDelete,
  onChoose,
  onKeep,
  onNew,
  shared,
}: {
  passages: readonly Passage[];
  placements: ReadonlyMap<string, Placement>;
  /** The note whose card is open. */
  openId: string | undefined;
  placeName(annotation: Annotation): string;
  /** The picture of the figure a note is on, in place of a quote; nothing for a note on words. */
  pictureOf(annotation: Annotation): ReactNode;
  onOpen(annotation: Annotation): void;
  onMenu(annotation: Annotation, at: MenuPlace): void;
  onDelete(annotation: Annotation): void;
  /** The person will select the passage a note belongs to now. */
  onChoose(annotation: Annotation): void;
  /** The place that was found is right. */
  onKeep(annotation: Annotation, page: number): void;
  onNew(): void;
  /** The notes other projects have on it. */
  shared: ReactNode;
}) {
  const { t } = useLingui();
  const placeState = usePlaceState();
  const count = passages.reduce((sum, { also }) => sum + (also === undefined ? 1 : 2), 0);
  const list = useRef<HTMLUListElement>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, item: Annotation) => {
    if (event.target !== event.currentTarget) return;
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step !== 0) {
      const rows = [...(list.current?.children ?? [])] as HTMLElement[];
      rows[rows.indexOf(event.currentTarget) + step]?.focus();
    } else if (event.key === "Enter" || event.key === " ") onOpen(item);
    else if (event.key === "Delete") onDelete(item);
    else return;
    event.preventDefault();
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region
    <div
      className="dock-scroll"
      id="annotations-view"
      role="region"
      aria-label={t`Notes on this source`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
      tabIndex={0}
    >
      <section className="ref-sec" aria-labelledby="source-notes-label">
        <div className="np-tagline">
          <h2 className="ref-label" id="source-notes-label">
            <Trans>Notes on this source</Trans> <span className="count">{count}</span>
          </h2>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            id="source-note-new"
            aria-label={t`Note on the whole source`}
            title={t`Note on the whole source`}
            onClick={onNew}
          >
            <Icon name="plus" />
          </button>
        </div>
        {count === 0 && (
          <p className="note-caption">
            <Trans>No notes on this source yet. Select a passage to make one.</Trans>
          </p>
        )}
        <ul className="rd-hls" id="rd-notes" ref={list} aria-label={t`Notes on this source`}>
          {passages.map(({ item, also }) => {
            const placed = placements.get(item.id);
            const state = placeState(item, placed);
            const noted = item.text.trim() !== "";
            const words = noted ? withoutEquations(item.text) : (quoteIn(item) ?? "");
            const picture = pictureOf(item);
            const open = openId !== undefined && [item.id, also?.id].includes(openId);
            const name = excerpt(words === "" ? placeName(item) : words, 60);
            return (
              <li
                key={item.id}
                className={`rd-hl${open ? " is-open" : ""}`}
                data-annotation={item.id}
                aria-current={open || undefined}
                // biome-ignore lint/a11y/noNoninteractiveTabindex: the rows are what the keyboard moves through
                tabIndex={0}
                onClick={() => onOpen(item)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  onMenu(item, { x: event.clientX, y: event.clientY });
                }}
                onKeyDown={(event) => onKeyDown(event, item)}
              >
                <div className="rd-hl-top">
                  {isWhole(item) ? (
                    <Icon name="book-open" size="sm" />
                  ) : (
                    <ColourDot color={colourOf(item.color)} />
                  )}
                  <span>{placeName(item)}</span>
                  {item.author === "agent" && <ByAgent>{t`by the agent`}</ByAgent>}
                  {state !== undefined && (
                    <span className={`st st-sm rd-state ${state.look}`}>
                      <Icon name={state.icon} />
                      {state.label}
                    </span>
                  )}
                  <button
                    className="btn btn-ghost btn-icon btn-sm rd-hl-more"
                    type="button"
                    aria-label={t`Actions for: ${name}`}
                    aria-haspopup="menu"
                    title={t`More`}
                    onClick={(event) => {
                      event.stopPropagation();
                      const opener = event.currentTarget;
                      onMenu(item, { opener });
                    }}
                  >
                    <Icon name="more" />
                  </button>
                </div>
                {words !== "" && (
                  <p className={`rd-hl-q${noted ? "" : " is-bare"}`}>{excerpt(words, 200)}</p>
                )}
                {picture}
                {item.author === "agent" && (
                  <p className="np-unchecked">
                    <span>
                      <Icon name="circle-half" />
                      <Trans>Support not checked</Trans>
                    </span>
                  </p>
                )}
                {state !== undefined && <p className="rd-hl-why">{state.why}</p>}
                {(placed?.state === "needs-review" || placed?.state === "unresolved") && (
                  <div className="rd-hl-acts">
                    <button
                      className="btn btn-sm"
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onChoose(item);
                      }}
                    >
                      <Trans>Choose the passage</Trans>
                    </button>
                    {placed.state === "needs-review" && (
                      <button
                        className="btn btn-ghost btn-sm"
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onKeep(item, placed.page);
                        }}
                      >
                        <Trans>Keep it here</Trans>
                      </button>
                    )}
                  </div>
                )}
                {also !== undefined && (
                  // The agent's own card, for what is done with it; the keyboard finds it on the page.
                  // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: see above
                  <div
                    className="rd-hl-2"
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpen(also);
                    }}
                  >
                    <p className="np-agent rd-hl-why">
                      <Icon name="sparkle" className="ico-agent" />
                      <Trans>Also here, by the agent</Trans>
                    </p>
                    <p className="rd-hl-q">{also.text}</p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {shared}
    </div>
  );
}
