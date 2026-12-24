import { replaceInText, type SearchHit, type TextSearch } from "@kinquiria/formats";
// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { messageOf } from "../../bridge/refusal.ts";
import type { DocumentStore } from "./documents";

/** What one replacement did, so that it can be undone: the texts of each file, before and after. */
export interface Replaced {
  readonly files: readonly {
    readonly path: string;
    readonly before: string;
    readonly after: string;
  }[];
  readonly matches: number;
  /** The files that stayed as they were, with the reason. */
  readonly refused: readonly { readonly path: string; readonly reason: string }[];
}

type Store = Pick<DocumentStore, "state" | "request">;

/**
 * Gives a file a text made from the one it has. A file that is open takes it in its buffer, where the person sees it and saves
 * it; another one is written at the revision it was read at, so a change that came between is never written over.
 */
async function rewrite(
  store: Store,
  path: string,
  make: (text: string) => string | undefined,
): Promise<{ before: string; after: string } | undefined> {
  const open = store.state(path).document;
  if (open?.text !== undefined) {
    const before = open.text;
    const after = make(before);
    if (after === undefined || after === before) return undefined;
    open.setText(after);
    return { before, after };
  }
  const { content, revision } = await store.request("files.read2", { path, as: "text" });
  if (content === undefined || !("text" in content) || content.text === undefined) return undefined;
  const before = content.text;
  const after = make(before);
  if (after === undefined || after === before) return undefined;
  await store.request("files.write", { path, text: after, baseRevision: revision });
  return { before, after };
}

/** Replaces the lines chosen of each file. One that cannot be written does not stop the others. */
export async function replaceInFiles(
  store: Store,
  search: TextSearch,
  replacement: string,
  chosen: readonly { readonly path: string; readonly hits: readonly SearchHit[] }[],
): Promise<Replaced> {
  const files: Replaced["files"][number][] = [];
  const refused: Replaced["refused"][number][] = [];
  let matches = 0;
  for (const { path, hits } of chosen) {
    if (hits.length === 0) continue;
    try {
      let count = 0;
      const done = await rewrite(store, path, (text) => {
        const made = replaceInText(text, search, replacement, hits);
        count = made.replaced;
        return made.text;
      });
      if (done === undefined) continue;
      files.push({ path, ...done });
      matches += count;
    } catch (error) {
      refused.push({ path, reason: messageOf(error) });
    }
  }
  return { files, matches, refused };
}

/** Takes a replacement back in every file that still says what it left; the others are answered. */
export async function undoReplace(store: Store, { files }: Replaced): Promise<readonly string[]> {
  const kept: string[] = [];
  for (const { path, before, after } of files) {
    const undone = await rewrite(store, path, (text) =>
      text === after ? before : undefined,
    ).catch(() => undefined);
    if (undone === undefined) kept.push(path);
  }
  return kept;
}
