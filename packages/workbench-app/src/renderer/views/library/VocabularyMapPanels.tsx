import { useMemo } from "react";
import { HREF } from "../../route";
import { Icon, type IconName } from "../../ui/Icon";
import { DocumentsList } from "./KeywordDock";
import { formsOf, pathOf } from "./taxonomy";
import type { VocabularyMapModel } from "./VocabularyMap";
import {
  hubId,
  type MapEdge,
  type MapHub,
  plural,
  rowResolver,
  themeHistory,
} from "./vocabulary-map";

/** A chip that selects a node on the map (the title of the Connection panel, the chips of the Theme panel). */
function SelectChip({
  id,
  name,
  icon,
  model,
}: {
  id: string;
  name: string;
  icon: IconName;
  model: VocabularyMapModel;
}) {
  return (
    <button
      className="chip"
      type="button"
      title={`Select ${name} on the map`}
      onClick={() => model.select(id)}
    >
      <Icon name={icon} />
      <span className="trunc">{name}</span>
    </button>
  );
}

function ThemeLink({ name }: { name: string }) {
  return (
    <a className="wikilink-text" href={HREF.taxonomy} title={`Open ${name} in Taxonomy`}>
      {name}
    </a>
  );
}

/**
 * The dock's Connection panel (vocabulary-map.html `#panel-connection`): a line selected on the map, said in one sentence,
 * why the two ends are linked and, for a co-occurrence line, the articles that relate them; for a theme line, what the
 * taxonomy's change log says. The articles list is the Keywords dock's own (DocumentsList).
 */
