import { msg } from "@lingui/core/macro";
import { i18n } from "../../../i18n/language";
import type { MenuRow } from "../../../ui/Menu";
import type { TextEditorHandle } from "../../../ui/TextEditor";

const TABLE = "| A | B |\n| --- | --- |\n|  |  |";

/** The marks of Markdown, for the right-click menu; the ones with a key also answer to it. */
const FORMATS: readonly {
  readonly label: ReturnType<typeof msg>;
  readonly key?: string;
  run(editor: TextEditorHandle): void;
}[] = [
  { label: msg`Bold`, key: "b", run: (editor) => editor.wrap("**", "**") },
  { label: msg`Emphasis`, key: "i", run: (editor) => editor.wrap("*", "*") },
  { label: msg`Heading`, run: (editor) => editor.prefixLines("## ") },
  { label: msg`List`, run: (editor) => editor.prefixLines("- ") },
  { label: msg`Table`, run: (editor) => editor.insert(TABLE, { block: true }) },
  { label: msg`Link…`, key: "k", run: (editor) => editor.wrap("[", "](https://)") },
];

export const formatRow = (editor: TextEditorHandle): MenuRow => ({
  label: i18n._(msg`Format`),
  sub: FORMATS.map(({ label, key, run }) => ({
    label: i18n._(label),
    ...(key === undefined ? {} : { keys: `Ctrl+${key.toUpperCase()}` }),
    run: () => run(editor),
  })),
});

export function runFormatKey(event: KeyboardEvent, editor: TextEditorHandle): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return false;
  const format = FORMATS.find(({ key }) => key === event.key.toLowerCase());
  format?.run(editor);
  return format !== undefined;
}
