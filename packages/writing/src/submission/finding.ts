import type { Span } from "@kinquiria/formats";

/**
 * What a check before submitting says of one thing (ADR-0023). There is no grade in it: something to look at, something that
 * is there, something that was not checked, or something that does not apply. The words are the screen's: here are the kind
 * and the values it speaks of.
 */
export type FindingState = "look" | "there" | "unchecked" | "na" | "split";

export interface SubmissionFinding<Kind extends string = string> {
  /** The same thing has the same id in another check, so that what was set aside stays set aside. */
  readonly id: string;
  readonly kind: Kind;
  readonly state: FindingState;
  readonly values: Readonly<Record<string, string>>;
  /** The passages it speaks of, as places of the whole text. */
  readonly passages: readonly Span[];
  /** The arithmetic, as a person would write it. */
  readonly sum?: string;
}

export function finding<Kind extends string>(
  kind: Kind,
  state: FindingState,
  values: Readonly<Record<string, string | number>> = {},
  more: { readonly key?: string; readonly passages?: readonly Span[]; readonly sum?: string } = {},
): SubmissionFinding<Kind> {
  return {
    id: more.key === undefined ? kind : `${kind}:${more.key}`,
    kind,
    state,
    values: Object.fromEntries(Object.entries(values).map(([name, value]) => [name, `${value}`])),
    passages: more.passages ?? [],
    ...(more.sum === undefined ? {} : { sum: more.sum }),
  };
}

/** The stretch without the spaces around it. */
export function tight(text: string, { from, to }: Span): Span {
  let [a, b] = [from, to];
  while (a < b && /\s/.test(text[a] as string)) a++;
  while (b > a && /\s/.test(text[b - 1] as string)) b--;
  return { from: a, to: b };
}

/** The sentence around a place: from the end of the one before to its own end, inside its paragraph. */
export function sentenceAt(text: string, { from, to }: Span): Span {
  const before = text.slice(0, from);
  const starts = [...before.matchAll(/[.?!][)"”]?\s+(?=\S)|\n\s*\n|\\\\|[\]}]\s*\n/g)].at(-1);
  const ends = /[.?!][)"”]?(?=\s|$)|\n\s*\n|\\\\/.exec(text.slice(to));
  const start = starts === undefined ? 0 : starts.index + starts[0].length;
  const end =
    ends === null ? text.length : to + ends.index + (/^[.?!]/.test(ends[0]) ? ends[0].length : 0);
  return tight(text, { from: start, to: end });
}
