// @ts-expect-error TS5097: native Node source tests require .ts; the renderer is bundled by Vite.
import { messageOf } from "../../bridge/refusal.ts";

/**
 * Makes a notebook and shows it: asks the server for a new one, refreshes the list, then opens the
 * new notebook in a tab. Resolves to the server's refusal as words, or undefined when it worked.
 */
export async function createNotebook(steps: {
  create(): Promise<{ path: string }>;
  reload(): void;
  open(path: string): void;
}): Promise<string | undefined> {
  try {
    const { path } = await steps.create();
    steps.reload();
    steps.open(path);
    return undefined;
  } catch (error) {
    return messageOf(error);
  }
}
