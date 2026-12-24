import type { Term } from "./query";

/** A keyword or a preferred term, as a search takes it. */
export interface VocabularyWord {
  readonly id: string;
  readonly term: Term;
  readonly inProject: boolean;
}
export interface VocabularyTheme extends VocabularyWord {
  /** Its own keywords; those of the themes below are in `below`. */
  readonly words: readonly VocabularyWord[];
  readonly below: readonly VocabularyTheme[];
}
export interface TreeLine {
  /** The place in the tree: a word is there once for each theme that holds it. */
  readonly key: string;
  /** What a tick is of: the same word in two themes is ticked once. */
  readonly id: string;
  readonly term: Term;
  readonly depth: number;
  /** Set for a theme: whether what it holds is shown. */
  readonly open?: boolean;
}

/** The theme with what it holds, without what neither the project nor the words typed ask for. */
function narrowed(theme: VocabularyTheme, keep: Keep, whole: boolean): VocabularyTheme | undefined {
  const { project, matches } = keep;
  // A theme the project chose brings all it holds; otherwise only what the project uses is there.
  const chosen = whole || !project || theme.inProject;
  const named = matches(theme.term);
  const below = theme.below.flatMap((child) => narrowed(child, keep, chosen) ?? []);
  const words = theme.words.filter(
    (word) => (chosen || word.inProject) && (named || matches(word.term)),
  );
  return (chosen && named) || below.length > 0 || words.length > 0
    ? { ...theme, below, words }
    : undefined;
}
interface Keep {
  readonly project: boolean;
  matches(term: Term): boolean;
}

/** "Your vocabulary" beside the search: the themes as a tree, and what is in no theme. */
export function vocabularyLines(
  themes: readonly VocabularyTheme[],
  words: readonly VocabularyWord[],
  options: {
    readonly project: boolean;
    readonly typed: string;
    readonly open: ReadonlySet<string>;
  },
): { readonly themes: readonly TreeLine[]; readonly rest: readonly TreeLine[] } {
  const typed = options.typed.trim().toLowerCase();
  const matches = ({ name, kind, labels = [] }: Term) =>
    typed === "" ||
    [name, ...(kind === "theme" ? [] : labels)].some((word) => word.toLowerCase().includes(typed));
  const lines: TreeLine[] = [];
  const draw = (theme: VocabularyTheme, depth: number, path: string) => {
    const key = `${path}/${theme.id}`;
    // What was looked for is shown, wherever it is.
    const open = typed !== "" || options.open.has(theme.id);
    lines.push({ key, id: theme.id, term: theme.term, depth, open });
    if (!open) return;
    for (const child of theme.below) draw(child, depth + 1, key);
    for (const word of theme.words)
      lines.push({ key: `${key}/${word.id}`, id: word.id, term: word.term, depth: depth + 1 });
  };
  for (const theme of themes) {
    const shown = narrowed(theme, { project: options.project, matches }, false);
    if (shown !== undefined) draw(shown, 0, "");
  }
  const held = new Set<string>();
  const collect = (theme: VocabularyTheme) => {
    for (const { id } of theme.words) held.add(id);
    theme.below.forEach(collect);
  };
  themes.forEach(collect);
  return {
    themes: lines,
    rest: words
      .filter(
        (word) => !held.has(word.id) && (!options.project || word.inProject) && matches(word.term),
      )
      .map(({ id, term }) => ({ key: id, id, term, depth: 0 })),
  };
}
