import { msg } from "@lingui/core/macro";
import { i18n } from "../../i18n/language";
import type { MenuRow } from "../../ui/Menu";
import type { TextEditorHandle } from "../../ui/TextEditor";
import { askRow } from "../shared/askRow";
import type { HostRows } from "../types";
import type { InsertKind } from "./InsertDialog";
import { INSERT_KINDS } from "./insertKinds";
import type { TextObject } from "./objects";

/** What the pointer or the caret is on when the menu of the text opens: a mistake the checker found, an object, or the text. */
export type Target =
  | {
      readonly kind: "finding";
      readonly about: "spelling" | "grammar";
      readonly words: string;
      readonly fixes: readonly string[];
      /** What the dictionary would take; absent when the mistake is more than one word. */
      readonly word?: string | undefined;
    }
  | { readonly kind: "object"; readonly object: TextObject; readonly claim?: string | undefined }
  | { readonly kind: "text" };

export interface TextActions {
  readonly editor: TextEditorHandle | null;
  insert(kind: InsertKind): void;
  /** Chooses another one for the object the menu is about. */
  replace(kind: InsertKind): void;
  ask(task: string | undefined): void;
  /** Whether the project lets the agent put a text in another language (Settings › Writing). */
  readonly translates: boolean;
  /** Absent when there are no words to comment on. */
  comment: (() => void) | undefined;
  /** Takes the PDF to the line of the caret (SyncTeX). */
  showInPdf(): void;
  fix(text: string): void;
  /** Absent when the checker did not say what to hide. */
  ignoreHere?: (() => void) | undefined;
  ignoreRule(): void;
  addWord(): void;
  /** Shows the claim or the object in the Details. */
  show(kind: "claim" | "value" | "cite", name: string): void;
  openPdf(key: string): void;
  /** Absent when no file of the manuscript has the label. */
  toDefinition?: (() => void) | undefined;
  /** Shows it under the line, without leaving it. Absent when no file of the manuscript has the label. */
  peek?: (() => void) | undefined;
  toUses(label: string): void;
  /** Gives the label another name in every file of the manuscript; a sentence instead when it cannot be done now. */
  rename: ((label: string) => void) | string;
  /** Shows the theorem that proves the equation of the label, or asks which one does; absent for any other label. */
  equation?: { readonly tied: boolean; run(): void } | undefined;
  look(): void;
  /** Puts in its place what was kept since from the same cell; absent when nothing was. */
  useNewer?: (() => void) | undefined;
  /** Shows what the person wrote before this was put in another language; absent anywhere else. */
  ownText?: (() => void) | undefined;
  /** Absent when the project does not say what notebook made it. */
  openNotebook?: (() => void) | undefined;
}

/** The marks of LaTeX, for the menu; the ones with a key also answer to it. */
const MARKS = [
  { label: msg`Bold`, key: "b", before: "\\textbf{", after: "}" },
  { label: msg`Emphasis`, key: "i", before: "\\emph{", after: "}" },
  { label: msg`Monospace`, before: "\\texttt{", after: "}" },
  { label: msg`Formula in the line`, before: "$", after: "$" },
  { label: msg`Formula on its own line`, before: "\\[ ", after: " \\]" },
] as const;

/** Ctrl+B and Ctrl+I. */
export function runMarkKey(event: KeyboardEvent, editor: TextEditorHandle | null): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return false;
  const mark = MARKS.find((one) => "key" in one && one.key === event.key.toLowerCase());
  if (mark !== undefined) editor?.wrap(mark.before, mark.after);
  return mark !== undefined;
}

const formatRow = (editor: TextEditorHandle | null): MenuRow => ({
  label: i18n._(msg`Format`),
  sub: [
    ...MARKS.map((mark) => ({
      label: i18n._(mark.label),
      ...("key" in mark ? { keys: `Ctrl+${mark.key.toUpperCase()}` } : {}),
      run: () => editor?.wrap(mark.before, mark.after),
    })),
    "-",
    {
      label: i18n._(msg`Comment out with %`),
      keys: "Ctrl+/",
      run: () => editor?.run("toggleComment"),
    },
    {
      label: i18n._(msg`Paste without format`),
      keys: "Ctrl+Shift+V",
      run: () => editor?.run("paste"),
    },
  ],
});

const insertRow = (insert: (kind: InsertKind) => void): MenuRow => ({
  label: i18n._(msg`Insert`),
  sub: [
    ...INSERT_KINDS.map(({ kind, row, keys }) => ({
      label: i18n._(row),
      ...(keys === undefined ? {} : { keys }),
      run: () => insert(kind),
    })),
  ],
});

