import { Fragment, type RefObject, useMemo, useRef, useState } from "react";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { matchedVariants, suggestFor } from "../library/keyword-suggest";
import { Notice, Providers, Segment, Years } from "./controls";
import {
  type Expansion,
  expansionCounts,
  type SuggestionRow,
  suggestionsFor,
  type Term,
} from "./query";
import type { Build } from "./useBuild";

/** Highlight only operators outside quoted phrases; a label containing AND is still a label. */
function QueryCode({ text }: { text: string }) {
  return text.split(/("[^"]*"|\bAND\b|\bOR\b|\bNOT\b|[()])/).map((part, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: immutable token positions in generated text
    <Fragment key={index}>
      {/^(AND|OR|NOT)$/.test(part) ? (
        <span className="op">{part}</span>
      ) : /^[()]$/.test(part) ? (
        <span className="opt">{part}</span>
      ) : (
        part
      )}
    </Fragment>
  ));
}

const MATCHER = { suggestFor, matchedVariants };
const FIELD_PREFIX: Partial<Record<Term["kind"], string>> = {
  title: "title:",
  abstract: "abstract:",
  author: "author:",
};

/**
 * The one field that adds terms (discover.html #add-term): free text as typed, or a suggestion of a kind. Choosing is
 * never required: Enter with nothing chosen adds the text as a free term.
 */
