import { definitionsPlace, openCitation, openKqMacro } from "@kinquiria/formats";
import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { type RefObject, useCallback, useRef, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { i18n } from "../../i18n/language";
import type { IconName } from "../../ui/Icon";
import { pathBetween } from "../../ui/paths";
import type { TextEditorHandle } from "../../ui/TextEditor";
import type { HostApi } from "../types";
import { type CiteOption, citeOption } from "./citations";
import type { InsertKind } from "./InsertDialog";
import { windowsFor } from "./insertKinds";
import {
  commandOffers,
  endOfRenamed,
  nameOffers,
  type Offer,
  openArgument,
  openEnvironment,
  packagePlace,
  preambleFor,
  toSnippet,
} from "./latex-offers";
import { CLASSES, COMMANDS, ENVIRONMENTS, PACKAGES, PIECES } from "./latex-words";
import { choicesOf, filtered, type PickerKind, type RowView } from "./references";
import { typedCommand } from "./typedCommand";

/** A row of the list: something to write, or the window of Insert, to search and to look at what is chosen. */
export type Choice =
  | { readonly option: CiteOption; readonly icon: IconName; readonly offer?: Offer }
  | { readonly window: InsertKind };

const disabled = (row: Choice | undefined): boolean =>
  row !== undefined && "option" in row && row.option.disabled === true;

/** What the list needs of the manuscript, as it is when it is asked. */
export interface Around {
  /** The folder of the main file: the paths of LaTeX begin there. */
  readonly folder: string;
  /** Whether the pieces ready to fill in are offered (Settings › Writing). */
  readonly pieces: boolean;
  readonly labels: readonly { readonly name: string; readonly hint: string }[];
}

const PICTURE_FILES = "*.{pdf,PDF,png,PNG,jpg,JPG,jpeg,JPEG,eps,EPS}";
const PICTURES = /\.(pdf|png|jpe?g|eps)$/i;

/** An offer of LaTeX as a row: what it needs is said, because its line of the preamble is written too. */
const offerRow = (offer: Offer): Choice => ({
  offer,
  icon: offer.piece ? "layers" : "code",
  option: {
    key: offer.key,
    hint: offer.hint,
    ...(offer.needs === undefined
      ? {}
      : { title: i18n._(msg`${offer.hint}. It needs the package ${offer.needs}.`) }),
  },
});

interface Open {
  /** The macro whose argument is being typed; "cite" for a citation. */
  readonly list: string;
  readonly rows: readonly Choice[];
  readonly selected: number;
  /** 1-based column where the key being typed starts, and what has been typed of it. */
  readonly column: number;
  readonly query: string;
  readonly top: number;
}

/** What each `kq` macro completes: the types of reference it takes (`kqcaption` takes the title of a figure or of a table). */
const KQ_LISTS: Record<string, readonly PickerKind[]> = {
  kqfigure: ["figure"],
  kqtable: ["table"],
  kqcaption: ["figure", "table"],
  kqvalue: ["value"],
  kqcite: ["passage"],
  kqnote: ["note"],
};
const ICONS: Record<PickerKind, IconName> = {
  figure: "image",
  table: "table",
  value: "list-checks",
  passage: "text-quote",
  note: "sticky-note",
};

/** One row of a `kq` list: the id and, at the end, the value or the title; why it cannot go in, for one that cannot. */
const kqOption = (row: RowView): CiteOption => ({
  key: row.key,
  // The name of a number of a table says nothing: what it is of does.
  hint:
    row.reason ??
    (row.value === undefined || row.title === row.key
      ? (row.value ?? row.title)
      : `${row.value} · ${row.title}`),
  ...(row.insertion === undefined ? { disabled: true } : {}),
});

/** What the window of Insert takes the place of. */
export interface Typed {
  /** How many characters before the caret. */
  readonly length: number;
  /** What was typed of a name inside a command that is already there; absent when the command itself was being typed. */
  readonly name?: string;
}

/**
 * The list the editor opens while a key is being typed (files-manuscript.html #complete): after `\cite{` it asks the project's
 * libraries (`library.sources`, filtered by what has been typed) and offers their references; Enter or Tab writes the one
 * selected. Its last row opens the window of Insert, where the reference is searched and looked at. After `\kqfigure{`, `\kqtable{`, `\kqcaption{`, `\kqvalue{` and `\kqcite{` it offers what the project keeps of that type.
 * After `\\` alone, or the first letters of a name, it offers what only this application can put in, and after it the pieces
 * and the commands of LaTeX; after `\begin{`, `\ref{`, `\usepackage{` and the like, the names that go there (ADR-0111).
 */
export function useCompletions(
  host: HostApi,
  editor: RefObject<TextEditorHandle | null>,
  onWindow: (kind: InsertKind, typed: Typed) => void,
  around: RefObject<Around>,
) {
  const [open, setOpen] = useState<Open>();
  const asked = useRef(0);
  /** The version of the text and what was before the caret when it was last looked at. */
  const seen = useRef({ version: 1, before: "" });
  /** The text before the caret that was just written from the list, or that the person closed it on: it does not open again there. */
  const settled = useRef<string>(undefined);
  /** What the project keeps of the macro being typed: read once per list, and filtered here at each key. */
  const held = useRef<{ list: string; rows: Promise<readonly RowView[]> }>(undefined);
  const forget = useCallback(() => {
    held.current = undefined;
  }, []);
  useEvent("files.changed", forget);
  useEvent("ledger.changed", forget);

  const close = useCallback(() => {
    asked.current++;
    setOpen(undefined);
  }, []);

  /**
   * Looks at the caret and opens, updates or closes the list; the editor calls it on every move of the caret. A press on a key
   * shows what it stands for: it opens no list.
   */
  const refresh = useCallback(
    (pressed?: boolean) => {
      const caret = editor.current?.caret();
      const cite = caret && openCitation(caret.before);
      const macro = caret && !cite ? openKqMacro(caret.before) : undefined;
      const command =
        caret && !cite && !macro ? typedCommand(caret.before, caret.after) : undefined;
      const argument = caret && !cite && !macro ? openArgument(caret.before) : undefined;
      const version = editor.current?.version() ?? 1;
      const { current: last } = seen;
      seen.current = { version, before: caret?.before ?? "" };
      if (caret && (command !== undefined || argument !== undefined)) {
        // They are offered to who writes. Who only goes through what is written gets no list over it.
        if (version === last.version) return caret.before === last.before ? undefined : close();
        if (caret.before === settled.current) return close();
        const ask = ++asked.current;
        const query = command ?? argument?.query ?? "";
        const draw = (rows: readonly Choice[]) => {
          if (ask !== asked.current) return;
          setOpen(
            rows.length === 0
              ? undefined
              : {
                  list: command === undefined ? "names" : "insert",
                  rows,
                  selected: 0,
                  column: caret.column - query.length - (command === undefined ? 0 : 1),
                  query,
                  top: caret.top,
                },
          );
        };
        // A press on what is written opens nothing.
        if (pressed) {
          settled.current = caret.before;
          return close();
        }
        const { folder, pieces, labels } = around.current;
        const text = editor.current?.text() ?? "";
        const at = editor.current?.offset() ?? 0;
        const say = (words: MessageDescriptor) => i18n._(words);
        if (command !== undefined) {
          // Without what is being typed, which would offer itself.
          const rest = text.slice(0, at - command.length - 1) + text.slice(at);
          const windows = windowsFor(command).map((window) => ({ window }));
          const offers = commandOffers(command, {
            pieces: pieces ? PIECES : [],
            commands: COMMANDS,
            text: rest,
            say,
            own: i18n._(msg`In this manuscript`),
          });
          const rows = offers.map(offerRow);
          // A command that is whole is what the person wrote: Enter must not put another thing there.
          return draw(
            offers[0]?.key === `\\${command}`
              ? [...rows.slice(0, 1), ...windows, ...rows.slice(1)]
              : [...windows, ...rows],
          );
        }
        switch (argument?.of) {
          case "environment":
            return draw(nameOffers("environment", query, ENVIRONMENTS, say, text).map(offerRow));
          case "package":
            return draw(nameOffers("package", query, PACKAGES, say).map(offerRow));
          case "class":
            return draw(nameOffers("class", query, CLASSES, say).map(offerRow));
          case "end": {
            const name = openEnvironment(text.slice(0, at));
            const hint = i18n._(msg`Ends the one that is open`);
            return draw(
              name?.startsWith(query) ? [offerRow({ key: name, hint, body: `${name}}‹0›` })] : [],
            );
          }
          case "label": {
            const low = query.toLowerCase();
            return draw(
              labels
                .filter(({ name }) => name.toLowerCase().includes(low))
                .map((option) => ({
                  icon: "hash",
                  option: { key: option.name, hint: option.hint },
                })),
            );
          }
          default: {
            const wanted = argument?.of === "picture" ? PICTURES : /\.tex$/i;
            const typed = query.slice(query.lastIndexOf("/") + 1);
            const only = argument?.of === "picture" ? PICTURE_FILES : "*.tex";
            host.request("files.find", { query: typed, limit: 50, only }).then(
              ({ files }) =>
                draw(
                  files
                    .filter(({ path }) => wanted.test(path))
                    .map(({ path }) => ({
                      icon: argument?.of === "picture" ? "image" : "file-code",
                      option: { key: pathBetween(folder, path), hint: "" },
                    })),
                ),
              () => draw([]),
            );
            return;
          }
        }
      }
      if (!caret || (!cite && !macro)) {
        held.current = undefined;
        settled.current = undefined;
        return close();
      }
      if (pressed) settled.current = caret.before;
      if (caret.before === settled.current) return close();
      const ask = ++asked.current;
      const { from, query } = cite ?? macro ?? { from: 0, query: "" };
      const show = (
        list: string,
        icon: IconName,
        options: readonly CiteOption[],
        windows: readonly InsertKind[],
      ) => {
        if (ask !== asked.current) return;
        const rows: Choice[] = [
          ...options.map((option) => ({ option, icon })),
          ...windows.map((window) => ({ window })),
        ];
        setOpen(
          rows.length === 0
            ? undefined
            : {
                list,
                rows,
                selected: Math.max(
                  0,
                  rows.findIndex((row) => !disabled(row)),
                ),
                column: from + 1,
                query,
                top: caret.top,
              },
        );
      };
      const failed = () => {
        held.current = undefined;
        if (ask === asked.current) setOpen(undefined);
      };
      if (cite) {
        host
          .request("library.sources", { filter: cite.query, limit: 8 })
          .then(({ rows }) => show("cite", "quote", rows.map(citeOption), ["citation"]), failed);
        return;
      }
      if (!macro) return;
      const kinds = KQ_LISTS[macro.macro] ?? [];
      if (held.current?.list !== macro.macro)
        held.current = {
          list: macro.macro,
          rows: Promise.all(
            kinds.map((type) => host.request("manuscript.references", { type }).then(choicesOf)),
          ).then((lists) => lists.flat()),
        };
      held.current.rows.then(
        (rows) =>
          show(
            macro.macro,
            ICONS[kinds[0] ?? "figure"],
            filtered(rows, macro.query).map(kqOption),
            // A caption is of a figure or of a table: there is not one window for both.
            kinds.length === 1 ? kinds : [],
          ),
        failed,
      );
    },
    [host, editor, close, around],
  );

  const pick = useCallback(
    (index: number) => {
      const row = open?.rows[index];
      const caret = editor.current?.caret();
      const chosen = row !== undefined && "option" in row ? row.option : undefined;
      const window = row !== undefined && "window" in row ? row.window : undefined;
      // The answer to the last key may be on its way: the list is still that of the text before it.
      const typed =
        open &&
        caret?.before
          .slice(open.column - 1)
          .trimStart()
          // The column of a command is that of its backslash, which is not of its name.
          .replace(open.list === "insert" ? /^\\/ : "", "");
      if (open && caret && window) {
        settled.current = caret.before;
        close();
        onWindow(window, {
          length: caret.column - open.column,
          ...(open.list === "insert" ? {} : { name: typed ?? open.query }),
        });
        return;
      }
      // A key chosen for other words than those typed would cite another work.
      if (!open || !caret || !chosen || chosen.disabled || typed !== open.query) return;
      const offer = row !== undefined && "offer" in row ? row.offer : undefined;
      if (offer !== undefined) {
        const text = editor.current?.text() ?? "";
        const place = offer.needs === undefined ? undefined : definitionsPlace(text);
        const line = place === undefined ? "" : preambleFor(offer.needs ?? "", offer.body, text);
        const at = editor.current?.offset() ?? 0;
        const begin = at - (caret.column - open.column) - "\\begin{".length;
        // What is left of the name and its brace, when the environment was there already.
        const left = /^[^{}\s]*/.exec(caret.after)?.[0].length ?? 0;
        const end =
          open.list === "names" && offer.body.includes("\\end{")
            ? endOfRenamed(text, begin, at + left)
            : undefined;
        const rest = caret.after.slice(left);
        const renames =
          open.list === "names" &&
          offer.body.includes("\\end{") &&
          (end !== undefined || rest.replace(/^\}/, "").trim() !== "");
        if (renames) {
          settled.current = caret.before.slice(0, open.column - 1) + offer.key;
          close();
          editor.current?.insertSnippet(toSnippet(offer.key), {
            over: caret.column - open.column,
            after: left,
            also: [
              ...(end === undefined ? [] : [{ ...end, text: offer.key }]),
              ...(place === undefined || line === ""
                ? []
                : [{ offset: packagePlace(offer.needs ?? "", text, place.offset), text: line }]),
            ],
          });
          return;
        }
        settled.current = undefined;
        close();
        editor.current?.insertSnippet(toSnippet(offer.body), {
          over: caret.column - open.column,
          // The editor closes a brace by itself: what is written has its own.
          after:
            open.list === "names" && offer.body.includes("}")
              ? left + (rest[0] === "}" ? 1 : 0)
              : 0,
          ...(place === undefined || line === ""
            ? {}
            : {
                also: [{ offset: packagePlace(offer.needs ?? "", text, place.offset), text: line }],
              }),
        });
        return;
      }
      settled.current = caret.before.slice(0, open.column - 1) + chosen.key;
      close();
      editor.current?.replaceBeforeCaret(open.column, chosen.key);
    },
    [open, editor, close, onWindow],
  );

  /** Keys the list takes while it is open; the editor leaves them alone. */
  const onKey = useCallback(
    (event: KeyboardEvent): boolean => {
      if (!open || event.ctrlKey || event.metaKey || event.altKey) return false;
      const count = open.rows.length;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const way = event.key === "ArrowDown" ? 1 : -1;
        // A row of a `kq` list that cannot be inserted is passed over.
        let next = open.selected;
        for (let tries = 0; tries < count; tries++) {
          next = (next + way + count) % count;
          if (!disabled(open.rows[next])) break;
        }
        setOpen({ ...open, selected: next });
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        const row = open.rows[open.selected];
        const written = editor.current?.caret()?.before.slice(open.column - 1);
        if (event.key === "Enter" && row && "offer" in row && row.offer?.body === written) {
          // It is written whole already: Enter is a new line.
          close();
          return false;
        }
        pick(open.selected);
        return true;
      }
      if (event.key === "Escape") {
        settled.current = editor.current?.caret()?.before;
        close();
        return true;
      }
      return false;
    },
    [open, pick, editor, close],
  );

  /** What was just written from the window is not completed again. */
  const settle = useCallback(() => {
    settled.current = editor.current?.caret()?.before;
    close();
  }, [editor, close]);

  return { open, refresh, pick, onKey, settle };
}
