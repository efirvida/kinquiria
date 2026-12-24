import { useLingui } from "@lingui/react/macro";
import { DIMENSIONS, OUTCOME_DOT, progressOf, type States } from "./claim-words";

/** The state of each of the four checks, as a dot of its own colour and shape. The words go beside it. */
export const CheckDots = ({ states }: { states: States }) => (
  <span className="dots" aria-hidden="true">
    {DIMENSIONS.map(({ id }) => (
      <span key={id} className={`dot ${OUTCOME_DOT[states[id]]}`} />
    ))}
  </span>
);

/** A claim's id with one dot per check. It opens the claim; how far its checks are is its name and its title. */
export function ClaimChip({
  id,
  states,
  onClick,
}: {
  id: string;
  states: States;
  onClick?: () => void;
}) {
  const { t } = useLingui();
  const { done, failed, inconclusive } = progressOf(states);
  const words = [
    t`${done} of 4 checks done`,
    ...(failed > 0 ? [t`${failed} failed`] : []),
    ...(inconclusive > 0 ? [t`${inconclusive} inconclusive`] : []),
  ].join(", ");
  return (
    <button
      className="claim-chip"
      type="button"
      aria-label={t`Claim ${id}, ${words}`}
      title={words}
      onClick={onClick}
    >
      {id} <CheckDots states={states} />
    </button>
  );
}
