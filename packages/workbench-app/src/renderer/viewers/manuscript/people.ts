/** Who writes in a review, as the review draws them: a colour, the letters of the avatar. */

/** The colours of the people (`by-1` to `by-6` of the mockups), in the order in which they first wrote. */
const COLOURS = [1, 2, 5, 4, 6] as const;
/** The person at the keyboard is always this one. */
const YOU = "by-3";

export interface Said {
  readonly by: string;
  readonly at: string;
  readonly byYou?: true | undefined;
}

export interface People {
  /** The other people who wrote here. */
  readonly names: readonly string[];
  /** The name of the person at the keyboard. */
  readonly you: string;
  colour(said: Pick<Said, "by" | "byYou">): string;
}

export function peopleOf(you: string, said: readonly Said[]): People {
  const names = [
    ...new Set(
      said
        .filter(({ byYou }) => byYou !== true)
        .sort((a, b) => a.at.localeCompare(b.at))
        .map(({ by }) => by),
    ),
  ];
  return {
    names,
    you,
    colour: ({ by, byYou }) =>
      byYou === true ? YOU : `by-${COLOURS[Math.max(0, names.indexOf(by)) % COLOURS.length]}`,
  };
}

export function initialsOf(name: string): string {
  const words = name.split(/[\s._-]+/).filter((word) => word !== "");
  const letters =
    words.length > 1 ? words.slice(0, 2).map((word) => word.slice(0, 1)) : [name.slice(0, 2)];
  return letters.join("").toUpperCase();
}
