/** Details of the vocabulary map (vocabulary-map.js): a keyword, a theme, or why two things are linked. */
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useMemo } from "react";
import { themeHref } from "../../route";
import { Fold } from "../../ui/Fold";
import { Icon, type IconName } from "../../ui/Icon";
import { DocumentsList, KeywordDetails } from "./KeywordDetails";
import type { KeywordListRow } from "./keyword-group-list";
import { ChangeList } from "./theme-parts";
import { formsOf } from "./theme-tree";
import type { VocabularyMapModel } from "./VocabularyMap";
import {
  hubId,
  type MapEdge,
  type MapHub,
  neighbours,
  rowResolver,
  themeChanges,
} from "./vocabulary-map";

/** How many keywords "Appears together with" lists. */
const TOP = 5;

interface End {
  readonly key: string;
  readonly name: string;
  readonly theme?: boolean;
  /** Its node; absent when the filters keep it off the map. */
  readonly id?: string | undefined;
}

/** What a line joins or a theme holds: each one selects itself on the map. */
function Ends({ ends, model }: { ends: readonly End[]; model: VocabularyMapModel }) {
  const { t } = useLingui();
  return (
    <ul className="kt-list">
      {ends.map(({ key, name, theme, id }) => (
        <li key={key}>
          <button
            className="th-kw-open"
            type="button"
            disabled={id === undefined}
            title={id === undefined ? t`Not on the map with these filters` : undefined}
            onClick={() => id !== undefined && model.select(id)}
          >
            <Icon name={theme ? "list-tree" : "tag"} />
            <span>{name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What it is, its title and one line of facts. */
function Head({
  icon,
  kind,
  title,
  facts,
  children,
}: {
  icon: IconName;
  kind: string;
  title: string;
  facts: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="ref-sec" aria-labelledby="km-title">
      <div className="ref-kind">
        <span className="chip">
          <Icon name={icon} />
          {kind}
        </span>
      </div>
      <h2 className="ref-title" id="km-title">
        {title}
      </h2>
      <p className="kt-line">{facts}</p>
      {children}
    </section>
  );
}

const count = (n: ReactNode) => <span className="meta tnum">{n}</span>;

function Connection({ model, edge }: { model: VocabularyMapModel; edge: MapEdge }) {
  const { t } = useLingui();
  const resolve = useMemo(() => rowResolver(model.vocabulary.rows), [model.vocabulary.rows]);
  const a = model.label(edge.a);
  const b = model.label(edge.b);
  const kind = t`Connection`;
  if (edge.kind === "co")
    return (
      <>
        <Head
          icon="link"
          kind={kind}
          title={t`${a} and ${b}`}
          facts={
            <>
              <span>
                {t`${plural(edge.weight, { one: "# reference has both", other: "# references have both" })}`}
              </span>
              <span>
                {edge.inferred ? (
                  <Trans>with keywords the agent suggested</Trans>
                ) : (
                  <Trans>with keywords their authors printed</Trans>
                )}
              </span>
            </>
          }
        />
        <Fold label={t`References`} end={count(edge.weight)} opened>
          <DocumentsList
            sources={model.sharedSources(edge)}
            listId="kc-docs"
            moreId="kc-docs-more"
            resetKey={edge.key}
            cite
          />
        </Fold>
        <Fold label={t`Keywords`} end={count(2)}>
          <Ends
            model={model}
            ends={[
              { key: edge.a, id: edge.a, name: a },
              { key: edge.b, id: edge.b, name: b },
            ]}
          />
        </Fold>
      </>
    );
  const includes = edge.kind === "includes";
  const themeId = model.graph.hubs.find((hub) => hub.id === (includes ? edge.b : edge.a))?.themeId;
  const changes =
    themeId === undefined
      ? []
      : themeChanges(
          model.history,
          themeId,
          includes ? (entry) => resolve(entry) === edge.a : undefined,
        );
  return (
    <>
      <Head
        icon="link"
        kind={kind}
        title={includes ? t`${a} in ${b}` : t`${a} under ${b}`}
        facts={
          includes ? (
            <Trans>The theme includes this keyword.</Trans>
          ) : (
            <Trans>One theme is part of the other.</Trans>
          )
        }
      />
      <Fold label={includes ? t`Keyword and theme` : t`Themes`} end={count(2)} opened>
        <Ends
          model={model}
          ends={[
            { key: edge.a, id: edge.a, name: a, theme: !includes },
            { key: edge.b, id: edge.b, name: b, theme: true },
          ]}
        />
      </Fold>
      {changes.length > 0 && (
        <Fold label={t`History`} end={count(changes.length)}>
          <ChangeList changes={changes} themes={model.themes} named />
        </Fold>
      )}
    </>
  );
}

function Theme({
  model,
  hub,
  libraryId,
}: {
  model: VocabularyMapModel;
  hub: MapHub;
  libraryId: string | undefined;
}) {
  const { t } = useLingui();
  const rows = model.vocabulary.rows;
  const resolve = useMemo(() => rowResolver(rows), [rows]);
  const theme = model.themes.find((item) => item.id === hub.themeId);
  if (theme === undefined) return null;
  const parent = model.themes.find((item) => item.id === theme.parentId);
  // A theme can name a preferred term and one of its variants: they are one keyword here.
  const entries = new Map<string, End>();
  for (const form of formsOf(theme, "includes")) {
    const row = resolve(form.entry);
    const key = row ?? form.entry;
    entries.set(key, {
      key,
      name: row === undefined ? form.label : model.label(row),
      id: row !== undefined && hub.includes.includes(row) ? row : undefined,
    });
  }
  const below = model.themes.filter((item) => !item.reserved && item.parentId === theme.id);
  return (
    <>
      <Head
        icon="list-tree"
        kind={t`Theme`}
        title={theme.label}
        facts={parent === undefined ? <Trans>Top level</Trans> : <Trans>in {parent.label}</Trans>}
      >
        <p className="ref-line">{theme.definition}</p>
        {libraryId !== undefined && (
          <div className="ref-actions">
            <a className="btn btn-primary" href={themeHref(libraryId, theme.id)}>
              <Icon name="list-tree" />
              <Trans>Open theme</Trans>
            </a>
          </div>
        )}
      </Head>
      <Fold
        label={t`Keywords`}
        end={count(t`${hub.includes.length} of ${entries.size} on the map`)}
        opened
      >
        <Ends model={model} ends={[...entries.values()]} />
      </Fold>
      {below.length > 0 && (
        <Fold label={t`Themes below`} end={count(below.length)}>
          <Ends
            model={model}
            ends={below.map((item) => ({
              key: item.id,
              name: item.label,
              theme: true,
              id: model.graph.hubs.some((shown) => shown.id === hubId(item.id))
                ? hubId(item.id)
                : undefined,
            }))}
          />
        </Fold>
      )}
    </>
  );
}

/** The keywords that share the most references with the one selected. */
function Together({ model, row }: { model: VocabularyMapModel; row: KeywordListRow }) {
  const { t } = useLingui();
  const near = neighbours(model.graph.allowed, row.id);
  const top = near.slice(0, TOP);
  const { min } = model;
  return (
    <Fold
      label={t`Appears together with`}
      end={count(near.length > TOP ? t`${TOP} of ${near.length}` : near.length)}
      opened
    >
      {near.length === 0 ? (
        <p className="ref-line">
          {t`${plural(min, { one: "No keyword shares # reference with it.", other: "No keyword shares # references with it." })}`}
        </p>
      ) : (
        <>
          <ul className="co-list">
            {top.map(({ id, weight }) => (
              <li key={id}>
                {model.graph.nodes.some((node) => node.id === id) ? (
                  <button className="wikilink-text" type="button" onClick={() => model.select(id)}>
                    {model.label(id)}
                  </button>
                ) : (
                  // The map had no room for it: there is nothing to go to.
                  <span>{model.label(id)}</span>
                )}
                <span className="bar" aria-hidden="true">
                  <span
                    style={{ width: `${Math.round((weight / (top[0]?.weight ?? 1)) * 100)}%` }}
                  />
                </span>
                <span className="n">{weight}</span>
              </li>
            ))}
          </ul>
          <p className="ref-line">
            {model.suggested
              ? t`Shared references, at least ${min}. Suggested keywords count too.`
              : t`Shared references, at least ${min}. Suggested keywords do not count.`}
          </p>
        </>
      )}
    </Fold>
  );
}

export function VocabularyMapDetails({
  model,
  libraryId,
  onShow,
}: {
  model: VocabularyMapModel;
  /** The library of the themes. */
  libraryId: string | undefined;
  onShow(page: "keywords" | "map", row: KeywordListRow): void;
}) {
  const { edge, selectedHub, selected } = model;
  if (edge !== undefined)
    return (
      <div id="km-item">
        <div className="dock-scroll ref-scroll" key={edge.key}>
          <Connection model={model} edge={edge.edge} />
        </div>
      </div>
    );
  if (selectedHub !== undefined)
    return (
      <div id="km-item">
        <div className="dock-scroll ref-scroll" key={selectedHub.id}>
          <Theme model={model} hub={selectedHub} libraryId={libraryId} />
        </div>
      </div>
    );
  if (selected !== undefined)
    return (
      <KeywordDetails
        vocabulary={model.vocabulary}
        row={selected}
        page="map"
        onShow={onShow}
        extra={<Together model={model} row={selected} />}
      />
    );
  return (
    <div className="vt-empty" id="km-none">
      <p>
        <Trans>Select a keyword, a theme or a line to see what is behind it.</Trans>
      </p>
    </div>
  );
}
