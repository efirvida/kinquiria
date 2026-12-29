/** What is written of a name of Lean before the caret, after its last dot: Lean offers what follows it. */
export const leanNameBefore = (before: string): string =>
  /[^\s()[\]{}⟨⟩,:;.|@¬]*$/.exec(before)?.[0] ?? "";
