import { useEffect, useRef } from "react";
import { type UnsavedDocument, unsavedGuard } from "./unsaved";

/**
 * Says to the guard what is unsaved in a view that has one document open at a time. It gives back whether a question about the document's own
 * tab is open, which the view writes.
 */
export function useUnsavedDocument(
  kind: UnsavedDocument["kind"],
  document: {
    path: string | undefined;
    dirty: boolean;
    save(): Promise<string | undefined>;
    reload(): unknown;
  },
) {
  const { path, dirty } = document;
  // What the guard reads is the latest of the document, whichever render it was registered in.
  const latest = useRef(document);
  latest.current = document;
  const asking = useRef(false);
  useEffect(
    () =>
      unsavedGuard.register({
        documents: () => {
          const { path: target, dirty: unsaved } = latest.current;
          if (target === undefined || !unsaved) return [];
          let saved = false;
          return [
            {
              kind,
              path: target,
              // A save that happened is not unsaved, before the next render shows it.
              dirty: () => !saved && latest.current.dirty,
              async save() {
                const reason = await latest.current.save();
                if (reason === undefined) saved = true;
                return reason;
              },
              discard: () => void latest.current.reload(),
            },
          ];
        },
        asking: () => asking.current,
      }),
    [kind],
  );
  // An edit, a save or a document opened or closed changes what is unsaved.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `dirty` and `path` are the triggers.
  useEffect(() => unsavedGuard.changed(), [dirty, path]);
  return asking;
}
