import { useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { fieldsPhrase, type InferredGroup } from "./review-queue";
import { authorYear } from "./taxonomy-editor";

/** A source named as keyword-review.html does ("Okonkwo 2019"); its title when no author or year is recorded, its reference while that loads. */
export function SourceName({ qualifiedRef }: { qualifiedRef: string }) {
  const source = useRequest("library.source", { qualifiedRef });
  const metadata = source.data?.metadata;
  return (
    <>
      {(metadata && authorYear(metadata.authors[0], metadata.year)) ||
        metadata?.title ||
        qualifiedRef}
    </>
  );
}

/**
 * keyword-review.html, Inferred keywords: "Add <keyword> to <source>" with the model that proposed it, the field it
 * was read in and the words that show it. Accept writes the keyword marked inferred; Reject keeps it in history.
 */
export function InferredRow({
  group,
  locked,
  reason,
  onDecide,
}: {
  group: InferredGroup;
  locked: boolean;
  /** Why nothing can be decided (a read-only library), in words. */
  reason: string | undefined;
  onDecide(group: InferredGroup, decision: "accept" | "reject"): void;
}) {
  const id = `rq-inf-${group.key.replace(/[^a-z0-9]+/gi, "-")}`;
  return (
    <article className="rq is-agent-item" aria-labelledby={id}>
      <div className="rq-main">
        <h3 className="rq-title" id={id}>
          <Icon name="tag" />
          Add <span className="lb">{group.label}</span> to{" "}
          {group.grounds.map((ground, at) => (
            <span key={ground.id}>
              {at > 0 && ", "}
              <SourceName qualifiedRef={ground.ref} />
            </span>
          ))}
        </h3>
        <p className="rq-meta">
          <span className="tag tag-agent">
            <Icon name="sparkle" />
            agent · {group.model}
          </span>
          <span>checked against: {fieldsPhrase(group)}</span>
        </p>
        {group.grounds.map((ground) => (
          <p className="rq-meta" key={ground.id}>
            <span className="tag">addressed</span>
            <span className="rq-why">
              <q>{ground.quote}</q>
            </span>
          </p>
        ))}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div; a fieldset would add its own box and legend. */}
      <div className="rq-actions" role="group" aria-label="Decide (a person only)">
        <button
          className="btn btn-sm btn-primary"
          type="button"
          disabled={locked}
          title={reason ?? "Accept: records the binding with your name and the date"}
          onClick={() => onDecide(group, "accept")}
        >
          <Icon name="check" />
          Accept
        </button>
        <button
          className="btn btn-sm"
          type="button"
          disabled={locked}
          title={reason ?? "Reject: the proposal is kept in history as rejected"}
          onClick={() => onDecide(group, "reject")}
        >
          <Icon name="x" />
          Reject
        </button>
      </div>
    </article>
  );
}
