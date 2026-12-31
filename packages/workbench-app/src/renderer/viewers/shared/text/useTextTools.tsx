import { useLingui } from "@lingui/react/macro";
import { type ReactNode, type RefObject, useEffect, useState, useSyncExternalStore } from "react";
import { getAppearance, subscribeAppearance } from "../../../appearance/appearance";
import { LANGUAGES, type LanguageDef, languageOf, nameOf } from "../../../languages";
import { Menu, type MenuRow } from "../../../ui/Menu";
import { ofProject } from "../../../ui/of-project";
import type { TextEditorHandle } from "../../../ui/TextEditor";
import { eolOf, kindOfText, lineCount, linesAndSize } from "../../index";
import type { DocumentHandle, GoTo, LiveContributions, TextHost } from "../../types";
import { askRow } from "../askRow";
import { encodingRow } from "../encodingRow";
import { useContribution } from "../useContribution";
import { formatRow, runFormatKey } from "./format";
import { type Indent, indentOf, spacesOf } from "./indent";

/** How a text is shown, as the person left it; it lasts while the application is open, and is not written in the file. */
interface TextView {
  readonly wrap?: boolean;
  readonly language?: string;
  readonly indent?: Indent;
}
const views = ofProject(new Map<string, TextView>());

/** What a viewer with more to offer than a text puts around it, over what any text has. */
export interface TextToolsMore {
  readonly live: Partial<LiveContributions>;
  /** The nodes in `live`, each made with `useMemo` (`useContribution`). */
  readonly nodes: readonly unknown[];
  /** All of `live` that is not a node, as text. */
  readonly key: string;
}

/**
 * What every text of Files has around it, whichever viewer shows it: the "…" and the right-click menu, the menu of the
 * status bar (place, language, indentation, line endings) and the keys that go with them.
 */
