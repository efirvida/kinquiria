import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { goBuild, HREF, resultsHref } from "../../route";
import { Failure } from "../../ui/Failure";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { MenuButton } from "../../ui/Menu";
import { Tabs } from "../../ui/Tabs";
import { buildTermOf } from "./KeywordDetails";
import { rowOfEntry } from "./keyword-group-list";
import { type Taxonomy, ThemeDialogs } from "./Taxonomy";
import type { AssignmentRow } from "./taxonomy-editor";
import { ThemeReferences, themeBuildTerm, useAssignments } from "./theme-parts";
import type { TaxonomyView, ThemeView } from "./theme-tree";
import type { Vocabulary } from "./useVocabulary";
import { EmptyList } from "./vocabulary-ui";

type Part = "references" | "coverage";
const YEARS_SHOWN = 12;
/** A work that this many references of a theme cite is one the library may miss. */
const OFTEN = 3;
/** A keyword of a theme with this many references, or less, is said to have few. */
const FEW = 3;

/** taxonomy-theme.html: one theme, with its references and what the library has about it. */
export function ThemePage({
  themeId,
  state,
  vocabulary,
  onMap,
  onFullTexts,
}: {
  themeId: string | undefined;
  state: Pick<Taxonomy, "view" | "error" | "readOnly">;
  vocabulary: Vocabulary;
  onMap(theme: ThemeView): void;
  /** Opens the dialog that looks for the full texts a library misses. */
  onFullTexts(): void;
}) {
  const { t } = useLingui();
  const { view, readOnly } = state;
  const theme = view?.themes.find((item) => item.id === themeId && !item.reserved);
  const held = useAssignments(view?.libraryId, theme?.id);
  const [part, setPart] = useState<Part>("references");
  const [dialog, setDialog] = useState<"edit" | "add" | "look">();
  const back = (
    <a
      className="btn btn-ghost btn-icon btn-sm"
      href={HREF.taxonomy}
      aria-label={t`Back to the themes`}
      title={t`Back to the themes`}
    >
      <Icon name="arrow-left" />
    </a>
  );
  if (view === undefined || theme === undefined)
    return (
      <>
        <div className="tp-head">
          {back}
          <h1 className="trunc" id="tp-title">
            <Trans>Theme</Trans>
          </h1>
        </div>
        {state.error !== undefined ? (
          <Failure>{state.error}</Failure>
        ) : view === undefined ? (
          <p className="vt-empty" role="status">
            <Trans>Loading themes…</Trans>
          </p>
        ) : (
          <EmptyList>
            <Trans>This theme does not exist any more.</Trans>
          </EmptyList>
        )}
      </>
    );
  const parent = view.themes.find((item) => item.id === theme.parentId);
  const rows = held?.assignments ?? [];
  const { confirmed, proposed } = theme.counts;
  const refs = new Set(rows.map((row) => row.sourceRef));
  const sources = vocabulary.sources?.filter((source) => refs.has(source.qualifiedRef));
  const withText = sources?.filter((source) => source.attachments.length > 0).length;
  return (
    <>
      <div className="tp-head">
        {back}
        <h1 className="trunc" id="tp-title">
          {theme.label}
        </h1>
        {parent !== undefined && (
          <span className="meta trunc">
            <Trans>in {parent.label}</Trans>
          </span>
        )}
        <span className="grow" />
        <MenuButton
          commands={t`This theme`}
          id="tp-more"
          label={t`More about this theme`}
          rows={() => [
            {
              label: t`Add references…`,
              icon: "book-open",
              run: () => setDialog("add"),
              reason: readOnly,
            },
            {
              label: t`Edit theme…`,
              icon: "pencil",
              run: () => setDialog("edit"),
              reason: readOnly,
            },
            "-",
            {
              label: t`Search literature with it…`,
              icon: "search",
              run: () => goBuild([themeBuildTerm(theme, view.themes, vocabulary)]),
            },
            {
              label: t`Look for open problems…`,
              icon: "sparkle",
              agent: true,
              run: () => setDialog("look"),
            },
            { label: t`Show on the map`, icon: "scatter", run: () => onMap(theme) },
          ]}
        />
      </div>
      <Tabs<Part>
        prefix="theme"
        label={t`Parts of the theme`}
        tabs={[
          {
            id: "references",
            label: t`References`,
            count: confirmed + proposed,
            plainCount: true,
          },
          { id: "coverage", label: t`Coverage` },
        ]}
        selected={part}
        onSelect={setPart}
      />
      <div
        className="tp-panel"
        role="tabpanel"
        id="panel-theme-references"
        aria-labelledby="tab-theme-references"
        hidden={part !== "references"}
      >
        <div className="tp-scroll" id="tp-refs">
          <h2 className="cov-h">
            <Trans>To confirm</Trans>
          </h2>
          {held !== undefined && (
            <>
              <ThemeReferences
                theme={theme}
                view={view}
                rows={rows}
                state="proposed"
                readOnly={readOnly}
              />
              <Fold label={t`Confirmed`} end={<span className="meta tnum">{confirmed}</span>}>
                <ThemeReferences
                  theme={theme}
                  view={view}
                  rows={rows}
                  state="confirmed"
                  readOnly={readOnly}
                />
              </Fold>
            </>
          )}
        </div>
        <p className="foot-denom" id="rf-denom" role="status">
          <span>
            <Trans>
              <b>{confirmed}</b> confirmed · <b>{proposed}</b> to confirm
            </Trans>
            {withText !== undefined && (
              <>
                {" · "}
                <Trans>{withText} with full text</Trans>
              </>
            )}
          </span>
        </p>
      </div>
      <div
        className="tp-panel"
        role="tabpanel"
        id="panel-theme-coverage"
        aria-labelledby="tab-theme-coverage"
        hidden={part !== "coverage"}
      >
        <div className="tp-scroll" id="tp-cov">
          <Coverage
            theme={theme}
            view={view}
            vocabulary={vocabulary}
            rows={rows}
            withText={withText}
            onFullTexts={onFullTexts}
          />
        </div>
        <p className="foot-denom">
          <span>
            <Trans>About this library, not about the field.</Trans>
          </span>
        </p>
      </div>
      <ThemeDialogs
        dialog={dialog}
        theme={theme}
        view={view}
        vocabulary={vocabulary}
        rows={rows}
        onClose={() => setDialog(undefined)}
      />
    </>
  );
}

