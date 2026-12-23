export type Outcome = "pass" | "fail" | "inconclusive" | "not_run";

/** The four check dimensions of a claim, in the order the mockups draw their dots, with the words each is called by. */
export const DIMENSIONS = [
  { id: "locator-validity", name: "Locator", short: "Locator" },
  { id: "semantic-support", name: "Semantic support", short: "Semantic" },
  { id: "execution-reproduction", name: "Execution", short: "Execution" },
  { id: "methodological-assessment", name: "Method", short: "Method" },
] as const;
export type Dimension = (typeof DIMENSIONS)[number]["id"];
export type States = Readonly<Record<Dimension, Outcome>>;

/** What each outcome is called, never "verified": a pass in one dimension says nothing about the others (ADR-0001). */
export const OUTCOME_WORDS: Record<Outcome, string> = {
  pass: "pass",
  fail: "fail",
  inconclusive: "inconclusive",
  not_run: "not run",
};
/** The dot of each outcome: colour and shape, so it is never the colour alone (mockup.css). */
export const OUTCOME_DOT: Record<Outcome, string> = {
  pass: "s-supported",
  fail: "s-refuted",
  inconclusive: "s-inconclusive",
  not_run: "s-notrun",
};

/** A claim's id with one dot per check dimension. It opens the claim; the words are its name and its title. */
export function ClaimChip({
  id,
  states,
  onClick,
}: {
  id: string;
  states: States;
  onClick?: () => void;
}) {
  const named = DIMENSIONS.map(({ id: key, name }) => `${name}: ${OUTCOME_WORDS[states[key]]}`);
  const lowered = DIMENSIONS.map(
    ({ id: key, name }) => `${name.toLowerCase()} ${OUTCOME_WORDS[states[key]]}`,
  );
  return (
    <button
      className="claim-chip"
      type="button"
      aria-label={`Claim ${id}. ${named.join(". ")}.`}
      title={`${id} · ${lowered.join(" · ")}`}
      onClick={onClick}
    >
      {id}{" "}
      <span className="dots" aria-hidden="true">
        {DIMENSIONS.map(({ id: key }) => (
          <span key={key} className={`dot ${OUTCOME_DOT[states[key]]}`} />
        ))}
      </span>
    </button>
  );
}
