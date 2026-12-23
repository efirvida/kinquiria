import { type RefObject, useCallback, useRef, useState } from "react";
import type { TextEditorHandle } from "../../ui/TextEditor";
import { type HelpText, helpText } from "./helptext";
import type { HelpAnswer } from "./python";

/** The help that is open: its text, and whether all of it is shown. */
export interface OpenHelp {
  readonly help: HelpText;
  readonly all: boolean;
}

/**
 * Shift+Tab in code (Jupyter's): after some text on the line it asks the kernel what the name at the caret is, and pressed again it shows
 * all of it; at the start of the line it takes an indent away, which is the editor's. Any other key closes the help.
 */
export function useNameHelp(
  editor: RefObject<TextEditorHandle | null>,
  ask: ((cursor: number) => Promise<HelpAnswer | undefined>) | undefined,
): {
  helping: OpenHelp | undefined;
  /** True when the key was the help's. */
  onKey(event: KeyboardEvent): boolean;
} {
  const [helping, setHelping] = useState<OpenHelp>();
  const open = useRef(helping);
  open.current = helping;
  const asking = useRef(ask);
  asking.current = ask;
  const onKey = useCallback(
    (event: KeyboardEvent) => {
      if (event.key === "Tab" && event.shiftKey && !event.ctrlKey && !event.altKey) {
        const caret = editor.current?.caret();
        const offset = editor.current?.offset();
        const question = asking.current;
        if (caret === undefined || offset === undefined || question === undefined) return false;
        if (caret.before.trim() === "") return false;
        const shown = open.current;
        if (shown !== undefined) setHelping({ help: shown.help, all: true });
        else
          void question(offset).then((answer) => {
            if (answer?.found === true && answer.text !== undefined)
              setHelping({ help: helpText(answer.text), all: false });
          });
        return true;
      }
      if (open.current !== undefined && event.key !== "Shift") {
        setHelping(undefined);
        // Escape closes the help and stays in the text.
        if (event.key === "Escape") return true;
      }
      return false;
    },
    [editor],
  );
  return { helping, onKey };
}
