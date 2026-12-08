import { Handle, type NodeProps, NodeResizer, Position } from "@xyflow/react";
import { createContext, type ReactNode, useContext } from "react";
import { useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon, type IconName } from "../../ui/Icon";
import { colourOf, type Embed, type Link, type MapNode, splitWikilinks } from "./canvas";

/** What the cards can ask of the view: change a text, open a reference in the Library. */
export interface MapActions {
  setText(id: string, text: string): void;
  editing: string | undefined;
  edit(id: string | undefined): void;
  openReference(qualifiedRef: string): void;
  /** Open a note of the project in the note pane. */
  openNote(path: string): void;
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

/** Four connection points per card; with the loose connection mode any of them joins any other. */
function Handles() {
  return SIDES.map(([id, position]) => (
    <Handle key={id} id={id} type="source" position={position} className="map-handle" />
  ));
}

/** The kind of a card, as the header says it. */
function kindOf(node: MapNode["data"]): { icon: IconName; label: string } {
  switch (node.node.type) {
    case "text":
      return { icon: "file-text", label: "Text" };
    case "link":
      return { icon: "link", label: "Link" };
    case "group":
      return { icon: "frame", label: "Group" };
    case "file":
      switch (node.embed?.kind) {
        case "note":
          return { icon: "file-text", label: "Note" };
        case "image":
          return { icon: "image", label: "Image" };
        case "missing":
          return { icon: "alert", label: "Missing file" };
        default:
          return { icon: "file", label: "File" };
      }
  }
}

function Card({
  data,
  selected,
  onOpen,
  children,
}: {
  data: MapNode["data"];
  selected: boolean;
  /** Double click opens what the card is (a note); it is also an item of the card's menu and Enter. */
  onOpen?: () => void;
  children: ReactNode;
}) {
  const kind = kindOf(data);
  const colour = colourOf(data.node.color);
  return (
    <>
      <NodeResizer isVisible={selected} minWidth={100} minHeight={60} />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the keyboard way is Enter and the card's menu */}
      <div
        onDoubleClick={onOpen}
        className={`map-node is-${data.node.type}${selected ? " is-selected" : ""}${
          data.embed?.kind === "missing" ? " is-missing" : ""
        }`}
        data-color={data.node.color}
      >
        <Handles />
        <div className="nd-head">
          <Icon name={kind.icon} />
          {kind.label}
          {colour && <span className="nd-tag">{colour.label}</span>}
        </div>
        {children}
      </div>
    </>
  );
}

function Wikilink({
  target,
  label,
  links,
  onOpen,
}: {
  target: string;
  label: string;
  links: readonly Link[] | undefined;
  onOpen(qualifiedRef: string): void;
}) {
  const shown = label.startsWith("ref:") ? label.slice(4) : label;
  const link = links?.find((candidate) => candidate.target === target);
  if (link?.resolved && link.kind === "ref")
    return (
      <a
        className="wikilink nodrag"
        href={HREF.library}
        onClick={(event) => {
          event.preventDefault();
          onOpen(target.slice(4));
        }}
      >
        {shown}
      </a>
    );
  // The server could not check a claim or a note link, or the text changed since it last looked.
  if (link === undefined || link.unchecked)
    return (
      <span className="wikilink is-unchecked">
        <span>{shown}</span>
        <span className="wikilink-note"> (unchecked)</span>
      </span>
    );
  return (
    <span className="wikilink is-unresolved">
      <span>{shown}</span>
      <span className="wikilink-note"> (not found)</span>
    </span>
  );
}

function TextNode({ id, data, selected }: NodeProps<MapNode>) {
  const { setText, openReference, editing: editingId, edit } = useActions();
  const editing = editingId === id;
  const text = (data.node.text as string | undefined) ?? "";
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: double-click is the pointer shortcut; the Nodes list edits the same text by keyboard
    <div onDoubleClick={() => edit(id)} className="map-node-fill">
      <Card data={data} selected={selected}>
        {editing ? (
          <textarea
            className="map-edit nodrag nowheel nopan"
            aria-label="Edit text"
            // biome-ignore lint/a11y/noAutofocus: the person just asked to edit this card
            autoFocus
            value={text}
            onChange={(event) => setText(id, event.target.value)}
            onBlur={() => edit(undefined)}
            onKeyDown={(event) => {
              if (event.key === "Escape") edit(undefined);
              event.stopPropagation();
            }}
          />
        ) : text === "" ? (
          <p className="meta">Empty. Double-click to write.</p>
        ) : (
          <p className="map-text">
            {splitWikilinks(text).map((part, index) =>
              "link" in part ? (
                <Wikilink
                  // biome-ignore lint/suspicious/noArrayIndexKey: parts are positional
                  key={index}
                  target={part.link}
                  label={part.label}
                  links={data.links}
                  onOpen={openReference}
                />
              ) : (
                // biome-ignore lint/suspicious/noArrayIndexKey: parts are positional
                <span key={index}>{part.text}</span>
              ),
            )}
          </p>
        )}
      </Card>
    </div>
  );
}

