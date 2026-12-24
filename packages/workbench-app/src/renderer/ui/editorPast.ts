/** What an editor leaves when its tab is no longer shown: the text with everything that can be undone, and the place in it. */
export interface EditorPast<Model extends { dispose(): void }, Place> {
  readonly model: Model;
  readonly place: Place | null;
}

/** The texts read longest ago are let go first. */
const MOST = 20;
const kept = new Map<string, EditorPast<{ dispose(): void }, unknown>>();

export function keepPast<Model extends { dispose(): void }, Place>(
  path: string,
  past: EditorPast<Model, Place>,
): void {
  kept.get(path)?.model.dispose();
  kept.delete(path);
  kept.set(path, past);
  for (const [oldest, { model }] of kept) {
    if (kept.size <= MOST) return;
    model.dispose();
    kept.delete(oldest);
  }
}

/** Taken by one editor only: the same file in a second one starts anew. */
export function takePast<Model extends { dispose(): void }, Place>(
  path: string,
): EditorPast<Model, Place> | undefined {
  const past = kept.get(path) as EditorPast<Model, Place> | undefined;
  kept.delete(path);
  return past;
}

/** The project is left: the same path in another one is another file. */
export function forgetPasts(): void {
  for (const { model } of kept.values()) model.dispose();
  kept.clear();
}
