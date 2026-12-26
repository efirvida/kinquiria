import { Trans, useLingui } from "@lingui/react/macro";
import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
  Handle,
  type NodeProps,
  NodeResizer,
  Position,
} from "@xyflow/react";
import { type CSSProperties, createContext, type ReactNode, useContext } from "react";
import { useRequest } from "../../bridge/bridge";
import { goReference, HREF, noteHref } from "../../route";
import { ClaimChip } from "../../ui/ClaimChip";
import {
  cardOf,
  colourCss,
  type Link,
  type MapEdge,
  type MapNode,
  plain,
  splitWikilinks,
} from "../../ui/canvas";
import { Icon } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { RetractionMark } from "../../ui/RetractionMark";
import { placeHref } from "../notes/note-kind";
import { type MapCards, useReferenceLine } from "./useCards";
import type { SuggestedNode, Suggestions } from "./useSuggested";

/** What the cards and the lines ask of the page. */
export interface MapActions {
  readonly cards: MapCards;
  setText(id: string, text: string): void;
  setLabel(id: string, label: string): void;
  /** The card or the line whose words are being written. */
  readonly editing: string | undefined;
  edit(id: string | undefined): void;
  /** The card a line is being drawn from, with the Connect tool. */
  readonly from: string | undefined;
  /** The cards the agent suggests, and what the person does with one. */
  readonly suggested: Pick<Suggestions, "decide" | "busy">;
}
export const MapActionsContext = createContext<MapActions | null>(null);
export function useActions(): MapActions {
  const actions = useContext(MapActionsContext);
  if (!actions) throw new Error("no map actions: render inside <MapActionsContext.Provider>");
  return actions;
}

const SIDES = [
  ["top", Position.Top],
  ["right", Position.Right],
  ["bottom", Position.Bottom],
  ["left", Position.Left],
] as const;

/** The size of a connection point (map.css `.map-handle`). */
const POINT = 9;

/** Four connection points per card; with the loose connection mode any of them joins any other. */
function Handles() {
  return SIDES.map(([id, position]) => (
    <Handle key={id} id={id} type="source" position={position} className="map-handle" />
  ));
}

/** Words written where they are shown (map-canvas.js `startEdit`): Enter, Escape or leaving them keeps them. */
function InPlace({
  value,
  label,
  className,
  onDone,
}: {
  value: string;
  label: string;
  className: string;
  onDone(text: string): void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the words are written in place, at their own size (docs/design/mockups/map-canvas.js)
    <span
      className={`${className} nodrag nopan`}
      role="textbox"
      tabIndex={0}
      aria-label={label}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      ref={(element) => {
        if (element === null || document.activeElement === element) return;
        element.focus();
        window.getSelection()?.selectAllChildren(element);
      }}
      onBlur={(event) => onDone((event.currentTarget.textContent ?? "").trim())}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === "Escape") {
          event.preventDefault();
          const host = event.currentTarget.closest<HTMLElement>(".react-flow__node, .cv");
          event.currentTarget.blur();
          host?.focus();
        }
        event.stopPropagation();
      }}
    >
      {value}
    </span>
  );
}

function Wikilink({
  target,
  label,
  links,
}: {
  target: string;
  label: string;
  links: readonly Link[] | undefined;
}) {
  const { t } = useLingui();
  const { cards } = useActions();
  const shown = label.replace(/^ref:/, "");
  const claim = cards.claims.get(target.toUpperCase());
  if (claim !== undefined) return <ClaimChip id={claim.id} states={claim.states} />;
  const link = links?.find((candidate) => candidate.target === target);
  if (link?.resolved && link.kind === "ref")
    return (
      <a
        className="wikilink-text nodrag"
        href={HREF.library}
        onClick={(event) => {
          event.preventDefault();
          goReference(target.slice(4));
        }}
      >
        {shown}
      </a>
    );
  const note = cards.noteNamed(target);
  if (note !== undefined)
    return (
      <a className="wikilink-text nodrag" href={noteHref(note.path)}>
        {shown}
      </a>
    );
  return (
    <span className="wikilink-text is-missing" title={t`Nothing in the project has this name.`}>
      {shown}
    </span>
  );
}

