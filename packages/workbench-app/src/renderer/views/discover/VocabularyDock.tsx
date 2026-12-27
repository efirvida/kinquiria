import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useMemo, useState } from "react";
import { Icon } from "../../ui/Icon";
import { Segment } from "../../ui/Segment";
import { KIND_ICON } from "./Builder";
import { type Term, wordsOf } from "./query";
import type { SearchVocabulary } from "./useSearchVocabulary";
import { type TreeLine, vocabularyLines } from "./vocabulary-tree";

/** How many words in no theme are listed at once; the rest are found by their name. */
const LISTED = 300;

/** The person's vocabulary beside the search: what is ticked enters it as one concept, one each, or is left out. */
export function VocabularyDock({
  vocabulary,
  onTake,
}: {
  vocabulary: SearchVocabulary;
  onTake(terms: readonly Term[], how: "one" | "each" | "not"): void;
}) {
  const { t, i18n } = useLingui();
  const [typed, setTyped] = useState("");
  const [chosen, setChosen] = useState<"project" | "all">();
  const { themes, words } = vocabulary;
  // What the project uses, when it uses something; else everything there is.
  const used = words.some((word) => word.inProject) || themes.some((theme) => theme.inProject);
  const scope = chosen ?? (used ? "project" : "all");
  // The themes that have others below show them; what is below opens when it is asked for.
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set());
  const open = useMemo(() => {
    const ids = new Set(themes.filter(({ below }) => below.length > 0).map(({ id }) => id));
    for (const id of turned) if (!ids.delete(id)) ids.add(id);
    return ids;
  }, [themes, turned]);
  const lines = useMemo(
    () => vocabularyLines(themes, words, { project: scope === "project", typed, open }),
    [themes, words, scope, typed, open],
  );
  const [ticked, setTicked] = useState<ReadonlyMap<string, Term>>(new Map());
  const take = (how: "one" | "each" | "not") => {
    onTake([...ticked.values()], how);
    setTicked(new Map());
  };
  const count = ticked.size;
  const unlisted = lines.rest.length - LISTED;
  const row = ({ key, id, term, depth, open: shown }: TreeLine) => {
    const { name } = term;
    const held = wordsOf(term, term.kind === "theme" ? "none" : "concepts").length;
    return (
      <div className="vd-row" style={{ "--d": depth } as React.CSSProperties} key={key}>
        {shown === undefined ? (
          <span className="vd-tw" />
        ) : (
          <button
            className="vd-tw"
            type="button"
            aria-expanded={shown}
            aria-label={shown ? t`Fold ${name}` : t`Unfold ${name}`}
            onClick={() =>
              setTurned((now) => {
                const next = new Set(now);
                if (!next.delete(id)) next.add(id);
                return next;
              })
            }
          >
            <Icon name={shown ? "chevron-down" : "chevron-right"} size="sm" />
          </button>
        )}
        <label>
          <input
            type="checkbox"
            checked={ticked.has(id)}
            onChange={(event) => {
              const next = new Map(ticked);
              if (event.currentTarget.checked) next.set(id, term);
              else next.delete(id);
              setTicked(next);
            }}
          />
          <Icon name={KIND_ICON[term.kind] ?? "tag"} size="sm" />
          <span className="trunc">{name}</span>
        </label>
        <span className="meta">
          {term.kind === "theme"
            ? held.toLocaleString(i18n.locale)
            : held > 1 && t`${plural(held, { one: "# word", other: "# words" })}`}
        </span>
      </div>
    );
  };
  return (
    <aside className="dock" aria-label={t`Your vocabulary`} id="vdock">
      <div className="vd-head">
        <h2 className="sec-title">
          <Trans>Your vocabulary</Trans>
        </h2>
        <p className="meta">
          <Trans>Tick what you want to search and add it.</Trans>
        </p>
        <input
          className="input"
          type="search"
          id="vd-find"
          aria-label={t`Find in your vocabulary`}
          placeholder={t`Find a theme, term or keyword`}
          value={typed}
          onChange={(event) => setTyped(event.currentTarget.value)}
        />
        <Segment<"project" | "all">
          label={t`Which vocabulary`}
          values={[
            { value: "project", label: t`This project` },
            { value: "all", label: t`All libraries` },
          ]}
          value={scope}
          onChange={setChosen}
        />
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup is a div with role group */}
      <div
        className="vd-list"
        id="vd-list"
        role="group"
        aria-label={t`Themes, terms and keywords`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
        tabIndex={0}
      >
        {vocabulary.errors.map((error) => (
          <p className="meta" role="alert" key={error}>
            {error}
          </p>
        ))}
        {lines.themes.length > 0 && (
          <h3 className="section-label">
            <Trans>Themes</Trans>
          </h3>
        )}
        {lines.themes.map(row)}
        {lines.rest.length > 0 && (
          <h3 className="section-label">
            <Trans>In no theme</Trans>
          </h3>
        )}
        {lines.rest.slice(0, LISTED).map(row)}
        {unlisted > 0 && (
          <p className="meta">
            <Trans>{unlisted} more: find them by their name.</Trans>
          </p>
        )}
        {lines.themes.length + lines.rest.length === 0 && (
          <p className="meta">
            {vocabulary.loading ? (
              <Trans>Loading…</Trans>
            ) : typed.trim() === "" ? (
              <Trans>There is nothing here yet. You can still type it in the search.</Trans>
            ) : (
              <Trans>Nothing with that word. You can still type it in the search.</Trans>
            )}
          </p>
        )}
      </div>
      <div className="vd-foot" id="vd-foot">
        <p className="meta" role="status">
          {count === 0 ? <Trans>Nothing ticked</Trans> : <Trans>{count} ticked</Trans>}
        </p>
        <button
          className="btn btn-sm btn-primary"
          type="button"
          disabled={count === 0}
          onClick={() => take("one")}
        >
          {count > 1 ? <Trans>Add as one concept (or)</Trans> : <Trans>Add as a concept</Trans>}
        </button>
        {count > 1 && (
          <button className="btn btn-sm" type="button" onClick={() => take("each")}>
            <Trans>One concept each (and)</Trans>
          </button>
        )}
        <button
          className="btn btn-sm btn-ghost"
          type="button"
          disabled={count === 0}
          onClick={() => take("not")}
        >
          <Trans>Leave out</Trans>
        </button>
      </div>
    </aside>
  );
}