export function useTextTools({
  document,
  host,
  text,
  editor,
  shown,
  modes,
  menuName,
  kindName,
  facts,
  goTo,
  wrap = languageOf(document.path).id === "markdown",
  more,
  rows = [],
  asks,
  page,
}: {
  document: DocumentHandle;
  host: TextHost;
  /** The text on screen, which for one that only opens for reading is not the document's. */
  text: string;
  editor: RefObject<TextEditorHandle | null>;
  /** The text is on screen as text: what acts on the editor is offered. */
  shown: boolean;
  modes?: LiveContributions["modes"] | undefined;
  menuName?: string | undefined;
  kindName?: string | undefined;
  facts?: Pick<LiveContributions, "size" | "facts" | "columns"> | undefined;
  goTo?: GoTo | undefined;
  /** Whether long lines start wrapped, as prose is written: Markdown and a manuscript do. */
  wrap?: boolean;
  more?: TextToolsMore | undefined;
  /** Rows of the right-click menu of this kind of text, before the search. */
  rows?: readonly MenuRow[] | undefined;
  /** What the agent can be asked of this kind of text, in place of what any text has. */
  asks?: readonly string[] | undefined;
  /** The text drawn as a page that is written in: what its own right-click menu has. */
  page?: { rows(): readonly MenuRow[]; selected(): string; focus(): void } | undefined;
}): {
  /** What the editor is given. */
  editorProps: {
    language: LanguageDef;
    wrap: boolean;
    tabSize: number;
    tabs: boolean;
    handle: RefObject<TextEditorHandle | null>;
    onContextMenu(at: { x: number; y: number }): void;
    onKey(event: KeyboardEvent): boolean;
    onReady(): void;
  };
  contextMenu: ReactNode;
  /** The menu of the page. */
  openMenu(at: { x: number; y: number }): void;
} {
  const { t } = useLingui();
  const { path } = document;
  const locked = document.text === undefined;
  // Without a choice for this file it is as the person has every editor.
  const look = useSyncExternalStore(subscribeAppearance, getAppearance);
  const [view, setView] = useState<TextView>(() => views.get(path) ?? {});
  const wrapped = view.wrap ?? (wrap && look.wrap);
  const change = (next: Partial<TextView>) => {
    const now = { ...view, ...next };
    views.set(path, now);
    setView(now);
  };
  const [context, setContext] = useState<{ x: number; y: number; onPage?: boolean }>();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (shown && ready && goTo?.line !== undefined) editor.current?.goToLine(goTo.line);
  }, [shown, ready, goTo, editor]);
  useEffect(() => {
    if (!shown) setReady(false);
  }, [shown]);

  const language =
    LANGUAGES.find((candidate) => candidate.id === view.language) ?? languageOf(path);
  const indent = view.indent ?? indentOf(text, spacesOf(language.id, look.tabSize));
  const eol = eolOf(text);
  const markdown = language.id === "markdown";
  const act = editor.current;

  const wrapRow: MenuRow = {
    label: t`Wrap long lines`,
    keys: "Alt+Z",
    checked: wrapped,
    run: () => change({ wrap: !wrapped }),
  };
  /** Without it the keyboard alone cannot leave the text. */
  const tabRow = (): MenuRow => ({
    label: t`Tab leaves the text`,
    keys: "Ctrl+M",
    checked: editor.current?.tabLeaves() ?? false,
    run: () => editor.current?.run("tabLeaves"),
  });
  const findRow: MenuRow = {
    label: t`Find and replace`,
    keys: "Ctrl+F",
    run: () => editor.current?.run(locked ? "find" : "findReplace"),
  };
  const eolRow: MenuRow = {
    label: t`Line endings`,
    sub: (["LF", "CRLF"] as const).map((value) => ({
      label: value,
      radio: true,
      checked: value === eol,
      run: () =>
        editor.current
          ? editor.current.setEol(value)
          : document.setText(text.replace(/\r?\n/g, value === "CRLF" ? "\r\n" : "\n")),
    })),
  };
  const tasks = asks ?? [t`Explain it`, t`Make it clearer`, t`Check it against its sources`];
  const kindRows = (): readonly MenuRow[] => [
    { label: t`Go to line…`, keys: "Ctrl+G", run: () => editor.current?.run("goToLine") },
    "-",
    {
      label: t({ message: "Language", context: "of code" }),
      sub: LANGUAGES.map((one) => ({
        label: nameOf(one),
        radio: true,
        checked: one.id === language.id,
        run: () => change({ language: one.id }),
      })),
    },
    ...(locked
      ? []
      : [
          {
            label: t`Indentation`,
            sub: (
              [
                [2, t`2 spaces`],
                [4, t`4 spaces`],
                ["tab", t`Tabs`],
              ] as const
            ).map(([value, label]) => ({
              label,
              radio: true,
              checked: value === indent,
              run: () => change({ indent: value }),
            })),
          },
          encodingRow(document),
          eolRow,
        ]),
  ];
  const kind = kindOfText(
    document,
    view.language === undefined && kindName !== undefined ? kindName : nameOf(language),
  );
  const size = document.text === undefined && text !== "" ? document.read.bytes : undefined;
  const live: LiveContributions = {
    ...(modes ? { modes } : {}),
    ...(size === undefined ? {} : { size: linesAndSize(lineCount(text), size) }),
    ...facts,
    kind: shown
      ? { text: kind, title: t`Place in the text and kind of file`, rows: kindRows }
      : {
          text: kind,
          ...(locked
            ? {}
            : { title: t`Kind of file`, rows: () => [encodingRow(document), eolRow] }),
        },
    menu: {
      name: menuName ?? t`More for this file`,
      rows: (own) => [
        ...(shown ? [findRow, wrapRow, tabRow(), "-" as const] : []),
        own.openIn,
        ...own.openAs,
        "-",
        own.compare,
        own.copyPath,
        ...(shown
          ? [
              {
                label: t`All commands of the editor`,
                keys: "Ctrl+Shift+P",
                run: () => editor.current?.run("commands"),
              },
            ]
          : []),
        askRow(tasks, (task) => host.ask(task, editor.current?.selected())),
      ],
    },
  };
  useContribution(
    host,
    { ...live, ...more?.live },
    `${JSON.stringify(live)} ${more?.key ?? ""}`,
    more?.nodes,
  );

  const contextRows = (): readonly MenuRow[] => {
    const ask = askRow(tasks, (task) =>
      host.ask(
        task,
        (context?.onPage ? page?.selected() : act?.selected()) || window.getSelection()?.toString(),
      ),
    );
    if (context?.onPage && page && !locked) return [...page.rows(), "-", ask];
    const copy: MenuRow = {
      label: t`Copy`,
      keys: "Ctrl+C",
      run: () =>
        shown && !context?.onPage ? act?.run("copy") : void window.document.execCommand("copy"),
    };
    if (!shown || !act || context?.onPage) return [copy, "-", ask];
    if (locked) return [copy, "-", { ...findRow, label: t`Find` } as MenuRow, "-", ask];
    return [
      { label: t`Cut`, keys: "Ctrl+X", run: () => act.run("cut") },
      copy,
      { label: t`Paste`, keys: "Ctrl+V", run: () => act.run("paste") },
      "-",
      ...rows,
      findRow,
      {
        label: t`Change every one like this`,
        keys: "Ctrl+F2",
        run: () => act.run("changeAll"),
      },
      ...(markdown ? [formatRow(act)] : []),
      "-",
      ask,
    ];
  };

  return {
    editorProps: {
      language,
      wrap: wrapped,
      tabSize: indent === "tab" ? look.tabSize : indent,
      tabs: indent === "tab",
      handle: editor,
      onContextMenu: setContext,
      onReady: () => setReady(true),
      onKey: (event) => {
        if (event.altKey && !event.ctrlKey && event.key.toLowerCase() === "z") {
          change({ wrap: !wrapped });
          return true;
        }
        return markdown && !locked && editor.current !== null
          ? runFormatKey(event, editor.current)
          : false;
      },
    },
    openMenu: (at) => setContext({ ...at, onPage: true }),
    contextMenu: context && (
      <Menu
        label={t`Text`}
        rows={contextRows()}
        at={context}
        onClose={(refocus) => {
          setContext(undefined);
          if (refocus) (context.onPage ? page : editor.current)?.focus();
        }}
      />
    ),
  };
}
