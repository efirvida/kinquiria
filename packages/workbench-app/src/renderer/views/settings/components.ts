/** What the application carries inside, as `scripts/licences.ts` lists it when the interface is built. */
export interface Components {
  /** Each text once. */
  readonly texts: readonly string[];
  readonly all: readonly {
    readonly name: string;
    readonly version: string;
    readonly licence: string;
    /** Its place in `texts`; none when the package brings no text. */
    readonly text?: number;
  }[];
}

/** The components whose name or licence has the words. */
export function componentsWith(all: Components["all"], words: string): Components["all"] {
  const wanted = words.trim().toLowerCase().split(/\s+/);
  return all.filter(({ name, licence }) => {
    const text = `${name} ${licence}`.toLowerCase();
    return wanted.every((word) => text.includes(word));
  });
}

/** All of them in one file: each text once, under the components that have it. */
export function noticesOf({ texts, all }: Components): string {
  const named = (one: Components["all"][number]) => `${one.name} ${one.version} (${one.licence})`;
  const bare = all.filter(({ text }) => text === undefined);
  return [
    ...texts.map(
      (text, at) =>
        `${all
          .filter((one) => one.text === at)
          .map(named)
          .join("\n")}\n\n${text}\n`,
    ),
    ...(bare.length === 0 ? [] : [`${bare.map(named).join("\n")}\n`]),
  ].join(`\n${"-".repeat(80)}\n\n`);
}
