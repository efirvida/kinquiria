/**
 * What a person is told in words, as it is written in the code: with `{names}` where its values go, and the values beside
 * it, so that the interface can say it in another language (ADR-0076 decision 5). `text` is always a literal, never
 * built: the sentences are listed from the code and translated.
 */
export interface Sentence {
  readonly text: string;
  readonly values?: Readonly<Record<string, string | number>>;
}

/** The sentence in English, with its values in their places. A name with no value stays as it is written. */
export const sayIt = ({ text, values = {} }: Sentence): string =>
  text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : whole,
  );

/** What was asked for cannot be done, and why, for the person. */
export class SaidError extends Error {
  readonly said: Sentence;
  constructor(text: string, values?: Sentence["values"]) {
    const said: Sentence = values === undefined ? { text } : { text, values };
    super(sayIt(said));
    this.said = said;
  }
}
