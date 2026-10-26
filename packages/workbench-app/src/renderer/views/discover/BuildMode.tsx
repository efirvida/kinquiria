import { Icon } from "../../ui/Icon";
import type { Provider } from "./types";
import type { Build } from "./useBuild";

const KEY: Record<Provider["keyState"], { icon: "check" | "key"; words: string; title: string }> = {
  not_needed: { icon: "check", words: "No key needed", title: "Answers without a key." },
  set: { icon: "key", words: "Key set", title: "A key is set; its value is never shown." },
  missing: {
    icon: "key",
    words: "Key missing",
    title: "Needs a key. It is reported as inactive and skipped.",
  },
};

export const SYNTAX_HINT =
  'Terms, "phrases", AND, OR, NOT and parentheses; title:, abstract: and author: narrow a term.';

/** Manual query builder: one input, live parse, and Search. The per-provider text is behind a disclosure. */
export function BuildMode({ build }: { build: Build }) {
  const { parsed } = build;
  const failure = parsed?.ok === false ? parsed.error : undefined;
  const reason = failure?.message.replace(/^invalid query: /, "");
  const nameOf = (id: string) => build.providers.find((provider) => provider.id === id)?.name ?? id;
  return (
    <section className="dq" aria-label="Build the query">
      <div className="dq-col">
        <div>
          <label className="field-label" htmlFor="disc-query">
            Query
          </label>
          <textarea
            className="textarea"
            id="disc-query"
            rows={2}
            placeholder={'"adaptive mesh" AND (wave OR flow)'}
            spellCheck={false}
            aria-invalid={failure !== undefined}
            aria-describedby="disc-query-help disc-query-error"
            value={build.text}
            onChange={(event) => build.setText(event.target.value)}
          />
          <div id="disc-query-error" aria-live="polite">
            {failure !== undefined && (
              <p className="notice is-error">
                <Icon name="alert" />
                <span>
                  {failure.at === undefined
                    ? `Syntax error: ${reason}`
                    : `Syntax error at position ${failure.at + 1}: ${reason}`}
                </span>
              </p>
            )}
          </div>
          <p className="dq-hint" id="disc-query-help">
            {SYNTAX_HINT}
          </p>
        </div>
        {parsed?.ok === true && (
          <details className="report-prov">
            <summary>
              <Icon name="chevron-right" className="twisty" />
              Query as each provider receives it
            </summary>
            <ul aria-label="Query per provider">
              {Object.entries(parsed.formatted).map(([id, text]) => (
                <li key={id}>
                  {nameOf(id)}: <code>{text}</code>
                </li>
              ))}
              {Object.entries(parsed.unsupported ?? {}).map(([id, reason]) => (
                <li key={id} className="warn">
                  <Icon name="alert" />
                  {nameOf(id)}: cannot express this query. {reason}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <div className="dq-col">
        <fieldset className="prov-set">
          <legend className="field-label">Providers</legend>
          <div className="prov">
            {build.providers.map((provider) => {
              const key = KEY[provider.keyState];
              return (
                <label
                  key={provider.id}
                  className={provider.keyState === "missing" ? "is-inactive" : undefined}
                  title={`${provider.coverage} ${key.title}`}
                >
                  <input
                    type="checkbox"
                    checked={build.selected.includes(provider)}
                    onChange={(event) => build.toggle(provider.id, event.target.checked)}
                  />
                  {provider.name}
                  <span className={provider.keyState === "missing" ? "tag tag-warn" : "tag"}>
                    <Icon name={key.icon} />
                    {key.words}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        {build.providersError !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {build.providersError}
          </p>
        )}
        <div className="dq-line">
          {build.selected.length === 0 && (
            <span className="dq-hint">Choose at least one provider.</span>
          )}
          <span className="grow" />
          <button
            className="btn btn-primary"
            type="button"
            disabled={!build.canSearch}
            onClick={() => void build.run()}
          >
            <Icon name="search" />
            Search
          </button>
        </div>
      </div>
    </section>
  );
}
