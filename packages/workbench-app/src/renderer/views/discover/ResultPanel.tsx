import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import type { DiscoverHandle } from "./DiscoverContainer";
import { useDiscoverSelection } from "./selection";
import { type Found, NO_LIBRARY } from "./types";

const words = { relevant: "Relevant", not_relevant: "Not relevant", unclear: "Unclear" } as const;
type Judgment = NonNullable<Found["relevance"]["proposal"]>;
function JudgmentBlock({
  judgment,
  person = false,
}: {
  judgment: Partial<Judgment>;
  person?: boolean;
}) {
  const verdict = judgment.verdict;
  return (
    <div className={`rel-block${person ? " is-you" : ""}`}>
      <div className="rel-block-head">
        <Icon name={person ? "user" : "sparkle"} />
        {person ? "Your judgment" : "Proposed by the agent"}
      </div>
      <p className="rel-verdict">
        <Icon
          name={
            !person
              ? "sparkle"
              : verdict === "relevant"
                ? "check-circle"
                : verdict === "unclear"
                  ? "help-circle"
                  : "ban"
          }
          className={!person ? "ico-agent" : ""}
        />
        {verdict && words[verdict]}
      </p>
      <p className="rel-reason">{judgment.reason}</p>
      <dl className="rel-dl">
        <dt>Decided by</dt>
        <dd>{person ? "you" : `agent · ${judgment.model ?? ""}`}</dd>
        {!person && (
          <>
            <dt>Packet</dt>
            <dd>
              <b>{judgment.packet === "titles_only" ? "titles only" : "with abstract"}</b>
            </dd>
          </>
        )}
        <dt>Date</dt>
        <dd className="tnum">{judgment.ts?.replace("T", " ").replace(/\.\d+Z$/, "")}</dd>
      </dl>
    </div>
  );
}
export function ResultPanel({
  handle,
  canImport,
  queries,
  providerNames,
}: {
  handle: DiscoverHandle | null;
  /** False when no library in the path accepts imports. */
  canImport: boolean;
  queries: number;
  providerNames: ReadonlyMap<string, string>;
}) {
  const selection = useDiscoverSelection();
  const work = selection.works.find((item) => item.key === selection.selected);
  const relevance = work?.relevance;
  const proposal = relevance?.by === "agent" ? relevance : relevance?.proposal;
  const person = relevance?.by === "person";
  const inLibrary = !!work?.library;
  const found = work?.foundBy[0];
  return (
    <>
      <div className="dock-head">
        <h2>Result</h2>
        <span className={`st st-sm ${inLibrary ? "is-on" : "is-off"}`} id="rs-lib">
          <Icon name={inLibrary ? "check" : "circle-dashed"} />
          {inLibrary ? "In library" : "Not in library"}
        </span>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="More actions"
          {...unavailable("More actions menu is not defined in the mockup")}
        >
          <Icon name="more" />
        </button>
      </div>
      <div className="dock-scroll ref-scroll">
        <section className="ref-sec" aria-labelledby="rs-title">
          <h3 className="ref-title" id="rs-title">
            {work?.title}
          </h3>
          <p className="meta" id="rs-meta">
            {[work?.authors?.join(", "), work?.venue, work?.year].filter(Boolean).join(" · ")}
          </p>
          <p className={`abstract${work?.abstract ? " is-clamped" : ""}`} id="rs-abs">
            {work?.abstract ??
              (proposal?.packet === "titles_only"
                ? "No abstract from the providers; the agent saw the title only."
                : "No abstract from the providers.")}
          </p>
        </section>
        <section className="ref-sec" aria-labelledby="rs-rel">
          <h3 className="ref-label" id="rs-rel">
            Relevance to the question
          </h3>
          <div id="rs-relblock">
            {person && <JudgmentBlock judgment={relevance} person />}
            {proposal && <JudgmentBlock judgment={proposal} />}
            {!person && !proposal && (
              <div className="rel-block is-none">
                <p className="rel-reason">
                  No judgment yet. Judge it below, or ask the agent to screen it.
                </p>
              </div>
            )}
            {proposal && (
              <p className="meta proposal-note">
                Nothing is decided until you do. Your judgment replaces the proposal and is kept
                beside it.
              </p>
            )}
          </div>
          {/* biome-ignore lint/a11y/useSemanticElements: the mockup is a div with role group; a fieldset would change its look */}
          <div className="rel-decide" role="group" aria-label="Your judgment">
            <span className="field-label">Your judgment</span>
            <div className="seg">
              {(["relevant", "not_relevant", "unclear"] as const).map((verdict) => (
                <button
                  key={verdict}
                  type="button"
                  disabled={!work}
                  aria-pressed={person && relevance.verdict === verdict}
                  onClick={() => work && void handle?.judge(work.key, verdict)}
                >
                  {words[verdict]}
                </button>
              ))}
            </div>
          </div>
        </section>
        <section className="ref-sec" aria-labelledby="rs-q">
          <h3 className="ref-label" id="rs-q">
            {work?.reached ? "Reached by" : "Found by"}
          </h3>
          <p className="meta" id="rs-found">
            {work?.reached
              ? `${work.reached.citedBy ? `Cited by ${work.reached.citedBy} of your seeds` : `Cites ${work.reached.cites} of your seeds`} · depth ${work.reached.depth}. Reaching it is not relevance.`
              : found
                ? `Query ${found.query} of ${queries} · ${providerNames.get(found.provider) ?? found.provider}`
                : ""}
          </p>
        </section>
      </div>
      <div className="dock-foot">
        <button
          className="btn btn-primary"
          type="button"
          id="rs-import"
          disabled={!work || inLibrary}
          {...(!canImport ? unavailable(NO_LIBRARY) : {})}
          onClick={() => {
            if (work && canImport) void handle?.importWork(work.key);
          }}
        >
          <Icon name={work?.reached ? "check" : "download"} />
          {work?.reached ? "Accept as seed" : "Import"}
        </button>
        <button
          className="btn"
          type="button"
          disabled={!work}
          onClick={() => work && void handle?.judge(work.key, "not_relevant")}
        >
          Skip
        </button>
        <span className="grow" />
        {relevance?.by === "agent" && proposal?.packet === "titles_only" && (
          <button
            className="btn btn-ghost btn-ask"
            type="button"
            id="rs-reassess"
            {...unavailable("Re-assessing a result with its abstract has no server method")}
          >
            <Icon name="sparkle" />
            Re-assess with abstract
          </button>
        )}
      </div>
    </>
  );
}
