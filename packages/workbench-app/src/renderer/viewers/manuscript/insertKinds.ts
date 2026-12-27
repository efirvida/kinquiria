import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { i18n } from "../../i18n/language";
import type { IconName } from "../../ui/Icon";
import type { InsertKind } from "./InsertDialog";

/** What only this application puts into a text, in the order every list of them has (files-manuscript.html, the bar, #complete-insert and Insert). */
export const INSERT_KINDS: readonly {
  readonly kind: InsertKind;
  readonly icon: IconName;
  /** On the bar, where the group says that it is put in. */
  readonly name: MessageDescriptor;
  readonly tip: MessageDescriptor;
  /** In a menu or a list. */
  readonly row: MessageDescriptor;
  readonly keys?: string;
  /** The commands a person who knows them would start to type. */
  readonly commands: readonly string[];
}[] = [
  {
    kind: "citation",
    icon: "quote",
    name: msg`Citation`,
    tip: msg`Insert a citation (Ctrl+Alt+C)`,
    row: msg`Citation…`,
    keys: "Ctrl+Alt+C",
    commands: ["cite"],
  },
  {
    kind: "passage",
    icon: "text-quote",
    name: msg`Passage`,
    tip: msg`Insert a passage you noted from a source`,
    row: msg`Passage from a source…`,
    commands: ["kqcite"],
  },
  {
    kind: "label",
    icon: "hash",
    name: msg`Label`,
    tip: msg`Insert a reference to a label`,
    row: msg`Reference to a label…`,
    commands: ["ref", "eqref"],
  },
  {
    kind: "value",
    icon: "list-checks",
    name: msg`Value`,
    tip: msg`Insert a value of a claim or of a table`,
    row: msg`Value…`,
    commands: ["kqvalue"],
  },
  {
    kind: "figure",
    icon: "image",
    name: msg`Figure`,
    tip: msg`Insert a figure you kept`,
    row: msg`Figure…`,
    commands: ["kqfigure"],
  },
  {
    kind: "table",
    icon: "table",
    name: msg`Table`,
    tip: msg`Insert a table you kept`,
    row: msg`Table…`,
    commands: ["kqtable"],
  },
  {
    kind: "note",
    icon: "sticky-note",
    name: msg`Note`,
    tip: msg`Insert the words of a note`,
    row: msg`Note…`,
    commands: ["kqnote"],
  },
];

/** The kinds whose name, or one of whose commands, starts with what was typed after the backslash. */
export const windowsFor = (typed: string): readonly InsertKind[] =>
  INSERT_KINDS.filter(({ name, commands }) =>
    [i18n._(name).toLowerCase(), ...commands].some((one) => one.startsWith(typed.toLowerCase())),
  ).map(({ kind }) => kind);
