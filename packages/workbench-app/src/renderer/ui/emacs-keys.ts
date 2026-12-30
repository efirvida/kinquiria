import type * as monaco from "monaco-editor/editor/editor.api";
import { chordOf } from "./chords";

/** The commands of Emacs that move, cut and paste, by the commands of the editor that do the same. */
const DOES: Readonly<Record<string, string>> = {
  "Ctrl+A": "cursorHome",
  "Ctrl+E": "cursorEnd",
  "Ctrl+F": "cursorRight",
  "Ctrl+B": "cursorLeft",
  "Ctrl+N": "cursorDown",
  "Ctrl+P": "cursorUp",
  "Alt+F": "cursorWordEndRight",
  "Alt+B": "cursorWordLeft",
  "Ctrl+V": "cursorPageDown",
  "Alt+V": "cursorPageUp",
  "Alt+Shift+,": "cursorTop",
  "Alt+Shift+.": "cursorBottom",
  "Ctrl+D": "deleteRight",
  "Alt+D": "deleteWordRight",
  "Alt+Backspace": "deleteWordLeft",
  "Ctrl+/": "undo",
  "Ctrl+Shift+-": "undo",
  "Ctrl+S": "actions.find",
  "Ctrl+R": "actions.find",
  "Alt+Shift+5": "editor.action.startFindReplaceAction",
  "Alt+;": "editor.action.commentLine",
  "Alt+/": "editor.action.triggerSuggest",
};
/** With the mark set, a move selects. */
const SELECTS: Readonly<Record<string, string>> = {
  cursorHome: "cursorHomeSelect",
  cursorEnd: "cursorEndSelect",
  cursorRight: "cursorRightSelect",
  cursorLeft: "cursorLeftSelect",
  cursorDown: "cursorDownSelect",
  cursorUp: "cursorUpSelect",
  cursorWordEndRight: "cursorWordEndRightSelect",
  cursorWordLeft: "cursorWordLeftSelect",
  cursorPageDown: "cursorPageDownSelect",
  cursorPageUp: "cursorPageUpSelect",
  cursorTop: "cursorTopSelect",
  cursorBottom: "cursorBottomSelect",
};

/** What was cut last, in any editor: Ctrl+Y puts it. The clipboard of the computer has it too. */
let killed = "";
const keep = (text: string) => {
  killed = text;
  void navigator.clipboard?.writeText(text).catch(() => undefined);
};

/** An editor with the keys of Emacs; what it returns hears a press and says whether it took it. */
export function emacsKeys(
  editor: monaco.editor.IStandaloneCodeEditor,
  { save, commands }: { save(): void; commands(): void },
): (event: KeyboardEvent) => boolean {
  let mark = false;
  let prefix = false;
  const run = (id: string) => editor.trigger("emacs", id, null);
  const cut = (range: monaco.IRange | null) => {
    const model = editor.getModel();
    if (!model || !range) return;
    keep(model.getValueInRange(range));
    editor.pushUndoStop();
    editor.executeEdits("emacs", [{ range, text: "" }]);
    editor.pushUndoStop();
    mark = false;
  };
  const toTheEnd = (): monaco.IRange | null => {
    const at = editor.getPosition();
    const model = editor.getModel();
    if (!at || !model) return null;
    const end = model.getLineMaxColumn(at.lineNumber);
    const last = at.lineNumber === model.getLineCount();
    return {
      startLineNumber: at.lineNumber,
      startColumn: at.column,
      // At the end of a line it is the line break that goes.
      endLineNumber: at.column === end && !last ? at.lineNumber + 1 : at.lineNumber,
      endColumn: at.column === end && !last ? 1 : end,
    };
  };
  const special: Readonly<Record<string, () => void>> = {
    "Ctrl+Space": () => {
      mark = true;
      const at = editor.getPosition();
      if (at) editor.setPosition(at);
    },
    "Ctrl+G": () => {
      mark = false;
      const at = editor.getPosition();
      if (at) editor.setPosition(at);
    },
    "Ctrl+K": () => cut(toTheEnd()),
    "Ctrl+W": () => cut(editor.getSelection()),
    "Alt+W": () => {
      const range = editor.getSelection();
      const model = editor.getModel();
      if (range && model) keep(model.getValueInRange(range));
      special["Ctrl+G"]?.();
    },
    "Ctrl+Y": () => {
      mark = false;
      editor.trigger("emacs", "type", { text: killed });
    },
    "Ctrl+L": () => {
      const at = editor.getPosition();
      if (at) editor.revealLineInCenter(at.lineNumber);
    },
    "Alt+X": commands,
  };
  const afterX: Readonly<Record<string, () => void>> = {
    "Ctrl+S": save,
    U: () => run("undo"),
    H: () => run("editor.action.selectAll"),
  };
  return (event) => {
    if (!editor.hasTextFocus()) return false;
    const chord = chordOf(event);
    if (chord === undefined) return false;
    if (prefix) {
      prefix = false;
      afterX[chord]?.();
      return true;
    }
    if (chord === "Ctrl+X") {
      prefix = true;
      return true;
    }
    const own = special[chord];
    if (own !== undefined) {
      own();
      return true;
    }
    const does = DOES[chord];
    if (does === undefined) {
      // Something was written: what was marked is no longer a selection to go on with.
      if (!event.ctrlKey && !event.altKey && event.key.length === 1) mark = false;
      return false;
    }
    if (/undo|delete/.test(does)) mark = false;
    run(mark ? (SELECTS[does] ?? does) : does);
    return true;
  };
}
