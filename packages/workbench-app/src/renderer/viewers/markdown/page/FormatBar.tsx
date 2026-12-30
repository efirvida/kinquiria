import { useLingui } from "@lingui/react/macro";
import { toggleMark } from "prosemirror-commands";
import type { EditorState } from "prosemirror-state";
import { type RefObject, useState } from "react";
import { Menu, type MenuRow } from "../../../ui/Menu";
import { ToolBar } from "../../shared/ToolBar";
import { addTable, hasMark, listOf, type Style, setList, setStyle, styleOf } from "./commands";
import type { PageHandle } from "./PageEditor";
import { pageSchema } from "./schema";

const { marks } = pageSchema;

/** How the words of the page are, and what is put in it (files-text.html #markdown). */
export function FormatBar({
  state,
  page,
}: {
  state: EditorState | undefined;
  page: RefObject<PageHandle | null>;
}) {
  const { t } = useLingui();
  const [under, setUnder] = useState<HTMLButtonElement>();
  const style = state ? styleOf(state) : "text";
  const list = state && listOf(state);
  const on = (type: (typeof marks)[keyof typeof marks]) =>
    state !== undefined && hasMark(state, type);
  const run = (command: Parameters<PageHandle["run"]>[0]) => () => void page.current?.run(command);
  const names: Record<Style, string> = {
    text: t`Text`,
    h1: t`Heading 1`,
    h2: t`Heading 2`,
    h3: t`Heading 3`,
    h4: t`Heading 4`,
    h5: t`Heading 5`,
    h6: t`Heading 6`,
    quote: t`Quote`,
    code: t`Block of code`,
  };
  const row = (one: Style, keys?: string): MenuRow => ({
    label: names[one],
    radio: true,
    checked: one === style,
    ...(keys === undefined ? {} : { keys }),
    run: run(setStyle(one)),
  });
  return (
    <>
      <ToolBar
        label={t`Format`}
        groups={[
          [
            {
              id: "style",
              icon: "chevron-down",
              name: names[style],
              tip: t`What this paragraph is`,
              opened: under !== undefined,
              run: setUnder,
            },
          ],
          [
            {
              id: "bold",
              icon: "bold",
              name: t`Bold`,
              tip: t`Bold (Ctrl+B)`,
              pressed: on(marks.strong),
              run: run(toggleMark(marks.strong)),
            },
            {
              id: "italic",
              icon: "italic",
              name: t`Emphasis`,
              tip: t`Emphasis (Ctrl+I)`,
              pressed: on(marks.em),
              run: run(toggleMark(marks.em)),
            },
            {
              id: "code",
              icon: "code",
              name: t`Code`,
              tip: t`Code inside the words`,
              pressed: on(marks.code),
              run: run(toggleMark(marks.code)),
            },
            {
              id: "link",
              icon: "link",
              name: t`Link`,
              tip: t`Link (Ctrl+K)`,
              pressed: on(marks.link),
              run: () => page.current?.link(),
            },
          ],
          [
            {
              id: "list",
              icon: "list",
              name: t`List`,
              tip: t`List (Ctrl+Shift+8)`,
              pressed: list === "list",
              run: run(setList("list")),
            },
            {
              id: "numbers",
              icon: "list-numbers",
              name: t`Numbered list`,
              tip: t`Numbered list (Ctrl+Shift+7)`,
              pressed: list === "numbers",
              run: run(setList("numbers")),
            },
            {
              id: "tasks",
              icon: "list-checks",
              name: t`Tasks`,
              tip: t`List of tasks (Ctrl+Shift+9)`,
              pressed: list === "tasks",
              run: run(setList("tasks")),
            },
          ],
          [
            {
              id: "table",
              icon: "table",
              name: t`Table`,
              tip: t`Put a table here`,
              run: run(addTable),
            },
            {
              id: "formula",
              icon: "sigma",
              name: t`Formula`,
              tip: t`Put a formula here`,
              run: () => page.current?.formula(),
            },
          ],
        ]}
      />
      {under && (
        <Menu
          label={t`What this paragraph is`}
          rows={[
            row("text", "Ctrl+Alt+0"),
            row("h1", "Ctrl+Alt+1"),
            row("h2", "Ctrl+Alt+2"),
            row("h3", "Ctrl+Alt+3"),
            "-",
            row("quote"),
            row("code"),
          ]}
          at={{ opener: under }}
          onClose={(refocus) => {
            setUnder(undefined);
            if (refocus) page.current?.focus();
          }}
        />
      )}
    </>
  );
}
