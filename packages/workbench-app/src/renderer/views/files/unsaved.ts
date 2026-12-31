import { msg } from "@lingui/core/runtime-macro";
import { i18n } from "../../i18n/language.ts";
import type { UnsavedDocument } from "../../unsaved.ts";
import type { DocumentStore } from "./documents.ts";

/** Why a buffer that still holds edits after its save was not written, in the server's words when it said any. */
function reasonOf(store: Pick<DocumentStore, "state">, path: string): string {
  const after = store.state(path).document;
  return (
    after?.failure ??
    (after?.conflict !== undefined
      ? i18n._(msg`The file changed on disk after it was opened.`)
      : i18n._(msg`The file was not written.`))
  );
}

/** The given open files as unsaved documents: saved by their own buffer's save, discarded by reading the disk again. */
export function filesUnsaved(
  store: Pick<DocumentStore, "state">,
  paths: readonly string[],
): UnsavedDocument[] {
  return paths.map((path) => ({
    kind: "file",
    path,
    dirty: () => store.state(path).document?.dirty === true,
    async save() {
      const document = store.state(path).document;
      if (document === undefined || !document.dirty) return undefined;
      await document.save();
      return store.state(path).document?.dirty === true ? reasonOf(store, path) : undefined;
    },
    discard() {
      void store.state(path).document?.reload();
    },
  }));
}