function Prose({ text, links }: { text: string; links: readonly Link[] | undefined }) {
  return (
    <p className="map-text">
      {splitWikilinks(text).map((part, index) =>
        "link" in part ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts are positional
          <Wikilink key={index} target={part.link} label={part.label} links={links} />
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts are positional
          <span key={index}>{part.text}</span>
        ),
      )}
    </p>
  );
}

function Picture({ path }: { path: string }) {
  const { t } = useLingui();
  const { data, error } = useRequest("files.read", { path });
  if (data?.kind === "image") return <img className="nd-thumb" src={data.dataUrl} alt={path} />;
  return error === undefined ? null : (
    <p className="meta">{t`The image could not be shown: ${error}`}</p>
  );
}

const Open = ({
  className,
  href,
  children,
  go,
}: {
  className: string;
  href: string;
  children: ReactNode;
  go?: (() => void) | undefined;
}) => (
  <a
    className={`${className} nodrag`}
    href={href}
    onClick={(event) => {
      if (go === undefined) return;
      event.preventDefault();
      go();
    }}
  >
    <Icon name="external" size="sm" />
    {children}
  </a>
);

/** A card of the map (map.html): what it is, and what it says. The file gives its place and its size. */
function CardNode({ id, data, selected }: NodeProps<MapNode>) {
  const { t } = useLingui();
  const { cards, editing, edit, setText, from } = useActions();
  const line = useReferenceLine();
  const card = cardOf(data);
  const { icon, label } = cards.kindOf(card);
  const note = card.kind === "note" ? cards.notes.get(card.path) : undefined;
  const embed = data.embed?.kind === "note" ? data.embed : undefined;
  // A note on a passage shows the passage; one whose reference holds no quote shows its own words in its place.
  const passage = embed?.quote ?? (note?.origin === "source" ? embed?.excerpt : undefined);
  const quoted = passage !== undefined && passage !== "";
  const colour = data.node.color;
  const preset = colour !== undefined && /^[1-6]$/.test(colour);

  const body = () => {
    switch (card.kind) {
      case "text":
        if (editing === id)
          return (
            <textarea
              className="map-edit nodrag nowheel nopan"
              aria-label={t`Text of the card`}
              // biome-ignore lint/a11y/noAutofocus: the person just asked to write in this card
              autoFocus
              value={(data.node.text as string | undefined) ?? ""}
              onChange={(event) => setText(id, event.target.value)}
              onBlur={() => edit(undefined)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  const host = event.currentTarget.closest<HTMLElement>(".react-flow__node");
                  edit(undefined);
                  host?.focus();
                }
                event.stopPropagation();
              }}
            />
          );
        return (
          <>
            {card.title !== undefined && <h3>{card.title}</h3>}
            {card.body !== "" && <Prose text={card.body} links={data.links} />}
            {card.title === undefined && card.body === "" && (
              <p className="meta">
                <Trans>Empty. Double-click to write.</Trans>
              </p>
            )}
          </>
        );
      case "reference": {
        const facts = cards.references.get(card.ref);
        return (
          <>
            <h3 className="nd-ref-title">{cards.nameOf(id)}</h3>
            {facts === null ? (
              <p className="meta">
                <Trans>Not in the project’s libraries.</Trans>
              </p>
            ) : (
              facts !== undefined && <p className="meta">{line(facts, false)}</p>
            )}
            {facts !== null && (
              <Open className="nd-link" href={HREF.library} go={() => goReference(card.ref)}>
                <Trans>Open in Library</Trans>
              </Open>
            )}
          </>
        );
      }
      case "claim": {
        const claim = cards.claims.get(card.id);
        return claim === undefined ? (
          <p className="meta">{t`${card.id} is not among the project’s claims.`}</p>
        ) : (
          <>
            <ClaimChip id={claim.id} states={claim.states} />
            <p>{claim.text}</p>
          </>
        );
      }
      case "note": {
        const href = note === undefined ? undefined : placeHref(note, passage);
        return quoted ? (
          <>
            <blockquote className="anchored-quote">“{passage}”</blockquote>
            <div className="anchored-source">
              <Icon name="book-open" size="sm" />
              <span>{note?.place?.label}</span>
            </div>
            {href !== undefined && note?.origin === "source" && (
              <Open className="anchored-open" href={href}>
                <Trans>Open in reader</Trans>
              </Open>
            )}
          </>
        ) : (
          <>
            <h3>{cards.nameOf(id)}</h3>
            {embed !== undefined && embed.excerpt !== "" && <p>{plain(embed.excerpt)}</p>}
          </>
        );
      }
      case "image":
        return (
          <>
            <Picture path={card.path} />
            <p className="meta">{baseName(card.path)}</p>
          </>
        );
      case "missing":
        return <p>{card.path}</p>;
      case "file":
        return <h3>{baseName(card.path)}</h3>;
      case "link":
        return <p className="map-text">{card.url}</p>;
      case "group":
        return null;
    }
  };
  const sourced = card.kind !== "text" && card.kind !== "missing";
  return (
    <>
      <NodeResizer isVisible={selected} minWidth={100} minHeight={60} />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a double click is the pointer's way; Enter and the card's menu do the same */}
      <div
        className={`nd${sourced ? " is-sourced" : ""}${card.kind === "claim" ? " nd-claim" : ""}${
          card.kind === "image" ? " nd-fig" : ""
        }${quoted ? " anchored" : ""}${card.kind === "missing" ? " is-missing" : ""}${
          selected ? " is-selected" : ""
        }${from === id ? " is-connect-from" : ""}`}
        data-kind={card.kind}
        {...(colour === undefined
          ? {}
          : { style: { "--accent": colourCss(colour) } as CSSProperties })}
        onDoubleClick={() => {
          if (card.kind === "text") edit(id);
          else if (card.kind === "note") window.location.hash = noteHref(card.path);
        }}
      >
        <div className="nd-head">
          <Icon name={icon} />
          {label}
          {note?.by === "agent" && note.origin === "free" && (
            <span className="nd-tag nd-agent-tag">
              <Icon name="sparkle" />
              <Trans>agent</Trans>
            </span>
          )}
          {card.kind === "reference" && (
            <RetractionMark mark={cards.references.get(card.ref)?.metadata.retraction?.mark} />
          )}
          {colour !== undefined && (
            <span className="nd-tag">
              {preset ? t`Colour ${colour}` : t`Custom colour ${colour}`}
            </span>
          )}
        </div>
        {body()}
      </div>
      <Handles />
    </>
  );
}

