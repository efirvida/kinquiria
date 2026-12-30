/** What the person read last in a project, for the search box when nothing is typed yet. Pure. */
export interface Recent {
  /** A file in Files, a notebook or a script in Analysis, a reference in the reader. */
  readonly kind: "file" | "analysis" | "reference";
  /** The path, or the reference with its library. */
  readonly id: string;
}
const KINDS: readonly unknown[] = ["file", "analysis", "reference"] satisfies Recent["kind"][];
const KEPT = 20;

export const isSame = (a: Recent, b: Recent): boolean => a.kind === b.kind && a.id === b.id;

export const seen = (list: readonly Recent[], one: Recent): readonly Recent[] =>
  [one, ...list.filter((other) => !isSame(other, one))].slice(0, KEPT);

/** What storage holds, read defensively. */
export const readRecents = (value: unknown): readonly Recent[] =>
  (Array.isArray(value) ? value : []).flatMap((one: Partial<Recent> | null) =>
    KINDS.includes(one?.kind) && typeof one?.id === "string"
      ? [{ kind: one.kind as Recent["kind"], id: one.id }]
      : [],
  );
