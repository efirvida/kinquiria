import { msg } from "@lingui/core/macro";
import { toggleMark } from "prosemirror-commands";
import type { Command, EditorState } from "prosemirror-state";
import {
  addColumnAfter,
  addColumnBefore,
  addRowAfter,
  addRowBefore,
  deleteColumn,
  deleteRow,
  deleteTable,
  isInTable,
} from "prosemirror-tables";
import { i18n } from "../../../i18n/language";
import type { MenuRow } from "../../../ui/Menu";
import type { PageHandle } from "./PageEditor";
import { pageSchema } from "./schema";

const { marks } = pageSchema;

/** The right-click menu of the page: what a word processor has. In a table its rows and columns come first. */
export function pageRows(
  page: PageHandle,
  state: EditorState,
  find: () => void,
): readonly MenuRow[] {
  const run = (command: Command) => () => void page.run(command);
  const copied = (act: "cut" | "copy") => () => {
    page.focus();
    document.execCommand(act);
  };
  const row = (label: ReturnType<typeof msg>, command: Command): MenuRow => ({
    label: i18n._(label),
    run: run(command),
  });
  return [
    { label: i18n._(msg`Cut`), keys: "Ctrl+X", run: copied("cut") },
    { label: i18n._(msg`Copy`), keys: "Ctrl+C", run: copied("copy") },
    { label: i18n._(msg`Paste`), keys: "Ctrl+V", run: () => page.paste(false) },
    {
      label: i18n._(msg`Paste as plain text`),
      keys: "Ctrl+Shift+V",
      run: () => page.paste(true),
    },
    "-",
    ...(isInTable(state)
      ? ([
          {
            label: i18n._(msg`Row`),
            sub: [
              row(msg`Add one above`, addRowBefore),
              row(msg`Add one below`, addRowAfter),
              row(msg`Remove it`, deleteRow),
            ],
          },
          {
            label: i18n._(msg`Column`),
            sub: [
              row(msg`Add one before`, addColumnBefore),
              row(msg`Add one after`, addColumnAfter),
              row(msg`Remove it`, deleteColumn),
            ],
          },
          row(msg`Remove the table`, deleteTable),
          "-",
        ] satisfies MenuRow[])
      : []),
    { label: i18n._(msg`Bold`), keys: "Ctrl+B", run: run(toggleMark(marks.strong)) },
    { label: i18n._(msg`Emphasis`), keys: "Ctrl+I", run: run(toggleMark(marks.em)) },
    { label: i18n._(msg`Link…`), keys: "Ctrl+K", run: () => page.link() },
    "-",
    { label: i18n._(msg`Find`), keys: "Ctrl+F", run: find },
  ];
}
