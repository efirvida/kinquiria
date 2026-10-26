import { Fragment, useState } from "react";
import { copyText } from "../../ui/clipboard";
import { Icon } from "../../ui/Icon";
import { Notice, Providers, Segment, usePopover, Years } from "./controls";
import type { Expansion } from "./query";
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

export function BuildMode({ build, onBack }: { build: Build; onBack(): void }) {
  const menu = usePopover();
  const [free, setFree] = useState("");
  const count = build.groups.flatMap((g) => g.terms).length;
  const concepts = build.groups.flatMap((g) => g.terms).filter((t) => t.conceptId).length;
  const labels = build.groups
    .flatMap((g) => g.terms)
    .reduce(
      (sum, t) =>
        sum + (build.expansion === "concepts" ? new Set([t.name, ...(t.labels ?? [])]).size : 1),
      0,
    );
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
            <label className="field-label" htmlFor="rq-q">
              Research question
            </label>
            <textarea
              className="textarea"
              id="rq-q"
              rows={2}
              value={build.question}
              onChange={(e) => build.setQuestion(e.target.value)}
            />
          </div>
          <div>
            <div className="ref-label">
              <h3>Concepts and logic</h3>
              <span className="count">
                {count} {concepts === count ? "concepts" : "terms"}
              </span>
              <div className="concept-menu" ref={menu.root}>
                <button
                  className="btn btn-sm btn-ghost"
                  type="button"
                  ref={menu.button}
                  aria-haspopup="true"
                  aria-expanded={menu.open}
                  aria-controls="concept-pop"
                  onClick={() => menu.setOpen(!menu.open)}
                >
                  <Icon name="plus" />
                  Add concept
                </button>
                {/* biome-ignore lint/a11y/useSemanticElements: the mockup's popover pattern is a div group */}
                <div
                  className="pop"
                  id="concept-pop"
                  role="group"
                  aria-label="Add concept"
                  hidden={!menu.open}
                >
                  {build.concepts.map((term) => (
                    <button
                      className="menu-item"
                      type="button"
                      key={term.conceptId}
                      onClick={() => {
                        build.add(term);
                        menu.setOpen(false);
                        menu.button.current?.focus();
                      }}
                    >
                      {term.name}
                    </button>
                  ))}
                  <label className="field-label" htmlFor="free-term">
                    Free term
                  </label>
                  <input
                    className="input"
                    id="free-term"
                    value={free}
                    onChange={(e) => setFree(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && free.trim()) {
                        e.preventDefault();
                        build.add({ name: free.trim() });
                        setFree("");
                        menu.setOpen(false);
                        menu.button.current?.focus();
                      }
                    }}
                  />
                </div>
              </div>
            </div>
            <div className="qb" id="qb">
              {build.groups.map((group, row) => (
                <div
                  className={`qb-row${group.not ? " is-not" : ""}`}
                  // biome-ignore lint/suspicious/noArrayIndexKey: stateless generated rows; duplicate terms are legal
                  key={`${row}:${group.terms.map((t) => t.name).join("|")}`}
                >
                  <span className={`qb-op${group.not ? " is-not" : ""}`}>
                    {group.not ? "NOT" : row ? "AND" : ""}
                  </span>
                  <div className="qb-group">
                    {group.terms.map((term, index) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: stateless chips can contain the same label more than once
                      <Fragment key={`${index}:${term.name}`}>
                        {index > 0 && (
                          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mockup specifies this OR label verbatim
                          <span className="qb-or" aria-label="or">
                            OR
                          </span>
                        )}
                        <span
                          className={`cc${term.conceptId ? "" : " is-free"}`}
                          title={
                            term.conceptId
                              ? undefined
                              : "A free term: not a concept of the vocabulary"
                          }
                        >
                          <span className="cc-name">
                            {term.field ? `${term.field}:` : ""}
                            {term.name}
                          </span>
                          {build.expansion === "concepts" &&
                            !!term.labels?.filter((l) => l !== term.name).length && (
                              <span
                                className="cc-labels"
                                title={`Labels used: ${term.labels.filter((l) => l !== term.name).join(" · ")}`}
                              >
                                {term.labels.filter((l) => l !== term.name).join(" · ")}
                              </span>
                            )}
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
                    ))}
                  </div>
                </div>
              ))}
            </div>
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
              {"\n"}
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
            <p className="dq-hint">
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
              onClick={() => void build.run()}
            >
              <Icon name="search" />
              Run search
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