/** How the references of the theme spread over the years, and what the library misses about it. */
function Coverage({
  theme,
  view,
  vocabulary,
  rows,
  withText,
  onFullTexts,
}: {
  theme: ThemeView;
  view: TaxonomyView;
  vocabulary: Vocabulary;
  rows: readonly AssignmentRow[];
  withText: number | undefined;
  onFullTexts(): void;
}) {
  const { t } = useLingui();
  const dated = rows.flatMap((row) => (row.year === undefined ? [] : [row.year]));
  const last = new Date().getFullYear();
  const newest = dated.length === 0 ? undefined : Math.max(...dated);
  const oldest = dated.length === 0 ? last : Math.min(...dated);
  const from = Math.max(Math.min(oldest, last), last - YEARS_SHOWN + 1);
  const years = Array.from({ length: last - from + 1 }, (_, at) => from + at);
  const count = (year: number) => dated.filter((item) => item === year).length;
  const earlier = dated.filter((year) => year < from).length;
  const top = Math.max(1, ...years.map(count));
  const search = () => goBuild([themeBuildTerm(theme, view.themes, vocabulary)]);
  const missingText = withText === undefined ? 0 : rows.length - withText;
  const gap = newest !== undefined && newest < last ? newest + 1 : undefined;
  const outside = useRequest(
    "discover.citedOutside",
    rows.length === 0 || view.libraryId === undefined
      ? null
      : {
          libraryId: view.libraryId,
          refs: rows.map((row) => row.sourceRef),
          atLeast: OFTEN,
        },
  ).data;
  // The one of its own keywords with the fewest references, when they are few; not before the references are read.
  const [thin] = (vocabulary.index === undefined ? [] : theme.includeForms)
    .map(({ entry, label }) => {
      const row = rowOfEntry(vocabulary.rows, entry);
      return { row, label: row?.label ?? label, count: row?.sources.size ?? 0 };
    })
    .filter(({ count }) => count <= FEW)
    .sort((a, b) => a.count - b.count);
  const about = thin?.label ?? "";
  const nothing = gap === undefined && missingText === 0 && !outside?.works && thin === undefined;
  if (rows.length === 0)
    return (
      <p className="ref-line">
        <Trans>None yet.</Trans>
      </p>
    );
  return (
    <>
      <h2 className="cov-h">
        <Trans>References by year</Trans>
      </h2>
      <ul className="cov-chart" aria-label={t`References by year`}>
        {years.map((year) => {
          const n = count(year);
          return (
            <li className={n === 0 ? "is-none" : ""} key={year}>
              <span className="n">{n}</span>
              <span className="b" style={{ height: n === 0 ? 2 : (n / top) * 66 }} />
              <span>{year}</span>
            </li>
          );
        })}
      </ul>
      {earlier > 0 && (
        <p className="meta">
          {t`${plural(earlier, { one: "# more is older", other: "# more are older" })}`}
        </p>
      )}
      <h2 className="cov-h">
        <Trans>What is missing</Trans>
      </h2>
      {nothing ? (
        <p className="ref-line">
          <Trans>Nothing that this library can tell.</Trans>
        </p>
      ) : (
        <ul className="cov-list" id="cov-list">
          {gap !== undefined && (
            <li>
              <Icon name="calendar" />
              <div className="txt">
                <b>
                  {gap === last ? (
                    <Trans>No reference from {String(last)}</Trans>
                  ) : (
                    <Trans>
                      No reference from {String(gap)} to {String(last)}
                    </Trans>
                  )}
                </b>
                <span className="meta">
                  <Trans>The newest one is from {String(newest)}.</Trans>
                </span>
              </div>
              <button className="btn btn-sm" type="button" onClick={search}>
                <Trans>Search literature…</Trans>
              </button>
            </li>
          )}
          {missingText > 0 && (
            <li>
              <Icon name="file" />
              <div className="txt">
                <b>
                  <Trans>
                    {missingText} of {rows.length} have no full text
                  </Trans>
                </b>
                <span className="meta">
                  <Trans>The agent reads only their abstract.</Trans>
                </span>
              </div>
              <button className="btn btn-sm" type="button" id="cov-text" onClick={onFullTexts}>
                <Trans>Get full texts</Trans>
              </button>
            </li>
          )}
          {outside?.expansionId !== undefined && outside.works > 0 && (
            <li>
              <Icon name="link" />
              <div className="txt">
                <b>
                  {t`${plural(outside.works, { one: "# work is cited here but is not in the library", other: "# works are cited here but are not in the library" })}`}
                </b>
                <span className="meta">
                  <Trans>Each one is cited by three or more of these references.</Trans>
                </span>
              </div>
              <a
                className="btn btn-sm"
                href={resultsHref({ kind: "expansion", id: outside.expansionId })}
              >
                <Trans>See them</Trans>
              </a>
            </li>
          )}
          {thin !== undefined && (
            <li>
              <Icon name="tag" />
              <div className="txt">
                <b>
                  {thin.count === 0 ? (
                    <Trans>No reference about {about}</Trans>
                  ) : (
                    t`${plural(thin.count, { one: `Only # reference about ${about}`, other: `Only # references about ${about}` })}`
                  )}
                </b>
                <span className="meta">
                  <Trans>It is one of the keywords of this theme.</Trans>
                </span>
              </div>
              <button
                className="btn btn-sm"
                type="button"
                onClick={() =>
                  goBuild([
                    thin.row === undefined
                      ? { name: thin.label, kind: "keyword" }
                      : buildTermOf(thin.row),
                  ])
                }
              >
                <Trans>Search literature…</Trans>
              </button>
            </li>
          )}
        </ul>
      )}
    </>
  );
}
