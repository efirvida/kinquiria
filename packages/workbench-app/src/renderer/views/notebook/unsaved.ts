import { msg } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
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
          ? i18n._(msg`The file changed on disk after it was opened.`)
          : i18n._(msg`The notebook was not written.`))
      );
    },
    discard: () => void doc.load(),
  };
}
