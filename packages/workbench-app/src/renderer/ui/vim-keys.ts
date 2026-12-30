import * as monaco from "monaco-editor/editor/editor.api";
import { initVimMode, VimMode } from "monaco-vim";

/** Of an editor with the keys of Vim: what `:w` does. */
const saves = new WeakMap<object, () => void>();
/** What was written in one go, from one version of the text to another. */
const written = new WeakMap<monaco.editor.ITextModel, { from: number; to: number }[]>();
interface Adapter {
  readonly editor: monaco.editor.IStandaloneCodeEditor;
  readonly state?: { readonly vim?: { readonly insertMode?: boolean } };
  on(event: "vim-mode-change", hear: (mode: { mode: string }) => void): void;
  handleKeyDown(event: unknown): void;
  dispose(): void;
}
let told = false;
function tellVim(): void {
  if (told) return;
  told = true;
  const { Vim } = VimMode as unknown as {
    Vim: { defineEx(name: string, short: string, run: (adapter: Adapter) => void): void };
  };
  Vim.defineEx("write", "w", (adapter) => saves.get(adapter.editor)?.());
  // What is written at once is undone at once: the editor by itself undoes it word by word.
  const { commands } = VimMode as unknown as {
    commands: Record<"undo" | "redo", (adapter: Adapter) => void>;
  };
  for (const [name, here, there] of [
    ["undo", "to", "from"],
    ["redo", "from", "to"],
  ] as const)
    commands[name] = ({ editor }) => {
      const model = editor.getModel();
      if (!model) return;
      const now = model.getAlternativeVersionId();
      const goal = written.get(model)?.find((one) => one[here] === now)?.[there];
      do {
        const before = model.getAlternativeVersionId();
        void model[name]();
        if (model.getAlternativeVersionId() === before) return;
      } while (goal !== undefined && model.getAlternativeVersionId() !== goal);
    };
}

/** The keys with Ctrl that are Vim's and not the application's while its text is not being written. */
const VIMS = new Set("ABCDEFGIOPRTUVWXY");

export interface VimKeys {
  take(event: KeyboardEvent): boolean;
  dispose(): void;
}
/** An editor with the keys of Vim. `line` is where it writes its mode, a search and a command. */
export function vimKeys(
  editor: monaco.editor.IStandaloneCodeEditor,
  line: HTMLElement,
  save: () => void,
): VimKeys {
  tellVim();
  saves.set(editor, save);
  const adapter = initVimMode(editor, line) as unknown as Adapter;
  let begun: number | undefined;
  adapter.on("vim-mode-change", ({ mode }) => {
    const model = editor.getModel();
    if (!model) return;
    const now = model.getAlternativeVersionId();
    if (mode === "insert") begun ??= now;
    else if (begun !== undefined) {
      if (begun !== now)
        written.set(model, [...(written.get(model) ?? []), { from: begun, to: now }]);
      begun = undefined;
    }
  });
  return {
    take(event) {
      const letter = /^[a-z]$/i.test(event.key) ? event.key.toUpperCase() : undefined;
      if (letter === undefined || !event.ctrlKey || event.altKey || event.shiftKey) return false;
      // While writing they are those of any text, but the ones that leave it.
      if (adapter.state?.vim?.insertMode === true || !VIMS.has(letter)) return false;
      // What is selected with the pointer is copied, as in any other place.
      if (letter === "C" && !editor.getSelection()?.isEmpty()) return false;
      if (!editor.hasTextFocus()) return false;
      adapter.handleKeyDown({
        keyCode: monaco.KeyCode[`Key${letter}` as keyof typeof monaco.KeyCode],
        code: event.code,
        ctrlKey: true,
        altKey: false,
        shiftKey: false,
        metaKey: false,
        browserEvent: event,
        preventDefault: () => event.preventDefault(),
        stopPropagation: () => event.stopPropagation(),
      });
      return true;
    },
    dispose() {
      saves.delete(editor);
      adapter.dispose();
      line.replaceChildren();
    },
  };
}
