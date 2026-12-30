import type { Methods } from "@kinquiria/workbench-server/protocol";
import type { useBridge } from "../../../bridge/bridge";
import { HREF, parseRoute, reviewHref } from "../../../route";

export type Review = Methods["reviews.get"]["result"];
export type Round = Review["rounds"][number];
export type Part = Round["reports"][number];
export type Reviewer = Review["reviewers"][number];
export type Concern = Round["concerns"][number];
export type Report = NonNullable<Review["reports"]>[number]["content"];
export type Holds = Report["design"]["holds"];
export type Subject = Methods["reviews.create"]["params"]["subject"];
export type ReviewRow = Methods["reviews.list"]["result"]["reviews"][number];

/** The steps in which the panel works and the person has nothing to do. */
export const isUnderWay = (step: Review["step"]): boolean =>
  step === "evidence" || step === "reports" || step === "second_reports" || step === "judges";

/** What is reviewed, in a few words: the id of a claim, the name of a file. */
export const shortOf = ({ kind, id }: Subject): string =>
  kind === "claim" ? id : (id.split("/").at(-1) ?? id);

/** Those who have to hand something in at the present step. */
export function partsOf(review: Review): readonly Part[] {
  const round = review.rounds.at(-1);
  if (round === undefined) return [];
  return review.step === "judges"
    ? round.judgments
    : review.step === "second_reports"
      ? round.secondReports
      : round.reports;
}

/**
 * Opens the page where a review of this subject is set up. One that was set up and never started is taken up again; a
 * new one begins as a panel, as reviewer-panel.html draws it.
 */
export async function setUpReview(
  bridge: ReturnType<typeof useBridge>,
  subject: Subject,
): Promise<void> {
  const { reviews } = await bridge.request("reviews.list", { subject });
  const waiting = reviews.find(({ step }) => step === "draft");
  const { id } = waiting ?? (await bridge.request("reviews.create", { subject, level: "panel" }));
  goReview(id);
}

/** Where the person was when they opened each review, to go back to it. */
const from = new Map<string, string>();

export function goReview(id: string): void {
  from.set(id, window.location.hash);
  window.location.hash = reviewHref(id);
}

/** The way back from a review: the place the person came from when it is not the Agent, and its start page when it is. */
export function wayBack(id: string): {
  readonly href: string;
  readonly place?: "files" | "ledger";
} {
  const hash = from.get(id);
  const place = hash === undefined ? undefined : parseRoute(hash);
  return hash !== undefined && (place === "files" || place === "ledger")
    ? { href: hash, place }
    : { href: HREF.agent };
}
