/**
 * What a source says of a work now and did not say before (ADR-0020 decision 2): a preprint that a journal published, a
 * title that was corrected, a retraction. A source is only compared with itself, and with the same record of the same
 * reading of its answer: two sources that describe a work differently have changed nothing.
 */
import type { IngestedFields } from "@kinquiria/library";
import { normalizedTitle } from "./discover-merge.js";

/** What is compared. How often it is cited changes every week, and nobody has to know. */
export const CHANGING = ["title", "year", "container", "retracted"] as const;
export type ChangingField = (typeof CHANGING)[number];

/** The last that a source said of a work. */
export interface Said {
  readonly provider: string;
  /** The source's own number for it: a work can have two records in one source, which differ and do not change. */
  readonly record: string;
  readonly adapterVersion: string;
  readonly title?: string;
  readonly year?: string;
  readonly container?: string;
  readonly retracted?: boolean;
  /** Not told as a change: the journal says it. A work with another one is still the same record. */
  readonly doi?: string;
}
export interface WorkChange {
  readonly field: ChangingField;
  /** Absent when the source had not said it: a preprint has no journal. */
  readonly was?: string;
  readonly now: string;
  readonly provider: string;
  readonly at: string;
}

/** arXiv numbers each version of a work, and a title is corrected with a new one: they are one record. */
const recordIn = (provider: string, record: string): string =>
  provider === "arxiv" ? record.replace(/v\d+$/, "") : record;
/** What a source calls a work, by which it is known again whatever else changed; empty when it gives it no number. */
export const recordOf = (provider: string, fields: IngestedFields): string =>
  recordIn(provider, fields.providerId ?? fields.openalex ?? "");

const saidOf = (provider: string, adapterVersion: string, fields: IngestedFields): Said => ({
  provider,
  adapterVersion,
  record: recordOf(provider, fields) || (fields.doi?.toLowerCase() ?? ""),
  ...(fields.doi === undefined ? {} : { doi: fields.doi }),
  ...Object.fromEntries(
    CHANGING.flatMap((field) => (fields[field] === undefined ? [] : [[field, fields[field]]])),
  ),
});
const sameSource = (a: Said, b: Said): boolean =>
  a.provider === b.provider &&
  recordIn(a.provider, a.record) === recordIn(b.provider, b.record) &&
  a.adapterVersion === b.adapterVersion;
/** Written with other capitals or stops it is the same title, and the same journal. */
export const sameValue = (field: ChangingField, a: string, b: string): boolean =>
  field === "year" ? a.trim() === b.trim() : normalizedTitle(a) === normalizedTitle(b);

function changed(was: Said, now: Said, at: string): WorkChange[] {
  const { provider } = now;
  return CHANGING.flatMap((field): WorkChange[] => {
    if (field === "retracted")
      return now.retracted === true && was.retracted !== true
        ? [{ field, now: "true", provider, at }]
        : [];
    const [before, after] = [was[field]?.trim() ?? "", now[field]?.trim() ?? ""];
    // What a source stops saying it has not taken back, and a title or a year it lacked is no news.
    if (after === "" || (before === "" && field !== "container")) return [];
    if (before !== "" && sameValue(field, before, after)) return [];
    return [{ field, ...(before === "" ? {} : { was: before }), now: after, provider, at }];
  });
}

/** Compares what a source says now with the last it said, and gives both the memory and the changes to keep. */
export function noticeChanges(
  earlier:
    | {
        readonly provider: string;
        readonly adapterVersion: string;
        readonly entry: { readonly fields: IngestedFields };
        readonly fields?: IngestedFields;
        readonly said?: readonly Said[];
        readonly changes?: readonly WorkChange[];
      }
    | undefined,
  incoming: { readonly provider: string; readonly adapterVersion: string },
  fields: IngestedFields,
  at: string,
): {
  readonly said: readonly Said[];
  readonly changes: readonly WorkChange[];
  readonly fresh: readonly WorkChange[];
  /** The DOI that this source gave it before, when it gives another one now. */
  readonly formerDoi?: string;
} {
  const now = saidOf(incoming.provider, incoming.adapterVersion, fields);
  // A work kept before this was remembered has the entry of the source that gave it first.
  const known =
    earlier === undefined
      ? []
      : (earlier.said ?? [
          {
            ...saidOf(earlier.provider, earlier.adapterVersion, earlier.entry.fields),
            // It was shown as retracted already, whichever source said it.
            ...(earlier.fields?.retracted === true ? { retracted: true } : {}),
          },
        ]);
  const before = known.find((one) => sameSource(one, now));
  const fresh = before === undefined ? [] : changed(before, now, at);
  return {
    said: [...known.filter((one) => one !== before), { ...before, ...now }],
    changes: [...(earlier?.changes ?? []), ...fresh],
    fresh,
    ...(before?.doi !== undefined &&
    now.doi !== undefined &&
    before.doi.toLowerCase() !== now.doi.toLowerCase()
      ? { formerDoi: before.doi }
      : {}),
  };
}