const asks = ({ ask, translates }: Pick<TextActions, "ask" | "translates">): MenuRow =>
  askRow(
    [
      i18n._(msg`Make it clearer`),
      ...(translates ? [i18n._(msg`Put it in English`)] : []),
      i18n._(msg`Correct the language`),
      i18n._(msg`Check it against its sources`),
      i18n._(msg`Find evidence in the library`),
      i18n._(msg`Explain it`),
    ],
    ask,
  );

/** The right-click menu of the text, by what is under the pointer (files-manuscript.html #menu-text and the others). */
export function textMenu(
  target: Target,
  act: TextActions,
): { readonly label: string; readonly rows: readonly MenuRow[] } {
  const { editor } = act;
  const copy: MenuRow = {
    label: i18n._(msg`Copy`),
    keys: "Ctrl+C",
    run: () => editor?.run("copy"),
  };
  const comment: MenuRow = {
    label: i18n._(msg`Comment…`),
    keys: "Ctrl+Alt+M",
    ...(act.comment === undefined
      ? { reason: i18n._(msg`There are no words here to comment on.`) }
      : { run: act.comment }),
  };
  const { ownText } = act;
  const own: readonly MenuRow[] =
    ownText === undefined ? [] : [{ label: i18n._(msg`Show the text you wrote`), run: ownText }];
  const inPdf: MenuRow = {
    label: i18n._(msg`Show in the PDF`),
    keys: "Ctrl+Alt+J",
    run: act.showInPdf,
  };
  /** A finding and a citation have no place of their own in the PDF to show (files-manuscript.html). */
  const plain: readonly MenuRow[] = ["-", copy, comment, ...own, asks(act)];
  const rest: readonly MenuRow[] = ["-", copy, comment, ...own, inPdf, asks(act)];
  if (target.kind === "finding") {
    const { words } = target;
    return {
      label:
        target.about === "spelling"
          ? i18n._(msg`Spelling: “${words}”`)
          : i18n._(msg`Grammar: “${words}”`),
      rows: [
        ...target.fixes.map((text) => ({ label: text, strong: true, run: () => act.fix(text) })),
        {
          label: i18n._(msg`Ignore it here`),
          ...(act.ignoreHere === undefined
            ? { reason: i18n._(msg`The checker has not said which sentence this is.`) }
            : { run: act.ignoreHere }),
        },
        { label: i18n._(msg`Ignore this rule in the project`), run: act.ignoreRule },
        {
          label: i18n._(msg`Add to the dictionary`),
          ...(target.word === undefined
            ? { reason: i18n._(msg`The dictionary takes one word, and this is more than one.`) }
            : { run: act.addWord }),
        },
        ...plain,
      ],
    };
  }
  if (target.kind === "object") {
    const { object, claim } = target;
    const { name } = object;
    if (object.kind === "value")
      return {
        label: i18n._(msg`Value ${name}`),
        rows: [
          ...(claim === undefined
            ? []
            : [{ label: i18n._(msg`Show claim ${claim}`), run: () => act.show("claim", claim) }]),
          { label: i18n._(msg`Where this value comes from`), run: () => act.show("value", name) },
          { label: i18n._(msg`Choose another value…`), run: () => act.replace("value") },
          ...rest,
        ],
      };
    if (object.kind === "cite")
      return {
        label: name,
        rows: [
          { label: i18n._(msg`Show the reference`), run: () => act.show("cite", name) },
          { label: i18n._(msg`Open its PDF`), run: () => act.openPdf(name) },
          { label: i18n._(msg`Add another citation…`), run: () => act.replace("citation") },
          ...plain,
        ],
      };
    if (object.kind === "ref" || object.kind === "label") {
      const { rename } = act;
      const nowhere = { reason: i18n._(msg`No label of this manuscript has this name.`) };
      return {
        label: name,
        rows: [
          {
            label: i18n._(msg`Go to where it is defined`),
            keys: "F12",
            ...(act.toDefinition === undefined ? nowhere : { run: act.toDefinition }),
          },
          {
            label: i18n._(msg`Look at it here`),
            keys: "Alt+F12",
            ...(act.peek === undefined ? nowhere : { run: act.peek }),
          },
          {
            label: i18n._(msg`Find where it is used`),
            keys: "Shift+F12",
            run: () => act.toUses(name),
          },
          {
            label: i18n._(msg`Rename the label…`),
            keys: "F2",
            ...(typeof rename === "string" ? { reason: rename } : { run: () => rename(name) }),
          },
          ...(act.equation === undefined
            ? []
            : [
                {
                  label: act.equation.tied
                    ? i18n._(msg`Show the theorem that proves it`)
                    : i18n._(msg`Tie it to a theorem…`),
                  run: act.equation.run,
                },
              ]),
          ...rest,
        ],
      };
    }
    if (object.kind === "figure")
      return {
        label: i18n._(msg`Figure ${name}`),
        rows: [
          { label: i18n._(msg`Look at the figure`), run: act.look },
          {
            label: i18n._(msg`Open the notebook that made it`),
            ...(act.openNotebook === undefined
              ? { reason: i18n._(msg`The project does not say which notebook made it.`) }
              : { run: act.openNotebook }),
          },
          ...(act.useNewer === undefined
            ? []
            : [{ label: i18n._(msg`Use the newer one`), run: act.useNewer }]),
          { label: i18n._(msg`Choose another figure…`), run: () => act.replace("figure") },
          ...rest,
        ],
      };
  }
  return {
    label: i18n._(msg`Text`),
    rows: [
      { label: i18n._(msg`Cut`), keys: "Ctrl+X", run: () => editor?.run("cut") },
      copy,
      { label: i18n._(msg`Paste`), keys: "Ctrl+V", run: () => editor?.run("paste") },
      "-",
      insertRow(act.insert),
      formatRow(editor),
      "-",
      comment,
      ...own,
      inPdf,
      asks(act),
    ],
  };
}

