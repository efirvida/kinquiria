/** The file just made, where the person is going to write, and what had the keyboard when it was asked for. */
export interface Fresh {
  readonly path: string;
  readonly from: Element | null;
}

/** Whether the person began to write in a field since then: the new file does not take the keyboard from it. */
export const writesElsewhere = ({ from }: Fresh): boolean => {
  const now = document.activeElement;
  return (
    now !== null &&
    now !== from &&
    now.matches("input, textarea") &&
    now.closest(".monaco-editor") === null
  );
};