function GroupNode({ id, data, selected }: NodeProps<MapNode>) {
  const { t } = useLingui();
  const { cards, editing, edit, setText, from } = useActions();
  const label = (data.node.label as string | undefined) ?? "";
  return (
    <>
      <NodeResizer isVisible={selected} minWidth={100} minHeight={80} />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a double click is the pointer's way; Enter, F2 and the menu do the same */}
      <div
        className={`nd-group${selected ? " is-selected" : ""}${from === id ? " is-connect-from" : ""}`}
        onDoubleClick={() => edit(id)}
      >
        <Handles />
        <span className="nd-group-label">
          <Icon name="frame" />
          {editing === id ? (
            <InPlace
              className="nd-group-title"
              label={t`Name of the group`}
              value={label}
              onDone={(text) => {
                setText(id, text);
                edit(undefined);
              }}
            />
          ) : (
            <span className="nd-group-title">{cards.nameOf(id)}</span>
          )}
        </span>
      </div>
    </>
  );
}

/** Accept and Reject, for a suggested card on the canvas and in Details; the canvas's has the mark. */
export function Decide({ proposalId, mark = false }: { proposalId: string; mark?: boolean }) {
  const { decide, busy } = useActions().suggested;
  return (
    <>
      <button
        className="btn btn-sm btn-primary"
        type="button"
        disabled={busy}
        onClick={() => void decide(proposalId, "accept")}
      >
        {mark && <Icon name="check" />}
        <Trans>Accept</Trans>
      </button>
      <button
        className="btn btn-sm"
        type="button"
        disabled={busy}
        onClick={() => void decide(proposalId, "reject")}
      >
        <Trans>Reject</Trans>
      </button>
    </>
  );
}