const pdfRow = (run: (() => void) | undefined): MenuRow => ({
  label: i18n._(msg`The PDF…`),
  ...(run ? { run } : { reason: i18n._(msg`There is no PDF yet.`) }),
});
const exports = (rows: readonly MenuRow[]): MenuRow => ({ label: i18n._(msg`Export`), sub: rows });

/** The "…" of a manuscript (files-manuscript.html #menu-more). */
export const moreRows = (
  host: HostRows,
  act: {
    save(): void;
    editor: TextEditorHandle | null;
    exportPdf?: (() => void) | undefined;
    fromRecords(): void;
    /** The style, the voice and the journal that the agent follows. */
    manner(): void;
    suggesting: boolean;
    suggest(on: boolean): void;
    bar: boolean;
    showBar(shown: boolean): void;
    versions(): void;
    nameVersion(): void;
    /** In a copy somebody sent, the text is not the person's: only what they say of it is. */
    giveBack?: (() => void) | undefined;
  },
): readonly MenuRow[] => {
  if (act.giveBack !== undefined)
    return [
      { label: i18n._(msg`Give it back…`), run: act.giveBack },
      "-",
      { label: i18n._(msg`Find`), keys: "Ctrl+F", run: () => act.editor?.run("find") },
      exports([pdfRow(act.exportPdf)]),
      ...host.openAs,
    ];
  return [
    { label: i18n._(msg`Save`), keys: "Ctrl+S", run: act.save },
    {
      label: i18n._(msg`Find and replace`),
      keys: "Ctrl+F",
      run: () => act.editor?.run("findReplace"),
    },
    "-",
    {
      label: i18n._(msg`Suggest instead of editing`),
      checked: act.suggesting,
      run: () => act.suggest(!act.suggesting),
    },
    { label: i18n._(msg`Insert bar`), checked: act.bar, run: () => act.showBar(!act.bar) },
    "-",
    { label: i18n._(msg`Versions`), icon: "history", run: act.versions },
    { label: i18n._(msg`Name this version…`), run: act.nameVersion },
    "-",
    { label: i18n._(msg`Methods from the records…`), run: act.fromRecords },
    { label: i18n._(msg`How the texts are written…`), run: act.manner },
    ...host.openAs,
    "-",
    {
      label: i18n._(msg`All commands of the editor`),
      keys: "Ctrl+Shift+P",
      run: () => act.editor?.run("commands"),
    },
  ];
};

/** What leaves the manuscript: "Submit and share" in the bar (files-manuscript.html #menu-share). */
export const shareRows = (act: {
  exportPdf?: (() => void) | undefined;
  exportTex(): void;
  exportWord(): void;
  makeTalk(): void;
  /** The page of the package that a repository keeps. */
  deposit: string;
  check(): void;
  writeLetter(): void;
  answerReviewers(): void;
  sendForReview(): void;
  openReview(): void;
}): readonly MenuRow[] => [
  { label: i18n._(msg`Check before submitting…`), icon: "list-checks", run: act.check },
  {
    label: i18n._(msg`Write the letter to the editor…`),
    icon: "sparkle",
    agent: true,
    run: act.writeLetter,
  },
  {
    label: i18n._(msg`Answer the reviewers…`),
    icon: "sparkle",
    agent: true,
    run: act.answerReviewers,
  },
  exports([
    { label: i18n._(msg`One .tex for the journal…`), run: act.exportTex },
    { label: i18n._(msg`Word document…`), run: act.exportWord },
    { label: i18n._(msg`Slides or a poster…`), run: act.makeTalk },
    pdfRow(act.exportPdf),
  ]),
  { label: i18n._(msg`Package to deposit`), icon: "folder-open", href: act.deposit },
  "-",
  { label: i18n._(msg`Send for review…`), run: act.sendForReview },
  { label: i18n._(msg`Open a review that came back…`), run: act.openReview },
];
