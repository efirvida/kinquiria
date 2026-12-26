import { useLingui } from "@lingui/react/macro";
import { Icon } from "./Icon";

export type Retraction = "reported" | "retracted" | "concern";

/** How a reference is marked wherever it is shown (library.html): a report that waits, a retraction they accepted, or a concern. */
export function RetractionMark({ mark }: { mark: Retraction | undefined }) {
  const { t } = useLingui();
  if (mark === undefined) return null;
  if (mark === "concern")
    return (
      <span
        className="chip chip-inconclusive lb-mark"
        title={t`Its journal warns that what it says may not hold.`}
      >
        <Icon name="alert" />
        {t`Expression of concern`}
      </span>
    );
  return mark === "retracted" ? (
    <span className="chip chip-refuted lb-mark" title={t`You marked it as retracted.`}>
      <Icon name="x-circle" />
      {t`Retracted`}
    </span>
  ) : (
    <span
      className="chip chip-inconclusive lb-mark"
      title={t`A source reports a retraction. You have not decided yet.`}
    >
      <Icon name="alert" />
      {t`Retraction reported`}
    </span>
  );
}