export function ConnectionPanel({ model, edge }: { model: VocabularyMapModel; edge: MapEdge }) {
  const resolve = useMemo(() => rowResolver(model.rows), [model.rows]);
  const co = edge.kind === "co";
  const includes = edge.kind === "includes";
  const hubOf = (id: string) => model.graph.hubs.find((hub) => hub.id === id);
  const theme = includes ? hubOf(edge.b) : edge.kind === "parent" ? hubOf(edge.b) : undefined;
  const child = edge.kind === "parent" ? hubOf(edge.a) : undefined;
  const subject = includes ? theme : child;
  const rows =
    subject === undefined
      ? []
      : themeHistory(
          model.history,
          { id: subject.themeId, label: subject.label },
          includes ? (entry) => resolve(entry) === edge.a : undefined,
        );
  const shared = co ? model.sharedSources(edge) : [];
  return (
    <>
      <div className="dock-head">
        <h2 className="kc-title" id="kc-title">
          <SelectChip
            id={edge.a}
            name={model.label(edge.a)}
            icon={co || includes ? "tag" : "list-tree"}
            model={model}
          />
          <span className="kc-mid" id="kc-mid" {...(co ? { "aria-hidden": true } : {})}>
            {co ? "—" : includes ? "is an include of theme" : "is a child of theme"}
          </span>
          <SelectChip
            id={edge.b}
            name={model.label(edge.b)}
            icon={co ? "tag" : "list-tree"}
            model={model}
          />
        </h2>
      </div>
      <div className="dock-scroll ref-scroll">
        <section className="ref-sec" aria-labelledby="kc-why-l">
          <h3 className="ref-label" id="kc-why-l">
            Why they are linked
          </h3>
          <ul className="sat-list" id="kc-why">
            {co && (
              <li>
                <Icon name="scatter" />
                <span>
                  Co-occur in <b className="tnum">{plural(edge.weight, "article", "articles")}</b>
                </span>
                <span className="kind">declared keywords</span>
              </li>
            )}
            {includes && (
              <li>
                <Icon name="list-tree" />
                <span>
                  Include of theme: <ThemeLink name={model.label(edge.b)} />
                </span>
                <span className="kind">its own Includes</span>
              </li>
            )}
            {edge.kind === "parent" && (
              <li>
                <Icon name="corner-down" />
                <span>
                  Parent theme: <ThemeLink name={model.label(edge.b)} />
                </span>
                <span className="kind">one level up</span>
              </li>
            )}
          </ul>
        </section>
        <section className="ref-sec" id="kc-docs-sec" aria-labelledby="kc-docs-l" hidden={!co}>
          <h3 className="ref-label" id="kc-docs-l">
            Articles that relate them{" "}
            <span className="count" id="kc-docs-count">
              {co ? shared.length : 0}
            </span>
          </h3>
          <DocumentsList
            sources={shared}
            listId="kc-docs"
            moreId="kc-docs-more"
            resetKey={edge.key}
            cite
          />
        </section>
        <section
          className="ref-sec"
          id="kc-hist-sec"
          aria-labelledby="kc-hist-l"
          hidden={rows.length === 0}
        >
          <h3 className="ref-label" id="kc-hist-l">
            {includes ? "Added to the theme" : "Theme history"}{" "}
            <span className="count" id="kc-hist-count">
              {rows.length}
            </span>
          </h3>
          <ul className="hist" id="kc-hist">
            {rows.map((row, at) => (
              <li key={`${row.time}\n${row.text}`}>
                <time>{row.time}</time>
                <span className={at === 0 ? "is-now" : undefined}>{row.text}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

const OFF_MAP = "Not on the map with the current filters";

/**
 * The dock's Theme panel (vocabulary-map.html `#panel-theme`): where a theme sits in the taxonomy, its own Includes
 * (never inherited) as chips that select the keyword on the map, and its child themes.
 */
export function ThemePanel({ model, hub }: { model: VocabularyMapModel; hub: MapHub }) {
  const theme = model.themes.find((item) => item.id === hub.themeId);
  const resolve = useMemo(() => rowResolver(model.rows), [model.rows]);
  if (theme === undefined) return null;
  const forms = formsOf(theme, "includes");
  const seen = new Set<string>();
  const chips = forms.flatMap((form) => {
    const rowId = resolve(form.entry);
    const key = rowId ?? form.entry;
    if (seen.has(key)) return [];
    seen.add(key);
    return [
      {
        key,
        name: rowId === undefined ? form.label : model.label(rowId),
        id: rowId,
        on: rowId !== undefined && hub.includes.includes(rowId),
      },
    ];
  });
  const kids = model.themes.filter((item) => !item.reserved && item.parentId === theme.id);
  return (
    <>
      <div className="dock-head">
        <h2 className="kt-title">
          <Icon name="list-tree" />
          <span id="kth-title" title={hub.label}>
            {hub.label}
          </span>
        </h2>
        <span className="chip">Theme</span>
      </div>
      <div className="dock-scroll ref-scroll">
        <section className="ref-sec kt-summary" aria-label="Summary">
          <dl className="kt-facts">
            <div>
              <dt>Path</dt>
              <dd id="kth-path">
                {pathOf(model.themes, theme.id)
                  .map((item) => item.label)
                  .join(" › ")}
              </dd>
            </div>
            <div>
              <dt>Definition</dt>
              <dd id="kth-def">{theme.definition}</dd>
            </div>
          </dl>
        </section>
        <section className="ref-sec" aria-labelledby="kth-inc-l">
          <h3 className="ref-label" id="kth-inc-l">
            Includes{" "}
            <span className="count" id="kth-inc-count">
              {chips.filter((chip) => chip.on).length} of {chips.length} in view
            </span>
          </h3>
          <ul className="th-chips" id="kth-includes">
            {chips.map((chip) => (
              <li key={chip.key}>
                <button
                  className="chip"
                  type="button"
                  {...(chip.on && chip.id !== undefined
                    ? { onClick: () => model.select(chip.id as string) }
                    : { disabled: true, "aria-disabled": true, title: OFF_MAP })}
                >
                  <Icon name="tag" />
                  <span className="trunc">{chip.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section className="ref-sec" aria-labelledby="kth-kids-l">
          <h3 className="ref-label" id="kth-kids-l">
            Child themes{" "}
            <span className="count" id="kth-kids-count">
              {kids.length}
            </span>
          </h3>
          <ul className="th-chips" id="kth-kids">
            {kids.length === 0 ? (
              <li>
                <span className="meta">No child themes.</span>
              </li>
            ) : (
              kids.map((kid) => {
                const on = model.graph.hubs.some((item) => item.id === hubId(kid.id));
                return (
                  <li key={kid.id}>
                    <button
                      className="chip"
                      type="button"
                      {...(on
                        ? { onClick: () => model.select(hubId(kid.id)) }
                        : { disabled: true, "aria-disabled": true, title: OFF_MAP })}
                    >
                      <Icon name="list-tree" />
                      <span className="trunc">{kid.label}</span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </section>
      </div>
      <div className="dock-foot">
        <a className="btn" href={HREF.taxonomy}>
          <Icon name="list-tree" />
          Open in Taxonomy
        </a>
      </div>
    </>
  );
}