function FileImage({ path }: { path: string }) {
  const content = useRequest("files.read", { path });
  if (content.data?.kind === "image")
    return <img className="map-image" src={content.data.dataUrl} alt={path} />;
  return (
    <p className="meta">
      {content.error !== undefined
        ? `The image could not be shown: ${content.error}`
        : "Loading image…"}
    </p>
  );
}

function Embedded({ path, embed }: { path: string; embed: Embed | undefined }) {
  if (embed?.kind === "missing")
    return (
      <p className="map-missing">
        <Icon name="alert" />
        <span>Missing: {path}</span>
      </p>
    );
  if (embed?.kind === "image") return <FileImage path={path} />;
  if (embed?.kind === "note")
    return (
      <>
        <h3>{embed.title}</h3>
        {embed.anchor === undefined ? (
          <p className="map-excerpt">{embed.excerpt}</p>
        ) : (
          <>
            <blockquote className="anchored-quote">{embed.excerpt}</blockquote>
            <div className="anchored-source">
              <Icon name="book-open" />
              <code>{embed.anchor}</code>
            </div>
            <p className="map-unavailable">
              <Icon name="external" />
              Open in reader — not yet available
            </p>
          </>
        )}
        <p className="meta">
          <code>{path}</code>
        </p>
      </>
    );
  return (
    <>
      <p className="map-text">{path}</p>
      {embed?.kind === "file" && <p className="meta">{embed.mediaType}</p>}
    </>
  );
}

function FileNode({ data, selected }: NodeProps<MapNode>) {
  const { openNote } = useActions();
  const path = (data.node.file as string | undefined) ?? "";
  const note = data.embed?.kind === "note";
  return (
    <Card data={data} selected={selected} {...(note ? { onOpen: () => openNote(path) } : {})}>
      <Embedded path={path} embed={data.embed} />
    </Card>
  );
}

function LinkNode({ data, selected }: NodeProps<MapNode>) {
  return (
    <Card data={data} selected={selected}>
      <p className="map-text">
        <code>{data.node.url as string}</code>
      </p>
    </Card>
  );
}

function GroupNode({ id, data, selected }: NodeProps<MapNode>) {
  const { editing, edit, setText } = useActions();
  const label = data.node.label as string | undefined;
  return (
    <>
      <NodeResizer isVisible={selected} minWidth={100} minHeight={80} />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: rename also available from the keyboard context menu */}
      <div className={`map-group${selected ? " is-selected" : ""}`} onDoubleClick={() => edit(id)}>
        <Handles />
        <span className="map-group-label">
          <Icon name="frame" />
          {editing === id ? (
            <input
              className="input nodrag"
              aria-label="Group name"
              value={label ?? ""}
              ref={(input) => input?.focus()}
              onChange={(event) => setText(id, event.target.value)}
              onBlur={() => edit(undefined)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === "Escape") edit(undefined);
                event.stopPropagation();
              }}
            />
          ) : (
            label || "Group"
          )}
        </span>
      </div>
    </>
  );
}

export const NODE_TYPES = {
  text: TextNode,
  file: FileNode,
  link: LinkNode,
  group: GroupNode,
};
