import { Icon } from "../../ui/Icon";
import { colourOf, KIND_LABEL, type MapEdge, type MapNode, nodeName } from "./canvas";

/**
 * The same map as a list, off the canvas: every card with its content, and every connection. A
 * person who cannot use the canvas reads the map here and edits it here: the text, the deletions
 * and the connections.
 */
export function NodesList({
  nodes,
  edges,
  onText,
  onDeleteNode,
  onDeleteEdge,
  onConnect,
}: {
  nodes: readonly MapNode[];
  edges: readonly MapEdge[];
  onText(id: string, text: string): void;
  onDeleteNode(id: string): void;
  onDeleteEdge(id: string): void;
  onConnect(from: string, to: string): void;
}) {
  const names = new Map(nodes.map((node) => [node.id, nodeName(node.data.node)]));
  return (
    <div className="map-list">
      <h2 className="dock-title">Nodes</h2>
      {nodes.length === 0 && <p className="empty">No nodes yet.</p>}
      <ul className="map-items" aria-label="Nodes">
        {nodes.map((node) => {
          const name = names.get(node.id) ?? node.id;
          const colour = colourOf(node.data.node.color);
          const embed = node.data.embed;
          return (
            <li key={node.id} className="map-item" data-id={node.id}>
              <div className="map-item-head">
                <span className="map-item-kind">{KIND_LABEL[node.data.node.type]}</span>
                {colour && <span className="nd-tag">{colour.label}</span>}
                <span className="grow" />
                <button
                  className="btn btn-ghost btn-icon btn-sm"
                  type="button"
                  aria-label={`Delete ${name}`}
                  title="Delete"
                  onClick={() => onDeleteNode(node.id)}
                >
                  <Icon name="trash" />
                </button>
              </div>
              {node.data.node.type === "text" ? (
                <textarea
                  className="input map-item-text"
                  aria-label={`Text of ${name}`}
                  rows={3}
                  value={(node.data.node.text as string | undefined) ?? ""}
                  onChange={(event) => onText(node.id, event.target.value)}
                />
              ) : (
                <p className="map-item-name">
                  {embed?.kind === "missing" ? `Missing: ${name}` : name}
                </p>
              )}
              {embed?.kind === "note" && <p className="meta">{embed.excerpt}</p>}
              {nodes.length > 1 && (
                <select
                  className="input map-item-connect"
                  aria-label={`Connect ${name} to`}
                  value=""
                  onChange={(event) => {
                    if (event.target.value !== "") onConnect(node.id, event.target.value);
                  }}
                >
                  <option value="">Connect to…</option>
                  {nodes
                    .filter((other) => other.id !== node.id)
                    .map((other) => (
                      <option key={other.id} value={other.id}>
                        {names.get(other.id)}
                      </option>
                    ))}
                </select>
              )}
            </li>
          );
        })}
      </ul>
      <h2 className="dock-title">Connections</h2>
      {edges.length === 0 && <p className="empty">No connections yet.</p>}
      <ul className="map-items" aria-label="Connections">
        {edges.map((edge) => {
          const label = edge.data?.edge.label as string | undefined;
          const text = `${names.get(edge.source) ?? edge.source} to ${names.get(edge.target) ?? edge.target}`;
          return (
            <li key={edge.id} className="map-item map-edge" data-id={edge.id}>
              <span className="map-edge-text">
                {text}
                {label ? `: ${label}` : ""}
              </span>
              <button
                className="btn btn-ghost btn-icon btn-sm"
                type="button"
                aria-label={`Delete the connection ${text}`}
                title="Delete"
                onClick={() => onDeleteEdge(edge.id)}
              >
                <Icon name="trash" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