function SuggestedCardNode({ data: { suggested }, selected }: NodeProps<SuggestedNode>) {
  return (
    <>
      <div className={`nd is-proposed${selected ? " is-selected" : ""}`} data-kind="proposal">
        <div className="nd-head">
          <Icon name="sparkle" />
          <Trans>Suggested</Trans>
        </div>
        <h3>{suggested.title}</h3>
        {suggested.text !== "" && <p>{plain(suggested.text)}</p>}
        <div className="nd-actions nodrag nopan">
          <Decide proposalId={suggested.proposalId} mark />
        </div>
      </div>
      <Handles />
    </>
  );
}

export const NODE_TYPES = {
  suggested: SuggestedCardNode,
  text: CardNode,
  file: CardNode,
  link: CardNode,
  group: GroupNode,
};

/** A line between two cards, with its words on it. */
function LineEdge(props: EdgeProps<MapEdge>) {
  const { t } = useLingui();
  const { id, data, selected, markerEnd, markerStart } = props;
  const { editing, edit, setLabel } = useActions();
  const { from = 0, to = 0 } = data?.ends ?? {};
  // Along the side the line leaves or meets: sideways on the top and the bottom, up and down on the other two.
  const along = (side: Position, by: number) =>
    side === Position.Top || side === Position.Bottom ? { x: by, y: 0 } : { x: 0, y: by };
  const [start, end] = [along(props.sourcePosition, from), along(props.targetPosition, to)];
  // A line begins at the edge of its card, not at the outer edge of the connection point; its arrow keeps that distance.
  const inward = {
    [Position.Top]: { x: 0, y: POINT / 2 },
    [Position.Bottom]: { x: 0, y: -POINT / 2 },
    [Position.Left]: { x: POINT / 2, y: 0 },
    [Position.Right]: { x: -POINT / 2, y: 0 },
  }[props.sourcePosition];
  if (markerStart === undefined) {
    start.x += inward.x;
    start.y += inward.y;
  }
  const [path, x, y] = getBezierPath({
    ...props,
    sourceX: props.sourceX + start.x,
    sourceY: props.sourceY + start.y,
    targetX: props.targetX + end.x,
    targetY: props.targetY + end.y,
  });
  const label = (data?.edge.label as string | undefined) ?? "";
  const className = `edge-label${selected ? " is-selected" : ""}${data?.agent === true ? " is-agent" : ""}`;
  return (
    <>
      <BaseEdge
        path={path}
        interactionWidth={16}
        {...(markerEnd === undefined ? {} : { markerEnd })}
        {...(markerStart === undefined ? {} : { markerStart })}
      />
      {(label !== "" || editing === id) && (
        <EdgeLabelRenderer>
          <div
            className="edge-label-at nodrag nopan"
            data-edge={id}
            style={{ transform: `translate(${x}px, ${y}px)` }}
          >
            {editing === id ? (
              <InPlace
                className={className}
                label={t`Words of the line`}
                value={label}
                onDone={(text) => {
                  setLabel(id, text);
                  edit(undefined);
                }}
              />
            ) : (
              <span className={className}>{label}</span>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
export const EDGE_TYPES = { default: LineEdge };
