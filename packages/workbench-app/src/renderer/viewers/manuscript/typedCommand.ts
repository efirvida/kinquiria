/**
 * The letters of a command that is being typed, "" right after its backslash. Nothing after `\\\\`, in a comment, or in the middle of a
 * command that is already written.
 */
export function typedCommand(before: string, after: string): string | undefined {
  if (/^[A-Za-z@*{[]/.test(after) || /(^|[^\\])(\\\\)*%/.test(before)) return undefined;
  return /(?:^|[^\\])(?:\\\\)*\\([A-Za-z]*)$/.exec(before)?.[1];
}
