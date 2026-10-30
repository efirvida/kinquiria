import { type RefObject, useRef, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Block, useExpanded } from "./Bibliometrics";
import { downloadJSON, type ProjectNetworkQuery, type ProjectSelection } from "./bibliometrics";

import { relationLayout } from "./bibliometrics-network";

const KINDS = [
  ["coauthorship", "Co-authorship"],
  ["keyword-cooccurrence", "Keyword co-occurrence"],
  ["citation", "Citation"],
  ["cocitation", "Co-citation"],
  ["bibliographic-coupling", "Bibliographic coupling"],
] as const;
interface Settings {
  kind: ProjectNetworkQuery["kind"];
  entity: "author" | "organisation" | "country";
  counting: "full" | "fractional";
  occurrences: number;
  strength: number;
}
export function BibliometricsNetwork({
  params,
  scroll,
  onOpenReference,
}: {
  params: ProjectSelection;
  scroll: RefObject<HTMLDivElement | null>;
  onOpenReference(qualifiedRef: string): void;
}) {
  const [settings, setSettings] = useState<Settings>({
    kind: "cocitation",
    entity: "author",
    counting: "full",
    occurrences: 1,
    strength: 0,
  });
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  useExpanded(scroll, expanded, "is-dashboard-max", () => setExpanded(false), toggle);
  const query: ProjectNetworkQuery = {
    ...params,
    kind: settings.kind,
    counting: settings.counting,
    ...(settings.kind === "coauthorship" ? { entity: settings.entity } : {}),
    minOccurrences: settings.occurrences,
    minLinkStrength: settings.strength,
    displayLimit: 20,
  };
  return (
    <NetworkContent
      key={JSON.stringify(query)}
      query={query}
      settings={settings}
      onChange={(patch) => setSettings((current) => ({ ...current, ...patch }))}
      expanded={expanded}
      onExpand={() => setExpanded((value) => !value)}
      toggle={toggle}
      onOpenReference={onOpenReference}
    />
  );
}
function NetworkContent({
  query,
  settings,
  onChange,
  expanded,
  onExpand,
  toggle,
  onOpenReference,
}: {
  query: ProjectNetworkQuery;
  settings: Settings;
  onChange(patch: Partial<Settings>): void;
  expanded: boolean;
  onExpand(): void;
  toggle: RefObject<HTMLButtonElement | null>;
  onOpenReference(qualifiedRef: string): void;
}) {
  const request = useRequest("project.network", query);
  const data = request.data;
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [selection, setSelection] = useState(
    "Focus the figure: + / − zoom, arrow keys pan. Fit resets; Escape restores the layout.",
  );
  const graph = data?.network;
  const shown = data?.visualization;
  const positions = relationLayout(shown?.items ?? [], shown?.links ?? []);
  const labels = new Map(graph?.items.map((node) => [node.id, node.label]));
  const inspect = (id: string) => {
    const node = graph?.items.find((item) => item.id === id);
    if (!node) return;
    const links = graph!.links.filter((link) => link.source === id || link.target === id);
    const duplicates = node.qualifiedRef
      ? [
          ...new Set(
            data?.attribution
              .filter(
                (item) =>
                  item.kind === "duplicate" && item.winnerQualifiedRef === node.qualifiedRef,
              )
              .map((item) => item.libraryId) ?? [],
          ),
        ]
      : [];
    const attribution = node.libraryId
      ? ` Winner record from ${node.libraryId}.${duplicates.length ? ` Also recorded in ${duplicates.join(", ")}.` : ""}`
      : "";
    setSelection(
      `${node.label} · ${node.weight} occurrences · ${links.length} retained links.${attribution} Inspect the labeled endpoints and strengths in the retained links table.`,
    );
    if (node.qualifiedRef) onOpenReference(node.qualifiedRef);
  };
  return (
    <Block
      id="network"
      title="Reference & collaboration explorer"
      subtitle="How are the selected works, people and keywords connected?"
    >
      <div className="network-toolbar">
        <label>
          Network
          <select
            className="select"
            id="network-kind"
            value={settings.kind}
            onChange={(event) => onChange({ kind: event.target.value as Settings["kind"] })}
          >
            {KINDS.map(([kind, label]) => (
              <option value={kind} key={kind}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Co-author entities
          <select
            className="select"
            id="network-entity"
            value={settings.entity}
            disabled={settings.kind !== "coauthorship"}
            onChange={(event) => onChange({ entity: event.target.value as Settings["entity"] })}
          >
            <option value="author">Authors</option>
            <option value="organisation">Organisations</option>
            <option value="country">Countries</option>
          </select>
        </label>
        <label>
          Counting
          <select
            className="select"
            id="network-counting"
            value={settings.counting}
            onChange={(event) => onChange({ counting: event.target.value as Settings["counting"] })}
          >
            <option value="full">Full</option>
            <option value="fractional">Fractional</option>
          </select>
        </label>
        <label>
          Min. occurrences
          <select
            className="select"
            id="network-occurrences"
            value={settings.occurrences}
            onChange={(event) => onChange({ occurrences: Number(event.target.value) })}
          >
            {[1, 2, 5].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>
          Min. link strength
          <select
            className="select"
            id="network-strength"
            value={settings.strength}
            onChange={(event) => onChange({ strength: Number(event.target.value) })}
          >
            {[0, 1, 2, 5].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <button
          className="btn btn-ghost btn-sm"
          id="net-fit"
          type="button"
          onClick={() => {
            setView({ zoom: 1, x: 0, y: 0 });
            setSelection("Fit restored the schematic view.");
          }}
        >
          <Icon name="target" />
          Fit
        </button>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          id="net-max"
          type="button"
          ref={toggle}
          aria-pressed={expanded}
          aria-label={
            expanded ? "Restore network layout (Escape)" : "Expand network (Escape to return)"
          }
          onClick={onExpand}
        >
          <Icon name={expanded ? "minimize" : "maximize"} />
        </button>
        <button
          className="btn btn-sm"
          id="network-export"
          type="button"
          disabled={!data || request.loading}
          onClick={() => {
            if (!data) return;
            downloadJSON("bibliometrics-network.json", {
              scope: "project",
              libraries: data.libraries.map((library) => library.libraryId),
              omittedLibraries: data.omittedLibraries,
              selectionStatus: data.selectionStatus,
              filters: query,
              exportedAt: new Date().toISOString(),
              invalidRecords: data.invalidRecords,
              attribution: data.attribution,
              provenance: {
                providerCompleteness: "unknown",
                representation:
                  "Full retained network; connection-based positions are not inferred communities.",
              },
              network: data.network,
              visualizationCoverage: {
                omittedItems: data.visualization.omittedItems,
                omittedLinks: data.visualization.omittedLinks,
              },
            });
          }}
        >
          Export network · JSON
        </button>
      </div>
      <p className="meta" id="entity-note">
        {settings.kind === "coauthorship"
          ? "Select authors, organisations or affiliation countries."
          : settings.kind === "keyword-cooccurrence"
            ? "Nodes: keyword normal forms; no concept expansion."
            : "Nodes: selected works. Citation edges are undirected; reciprocal citations sum."}
      </p>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the chart handles zoom and pan keys as the mockup specifies (docs/design/mockups/library-bibliometrics.html) */}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup labels the chart region with aria-label (docs/design/mockups/library-bibliometrics.html) */}
      <div
        id="net-chart"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users zoom and pan this chart; the mockup keeps it focusable (docs/design/mockups/library-bibliometrics.html)
        tabIndex={0}
        aria-label="Network schematic. Plus and minus to zoom; arrow keys to pan; Fit to reset."
        onKeyDown={(event) => {
          if (
            !["+", "=", "-", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
          )
            return;
          event.preventDefault();
          const key = event.key;
          setView((current) => ({
            zoom:
              key === "+" || key === "="
                ? Math.min(3, current.zoom + 0.2)
                : key === "-"
                  ? Math.max(0.4, current.zoom - 0.2)
                  : current.zoom,
            x: current.x + (key === "ArrowRight" ? 20 : key === "ArrowLeft" ? -20 : 0),
            y: current.y + (key === "ArrowDown" ? 20 : key === "ArrowUp" ? -20 : 0),
          }));
        }}
      >
        {request.loading ? (
          <p className="dashboard-empty">Loading network…</p>
        ) : request.error ? (
          <p className="dashboard-empty" role="alert">
            {request.error}
          </p>
        ) : !shown?.items.length ? (
          <p className="dashboard-empty">
            No nodes meet these thresholds. Lower thresholds or reset the selection.
          </p>
        ) : !positions.size ? (
          <p className="dashboard-empty">
            <strong>No relationships to display</strong>
            <br />
            No links between displayed nodes meet this selection and its thresholds. Retained nodes
            and links remain available below and in the export.
          </p>
        ) : (
          // biome-ignore lint/a11y/useSemanticElements: an SVG chart has no semantic element for role=group (docs/design/mockups/library-bibliometrics.html)
          <svg
            viewBox="0 0 600 330"
            role="group"
            aria-label={`${settings.kind}; connection-based layout, not inferred communities. Inspect numbered nodes and links below.`}
          >
            <g
              id="network-transform"
              transform={`translate(${view.x} ${view.y}) translate(300 165) scale(${view.zoom}) translate(-300 -165)`}
            >
              {shown.links.map((link, index) => {
                const a = positions.get(link.source),
                  b = positions.get(link.target);
                return a && b ? (
                  <line
                    // biome-ignore lint/suspicious/noArrayIndexKey: links carry no id and the list is rebuilt wholesale
                    key={index}
                    className="network-edge"
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    strokeWidth={1 + Math.min(3, link.weight)}
                  >
                    <title>
                      {labels.get(link.source)} — {labels.get(link.target)}:{" "}
                      {link.weight.toFixed(3)}
                    </title>
                  </line>
                ) : null;
              })}
              {shown.items.map((node, index) => {
                const p = positions.get(node.id);
                if (!p) return null;
                return (
                  // biome-ignore lint/a11y/useSemanticElements: an SVG node has no semantic element for role=button (docs/design/mockups/library-bibliometrics.html)
                  <g
                    key={node.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Inspect ${node.label}`}
                    onClick={() => inspect(node.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        inspect(node.id);
                      }
                    }}
                  >
                    <circle cx={p.x} cy={p.y} r={5 + Math.min(12, Math.sqrt(node.weight))}>
                      <title>
                        {node.label}: {node.weight} source occurrences
                      </title>
                    </circle>
                    <text x={p.x} y={p.y - 18} textAnchor="middle">
                      {index + 1}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
        )}
      </div>
      <p className="meta" id="network-selection" role="status">
        {selection}
      </p>
      <p className="denominator" id="network-note">
        {graph && shown
          ? `${graph.coverage.counted}/${graph.coverage.denominator} works counted · ${graph.coverage.missing} missing metadata · ${graph.links.length} retained links. Display: ${positions.size}/${graph.items.length} connected nodes, ${shown.links.length}/${graph.links.length} retained links. Provider completeness unknown.${data?.omittedLibraries.length ? ` Partial results: ${data.omittedLibraries.map((item) => `${item.libraryId} (${item.reason})`).join("; ")}.` : ""}`
          : ""}
      </p>
      <p className="meta">
        Positions follow connections, not inferred communities. Node size: occurrences; line width:
        strength. Numbered nodes match the inspection table. Select a node for its links;
        unconnected nodes are listed only.
      </p>
      <details className="analysis-details">
        <summary>Inspect all retained nodes &amp; links</summary>
        <div id="network-data" className="network-inspection">
          <table className="analysis-table">
            <caption>Retained nodes</caption>
            <thead>
              <tr>
                <th>Figure</th>
                <th>Node</th>
                <th>Occurrences</th>
              </tr>
            </thead>
            <tbody>
              {graph?.items.map((node) => {
                const duplicates = node.qualifiedRef
                  ? [
                      ...new Set(
                        data?.attribution
                          .filter(
                            (item) =>
                              item.kind === "duplicate" &&
                              item.winnerQualifiedRef === node.qualifiedRef,
                          )
                          .map((item) => item.libraryId) ?? [],
                      ),
                    ]
                  : [];
                return (
                  <tr key={node.id}>
                    <td>
                      {positions.has(node.id)
                        ? shown!.items.findIndex((item) => item.id === node.id) + 1
                        : "Not plotted"}
                    </td>
                    <td>
                      {/* biome-ignore lint/a11y/useButtonType: the mockup button has no type attribute and sits outside a form (docs/design/mockups/library-bibliometrics.html) */}
                      <button className="rank-link" onClick={() => inspect(node.id)}>
                        {node.label}
                      </button>
                      {node.libraryId && (
                        <small>
                          {node.libraryId} · {node.qualifiedRef}
                          {duplicates.length ? ` · Also in ${duplicates.join(", ")}` : ""}
                        </small>
                      )}
                    </td>
                    <td>{node.weight}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <table className="analysis-table">
            <caption>Retained links</caption>
            <thead>
              <tr>
                <th>From</th>
                <th>To</th>
                <th>Strength</th>
              </tr>
            </thead>
            <tbody>
              {graph?.links.map((link, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: links carry no id and the list is rebuilt wholesale
                <tr key={index}>
                  <td>{labels.get(link.source) ?? link.source}</td>
                  <td>{labels.get(link.target) ?? link.target}</td>
                  <td>{link.weight.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {graph && !graph.links.length && <p>No retained links.</p>}
        </div>
      </details>
      <details className="analysis-details">
        <summary>Technical details</summary>
        <div id="network-technical">
          {graph && shown && (
            <dl className="network-facts">
              <dt>Threshold exclusions</dt>
              <dd>
                {graph.coverage.droppedItems} nodes / {graph.coverage.droppedLinks} links
              </dd>
              <dt>Display omissions</dt>
              <dd>
                {shown.omittedItems} nodes / {shown.omittedLinks} links; at most 20 nodes by
                occurrences before hiding isolates
              </dd>
              <dt>Sources without references</dt>
              <dd>{graph.coverage.sourcesWithoutReferences}</dd>
              <dt>Unresolved affiliations</dt>
              <dd>{graph.coverage.unresolvedAffiliations}</dd>
              <dt>Provider completeness</dt>
              <dd>Unknown. Stored references may be incomplete; missing is not zero.</dd>
              <dt>Counting</dt>
              <dd>
                {settings.counting === "full"
                  ? "Full: each observed pair contributes 1."
                  : "Fractional: pairs contribute 1/(n−1); citation 1/outdegree; coupling 1/(selected citing works−1)."}
              </dd>
              <dt>Provenance</dt>
              <dd>
                Calculated from held library records, not an authored interpretation. Full retained
                data is included in the JSON export.
              </dd>
            </dl>
          )}
        </div>
      </details>
    </Block>
  );
}
