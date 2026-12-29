import type { UnsavedDocument } from "../../unsaved.ts";
import type { OpenDoc } from "./document.ts";

/** An open notebook as the guard lists it: saved by its own `save` (the one the Save button and a run use), discarded by reading the file again. */
export function notebookUnsaved(
  doc: OpenDoc,
  called: (path: string) => string = (path) => path,
): UnsavedDocument {
  return {
    kind: "notebook",
    path: called(doc.path),
    dirty: () => doc.state.dirty,
    async save() {
      const written = await doc.save();
      if (written || !doc.state.dirty) return undefined;
      return (
        doc.state.failure ??
        (doc.state.conflict !== undefined
          ? "The file changed on disk after it was opened."
          : "The notebook was not written.")
      );
    },
    discard: () => void doc.load(),
  };
}
