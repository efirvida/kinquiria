/**
 * The pure part of the confirmation card for an agent edit or run of a notebook cell or a script (ADR-0052, ADR-0073): its
 * description in words, and the answer a click produces. Kept apart from the
 * component so it can be tested without a browser.
 */
import type { Answer, OpenDialog } from "./types";

export type Request = Extract<OpenDialog["request"], { kind: "confirm" }>;
export type Offer = NonNullable<Request["remember"]>;
export type Scope = "notebook" | "project" | "everywhere";

/** The place of the cell a request names ("cell 4"), when it names one that way. */
export const cellNumber = (offer: Pick<Offer, "cell">): number | undefined => {
  const found = /^cell (\d+)$/i.exec(offer.cell.trim());
  return found === null ? undefined : Number(found[1]);
};

/** The name of the notebook, or of the script, which keeps its extension; without its folder. */
export const documentOf = (offer: Pick<Offer, "notebook">): string =>
  offer.notebook.replace(/^.*\//, "").replace(/\.ipynb$/i, "");

/** What the answer is: the scope only when the box is ticked, and never on a refusal. */
export function decision(approved: boolean, remember: boolean, scope: Scope): Answer {
  return approved && remember ? { approved, remember: { scope } } : { approved };
}