function TermField({
  build,
  inputRef,
}: {
  build: Build;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const found = useMemo(
    () => suggestionsFor(build.candidates, text, MATCHER),
    [build.candidates, text],
  );
  const rows: SuggestionRow[] = found.groups.flatMap((g) => g.rows);
  const shown = open && rows.length > 0;
  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const choose = (term: Term) => {
    build.add(term);
    setText("");
    close();
    inputRef.current?.focus();
  };
  const notes = [
    found.more > 0 ? `${found.more} more. Keep typing to narrow them.` : "",
    ...(text.trim() ? build.unavailableKinds : []),
  ]
    .filter(Boolean)
    .join(" ");
  let index = -1;
  return (
    <div className="qb-field">
      <div className="qb-actions">
        <label className="field-label" htmlFor="add-term">
          Add a term
        </label>
        <span className="meta" id="add-target" role="status">
          {build.target === undefined ? "to a new group" : `to group ${build.target + 1}`}
        </span>
        <span className="grow" />
        <button
          className="btn btn-sm"
          type="button"
          id="add-group"
          onClick={() => {
            build.setTarget(undefined);
            inputRef.current?.focus();
          }}
        >
          <Icon name="plus" />
          Add group
        </button>
      </div>
      <div className="menu-anchor">
        <input
          ref={inputRef}
          className="input"
          id="add-term"
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls="add-list"
          aria-describedby="add-hint"
          {...(shown && active >= 0 ? { "aria-activedescendant": `add-opt-${active}` } : {})}
          autoComplete="off"
          placeholder="Type text, or search keywords, themes, authors"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onBlur={close}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              if (shown) {
                close();
                e.stopPropagation();
              }
              return;
            }
            if (e.key === "Enter") {
              e.preventDefault();
              const chosen = shown ? rows[active] : undefined;
              if (chosen) choose(chosen.term);
              else if (text.trim()) choose({ name: text.trim(), kind: "free" });
              return;
            }
            if (!shown) {
              if (e.key === "ArrowDown" && text.trim()) setOpen(true);
              return;
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((active + 1) % rows.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive(active <= 0 ? rows.length - 1 : active - 1);
            } else if (e.key === "Tab") close();
          }}
        />
        <div className="menu" id="add-menu" style={{ left: 0, right: 0 }} hidden={!shown}>
          <div id="add-list" role="listbox" aria-label="Suggestions">
            {found.groups.map((group) => (
              // biome-ignore lint/a11y/useSemanticElements: a listbox group is a div group
              <div role="group" aria-label={group.heading} key={group.heading}>
                <div className="menu-head" aria-hidden="true">
                  {group.heading}
                </div>
                {group.rows.map((row) => {
                  index += 1;
                  const at = index;
                  return (
                    // biome-ignore lint/a11y/useFocusableInteractive: options are reached through aria-activedescendant on the combobox
                    // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard path is the combobox's ArrowUp/ArrowDown and Enter
                    <div
                      key={`${row.kind}:${row.label}`}
                      className="menu-item"
                      role="option"
                      id={`add-opt-${at}`}
                      aria-selected={at === active}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => choose(row.term)}
                    >
                      {row.icon && <Icon name={row.icon as never} />}
                      <span>{row.label}</span>
                      {row.variants.length > 0 && (
                        <span className="meta">· {row.variants.join(", ")}</span>
                      )}
                      {row.keywords !== undefined && (
                        <span className="meta">· {row.keywords} keywords</span>
                      )}
                      <span className="tag">{row.chip}</span>
                      {row.count !== undefined && <span className="hint tnum">{row.count}</span>}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="menu-note" id="add-more" hidden={!notes}>
            {notes}
          </p>
        </div>
      </div>
      <p className="meta" id="add-hint">
        Enter adds what you typed as a free term. Choose a suggestion to add a keyword, a theme or
        an author instead.
      </p>
    </div>
  );
}

export function BuildMode({ build, onBack }: { build: Build; onBack(): void }) {
  const input = useRef<HTMLInputElement>(null);
  const count = build.groups.flatMap((g) => g.terms).length;
  const { concepts, labels } = expansionCounts(build.groups, build.expansion);
  const firstToSearch = build.groups.findIndex((g) => !g.not);
  return (
    <>
      {build.loaded && (
        <div className="loaded" id="loaded" role="status">
          <Icon name="sparkle" />
          <span className="grow">
            <b>
              Loaded from the agent's plan · query {build.loaded.n} of {build.loaded.total}
            </b>{" "}
            · edit and run it yourself
          </span>
          <button className="btn btn-sm btn-ghost" type="button" onClick={onBack}>
            Back to the plan
          </button>
          <button className="btn btn-sm btn-ghost" type="button" onClick={build.discard}>
            Discard
          </button>
        </div>
      )}
      <section className="dq" id="builder" aria-label="Search built from the vocabulary">
        <div className="dq-col">
          <div>
            <div className="ref-label">
              <h3>Concepts and logic</h3>
              <span className="count" id="qb-count">
                {count} {concepts === count ? "concepts" : "terms"}
              </span>
            </div>
            <p className="dq-hint" id="qb-help">
              Terms in a group are alternatives (OR). Groups are required together (AND): click the
              AND between two groups to make it OR.
            </p>
            <div className="qb" id="qb">
              {build.groups.map((group, row) => (
                <div
                  className={`qb-row${group.not ? " is-not" : ""}${build.target === row ? " is-target" : ""}`}
                  // biome-ignore lint/suspicious/noArrayIndexKey: stateless generated rows; duplicate terms are legal
                  key={`${row}:${group.terms.map((t) => t.name).join("|")}`}
                  data-row={row}
                >
                  {group.not ? (
                    <span className="qb-op is-not">NOT</span>
                  ) : row === firstToSearch ? (
                    <span className="qb-op" />
                  ) : (
                    <button
                      className="qb-op qb-join"
                      type="button"
                      aria-label={`Group ${row + 1} is joined to the group before by ${group.join}. Switch to ${group.join === "AND" ? "OR" : "AND"}`}
                      title="Switch between AND and OR"
                      onClick={() => build.flip(row)}
                    >
                      {group.join}
                      <Icon name="shuffle" />
                    </button>
                  )}
                  {/* biome-ignore lint/a11y/useSemanticElements: the mockup's group is a div group */}
                  <div
                    className="qb-group"
                    role="group"
                    aria-label={`${group.not ? "Left out: group " : "Group "}${row + 1}`}
                  >
                    {group.terms.map((term, index) => {
                      const shownLabels =
                        term.kind === "theme"
                          ? (term.members ?? [])
                          : (term.labels ?? []).filter((l) => l !== term.name);
                      return (
                        // biome-ignore lint/suspicious/noArrayIndexKey: stateless chips can contain the same label more than once
                        <Fragment key={`${index}:${term.name}`}>
                          {index > 0 && (
                            // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup specifies this OR label verbatim
                            <span className="qb-or" aria-label="or">
                              OR
                            </span>
                          )}
                          <span
                            className={`cc${["free", "title", "abstract"].includes(term.kind) ? " is-free" : ""}`}
                            title={
                              term.kind === "free"
                                ? "A free term: not a concept of the vocabulary"
                                : term.kind === "theme"
                                  ? "A theme: it searches its keywords"
                                  : undefined
                            }
                          >
                            <span className="cc-name">
                              {FIELD_PREFIX[term.kind] ?? ""}
                              {term.name}
                            </span>
                            {!!shownLabels.length &&
                              (term.kind === "theme" || build.expansion === "concepts") && (
                                <span
                                  className="cc-labels"
                                  title={`${term.kind === "theme" ? "Keywords of the theme" : "Labels used"}: ${shownLabels.join(" · ")}`}
                                >
                                  {shownLabels.join(" · ")}
                                </span>
                              )}
                            <button
                              className="cc-not"
                              type="button"
                              aria-pressed={group.not}
                              aria-label={`Leave out works with ${term.name} (NOT)`}
                              title={
                                group.not
                                  ? "Put it back as a term to search"
                                  : "Leave out the works that have this term"
                              }
                              onClick={() => build.toggleLeaveOut(row, index)}
                            >
                              NOT
                            </button>
                            <button
                              className="btn btn-ghost btn-icon btn-sm"
                              type="button"
                              aria-label={`Remove ${term.name} from the query`}
                              title="Remove"
                              onClick={() => build.remove(row, index)}
                            >
                              <Icon name="x" />
                            </button>
                          </span>
                        </Fragment>
                      );
                    })}
                    {!group.not && (
                      <button
                        className="btn btn-sm btn-ghost qb-addterm"
                        type="button"
                        aria-label={`Add term to this group: group ${row + 1}`}
                        onClick={() => {
                          build.setTarget(row);
                          input.current?.focus();
                        }}
                      >
                        <Icon name="plus" />
                        Add term to this group
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="qb-empty" id="qb-empty" hidden={build.groups.length > 0}>
              <b>Start with one word or phrase.</b> Type it in “Add a term”, or pick a keyword, a
              theme or an author from the suggestions. Example: type <code>cohesive zone</code> and
              press Enter, choose <b>Add group</b>, type <code>fatigue</code> and press Enter: the
              query reads <code>"cohesive zone" AND fatigue</code>.
            </div>
            <TermField build={build} inputRef={input} />
          </div>
          <Notice error={build.error} />
        </div>
        <div className="dq-col">
          <div>
            <div className="ref-label">
              <h3>Typed query</h3>
              <button
                className="btn btn-ghost btn-icon btn-sm"
                type="button"
                aria-label="Copy the typed query"
                title="Copy the typed query"
                onClick={() => void copyText(build.text)}
              >
                <Icon name="copy" />
              </button>
            </div>
            {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: retain the mockup's labelled generated pre block */}
            <pre className="qcode" id="qcode" aria-label="Generated typed query">
              <QueryCode text={build.text} />
              {build.text ? "\n" : ""}
              <span className="opt">
                in: title, abstract · years: {build.yearFrom}–{build.yearTo}
              </span>
            </pre>
          </div>
          <div>
            <div className="dq-line">
              <span className="field-label">Expansion</span>
              <Segment<Expansion>
                label="Expansion"
                values={[
                  { value: "none", label: "none" },
                  { value: "normal-form", label: "normal-form" },
                  { value: "concepts", label: "concepts" },
                ]}
                value={build.expansion}
                onChange={build.setExpansion}
              />
            </div>
            <p className="dq-hint" id="exp-hint">
              Declared with the query and recorded with the results: {concepts} concepts → {labels}{" "}
              labels. {build.pending} pending proposals are not used.
            </p>
          </div>
          <Providers providers={build.providers} selected={build.selected} toggle={build.toggle} />
          <div className="dq-line">
            <Years
              prefix="y"
              from={build.yearFrom}
              to={build.yearTo}
              onFrom={build.setYearFrom}
              onTo={build.setYearTo}
            />
            <span className="grow" />
            <button
              className="btn btn-primary"
              type="button"
              disabled={!build.canSearch}
              aria-busy={build.search.state === "running"}
              onClick={() => void build.run()}
            >
              <Icon name="search" />
              {build.search.state === "running" ? "Searching…" : "Run search"}
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
