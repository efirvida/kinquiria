import {
  anchorOf,
  bibliographyPlace,
  DEFINITIONS_INPUT,
  definitionsPlace,
  findPlace,
  inputsDefinitions,
  lineForBlock,
  type Names,
  offsetWithout,
  scanLatex,
  writtenValueEnd,
} from "@kinquiria/formats";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { messageOf } from "../../bridge/refusal";
import type { OpenedPdf } from "../../pdf/pdf";
import { HREF } from "../../route";
import { useHasModel } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";
import { Menu, MenuButton } from "../../ui/Menu";
import { tipNow } from "../../ui/own-keys";
import { baseName, dirName } from "../../ui/paths";
import { stillThere } from "../../ui/still-there";
import {
  type EditorMark,
  type EditorPlace,
  TextEditor,
  type TextEditorHandle,
} from "../../ui/TextEditor";
import { useKept } from "../../ui/useKept";
import type { Shown } from "../shared/PdfGutter";
import { TextBody } from "../shared/text/TextBody";
import { useTextTools } from "../shared/text/useTextTools";
import { useVersions } from "../shared/versions/useVersions";
import { type VersionAsk, VersionDialog, VersionsPanel } from "../shared/versions/VersionsPanel";
import type { HostApi, ViewerProps } from "../types";
import { BuildButton } from "./BuildButton";
import { pdfOf, problemsOf, stateOf } from "./build";
import { CitePopup } from "./CitePopup";
import { ComparedText } from "./ComparedText";
import type { Commented } from "./Compose";
import { tiedCitation } from "./citations";
import { Details, openPdf, type Subject, sourceOf, useAnswer } from "./Details";
import {
  FirstUseNotice,
  MissingNotice,
  useDefinitions,
  useMissingDefinitions,
} from "./definitions";
import { EquationDetails, TieTheorem } from "./EquationProof";
import { FigureCard } from "./FigureCard";
import { FloatList } from "./FloatList";
import { floatsOf } from "./floats";
import { GrammarTooltip } from "./GrammarTooltip";
import { type Finding, grammarStatus, suggestionsOf, wordOf, writingOf } from "./grammar";
import { InsertBar, useInsertBar } from "./InsertBar";
import { InsertDialog, type InsertKind, labelRows } from "./InsertDialog";
import { LabelPeek } from "./LabelPeek";
import { LacksNotice, useBeforeBuild } from "./LacksNotice";
import { AnswerDialog, LetterDialog } from "./LetterDialogs";
import { packagePlace } from "./latex-offers";
import { moreRows, runMarkKey, shareRows, type Target, textMenu } from "./menus";
import { Outline } from "./Outline";
import { nearestNamed, objectAt, objectsOf, type TextObject } from "./objects";
import { PdfPane } from "./PdfPane";
import { type PanelTab, ProblemsPanel } from "./ProblemsPanel";
import { RecordsDialog } from "./RecordsDialog";
import { Ghost, ReviewPanel } from "./ReviewPanel";
import { grouped, type RowView } from "./references";
import { byLine, commentMarks, ownMarks, suggestionMarks, wordsAt } from "./reviewMarks";
import { FlattenDialog, GiveDialog, SendDialog, SharingNotice, WordDialog } from "./SharingDialogs";
import { SignDialog } from "./SignDialog";
import { isSentence, isStale, paragraphAt, placeOnScreen } from "./suggestion";
import { TalkDialog } from "./TalkDialog";
import type { Comment } from "./types";
import { useCitedNames } from "./useCitedNames";
import { type Around, type Typed, useCompletions } from "./useCompletions";
import { useGrammar } from "./useGrammar";
import { useManuscript } from "./useManuscript";
import { useReferenceList } from "./useReferenceList";
import { type SuggestionItem, useReview, useReviewData } from "./useReview";
import { useSharing } from "./useSharing";
import { useSuggesting } from "./useSuggesting";
import { asksAgent } from "./Writing";

/** What the pointer rests on, and where it is on the screen. */
interface Resting {
  readonly finding?: Finding;
  readonly figure?: string;
  readonly at: { readonly left: number; readonly top: number; readonly bottom: number };
}

/** The figure's whole environment around `at`, when it is in one: another figure takes its caption too. */
function figureAround(text: string, at: number): { from: number; to: number } | undefined {
  const from = text.lastIndexOf("\\begin{figure", at);
  const to = text.indexOf("\\end{figure", at);
  if (from < 0 || to < 0 || text.slice(from, at).includes("\\end{figure")) return undefined;
  return { from, to };
}

/** Hands a file to the person, who says where it goes. */
function download(name: string, bytes: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([bytes.slice()], { type: "application/pdf" }));
  const link = window.document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Hands over the PDF on screen, or, when its pane is hidden, the one in the project. */
async function savePdf(host: HostApi, path: string, shown: OpenedPdf | undefined): Promise<void> {
  if (shown !== undefined) return download(baseName(path), await shown.doc.getData());
  const { openPdf, releasePdf } = await import("../../pdf/pdf");
  const { doc } = await openPdf(host, { path });
  download(baseName(path), await doc.getData());
  releasePdf(doc);
}

/** The button of the row of the tabs that opened the panel: it takes the focus back when the panel closes. */
const focusBuild = () => window.document.querySelector<HTMLElement>(".fx-head .fx-state")?.focus();

/**
 * A LaTeX file as the manuscript (ADR-0060 §11, files-manuscript.html): the text beside its PDF, the state of the build in the row
 * of the tabs, the problems in a panel under the text, and in the dock what is selected and what waits for a decision. It edits
 * the document's shared buffer; what it adds around itself goes through the host's slots.
 */
export default function ManuscriptViewer(props: ViewerProps) {
  // A text above the edit limit is read like any other: there is nothing to build or to review from a part of it.
  return props.document.text === undefined ? (
    <TextBody {...props} kind="LaTeX" />
  ) : (
    <Manuscript {...props} />
  );
}

/** The requests to put something in that had their window. */
const answered = new WeakSet<object>();

/** What was just done is said for this long. */
const SAID_MS = 4000;

function Manuscript({ document, host, goTo }: ViewerProps) {
  const { t, i18n } = useLingui();
  const { path } = document;
  const reviewData = useReviewData(host, document);
  const suggesting = useSuggesting(host, document, reviewData.proposals);
  const { screen } = suggesting;
  /** The text on screen: the file, or the file with what the person is suggesting. */
  const text = screen.shown;
  const name = baseName(path);
  const editor = useRef<TextEditorHandle>(null);
  const [line, setLine] = useState(1);
  const { structure, session, build } = useManuscript(host, document);
  const { root, outline } = structure;
  const sharing = useSharing(host, document, {
    unsigned: reviewData.unsigned,
    reload: reviewData.reload,
    flush: suggesting.flush,
  });
  const isCopy = sharing.copy !== undefined;
  const review = useReview(host, document, reviewData, suggesting, isCopy);
  // The text of a copy to review stays as it came: what is typed is a suggestion from the start.
  const { on: suggestsNow, turn } = suggesting;
  useEffect(() => {
    if (isCopy && !suggestsNow) void turn(true);
  }, [isCopy, suggestsNow, turn]);
  const reviewFile = useRef<HTMLInputElement>(null);
  const openWindow = useCallback(
    (kind: InsertKind, typed: Typed) => setInserting({ kind, typed }),
    [],
  );
  const around = useRef<Around>({ folder: "", pieces: true, labels: [] });
  const completion = useCompletions(host, editor, openWindow, around);
  const [bar, showBar] = useInsertBar();
  const grammar = useGrammar(host, path, text, document.revision);
  const [panel, setPanel] = useState<PanelTab>();
  const [pdfShown, setPdfShown] = useKept("gs-manuscript-pdf");
  const [pdf, setPdf] = useState<OpenedPdf>();
  const [subject, setSubject] = useState<Subject>();
  /** The equation whose theorem is being chosen, by its label. */
  const [tying, setTying] = useState<string>();
  const [inserting, setInserting] = useState<{
    kind: InsertKind;
    /** Another one takes the place of this one. */
    over?: TextObject;
    typed?: Typed;
    /** Asked for from another file, with this one chosen. */
    chosen?: string;
  }>();
  // Asked once: the same request is still there when the tab is shown again.
  useEffect(() => {
    if (goTo?.insert === undefined || answered.has(goTo)) return;
    answered.add(goTo);
    setInserting(goTo.insert);
  }, [goTo]);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    offset: number;
    target: Target;
    finding?: Finding;
    object?: TextObject;
  }>();
  const [firstUse, setFirstUse] = useState<number>();
  /** What was just done, for the status bar. */
  const [said, setSaid] = useState("");
  useEffect(() => {
    if (said === "") return;
    const timer = setTimeout(() => setSaid(""), SAID_MS);
    return () => clearTimeout(timer);
  }, [said]);

  /** The words a comment is being written on, and the comment that waits for the person to choose its words. */
  const [composing, setComposing] = useState<Commented>();
  const [placing, setPlacing] = useState<string>();
  /** The words of the text on screen as a comment holds them: a place of the file. */
  const commentedAt = (from: number, to: number): Commented | undefined => {
    const words = wordsAt(text, from, to);
    if (words === undefined) return undefined;
    const { base, edits } = screen;
    const start = offsetWithout(edits, words.from)[0];
    const end = offsetWithout(edits, words.to)[1];
    // Words that are only a suggestion yet are not in the file: the comment is on the sentence they are in.
    const inFile = end > start ? { from: start, to: end } : wordsAt(base, start, start);
    return (
      inFile && {
        anchor: anchorOf(base, inFile.from, inFile.to),
        line: text.slice(0, words.from).split("\n").length,
      }
    );
  };
  const chosenWords = (): Commented | undefined => {
    const range = editor.current?.range();
    return range && commentedAt(range.from, range.to);
  };
  const comment = (words = chosenWords(), onlyMe = false) => {
    if (words === undefined) return;
    setComposing({ ...words, onlyMe });
    host.showDock("review");
  };
  const stopComposing = () => {
    setComposing(undefined);
    editor.current?.focus();
  };

  const hasModel = useHasModel();
  // The agent was asked from here: when its suggestion comes, the review shows it.
  const awaited = useRef<ReadonlySet<string>>(undefined);
  const agentSuggestions = reviewData.proposals.filter(({ by }) => by.kind === "agent");
  const askAgent = (task: string | undefined, selection?: string) => {
    if (task !== undefined) awaited.current = new Set(agentSuggestions.map(({ id }) => id));
    return host.ask(task, selection);
  };
  /** Asked from a card: the person stays in the review, unless the agent could not be asked, which its tab says. */
  const askFromReview = (task: string, selection?: string) => {
    if (!hasModel) return;
    void askAgent(task, selection).then((asked) => asked || host.showDock("agent"));
    host.showDock("review");
  };
  const fresh =
    awaited.current && agentSuggestions.find(({ id }) => awaited.current?.has(id) === false)?.id;
  const { select, translations } = review;
  useEffect(() => {
    if (fresh === undefined) return;
    awaited.current = undefined;
    select(fresh);
    host.showDock("review");
  }, [fresh, select, host]);

  // The editor of the mode is another one, with its own undo: it opens where the person was.
  const back = useRef<number>(undefined);
  const suggest = (on: boolean) =>
    void suggesting.turn(on).then((now) => {
      if (now !== on) return host.showDock("review");
      back.current = line;
      setSaid(on ? t`Your changes become suggestions` : t`Your changes go straight into the text`);
    });

  const { objects, labels } = useMemo(() => objectsOf(text), [text]);
  around.current = {
    folder: dirName(root),
    pieces: build.pieces,
    labels: labelRows(labels, structure, path).map(({ name, meta }) => ({
      name,
      hint: meta ?? "",
    })),
  };
  /** What a theorem can prove: an equation, or a statement of the text. */
  const provable = [...labels, ...structure.labels].filter(
    ({ kind }) => kind === "equation" || kind === "statement",
  );
  const equations = provable.length > 0;
  const ties = useRequest("proofs.ties", equations ? { path } : null);
  useEvent("proofs.ties.changed", ties.reload);
  useEvent("proofs.changed", ({ state }) => state === "ended" && ties.reload());
  // An equation in another file, or the theorem itself, may be written again meanwhile.
  useEvent("files.changed", ties.reload);
  const tieOf = (label: string) => ties.data?.ties.find((one) => one.label === label);
  const values = useReferenceList(
    host,
    "value",
    subject?.kind === "value" || objects.some(({ kind }) => kind === "value"),
  ).result?.values;
  const figures = useReferenceList(host, "figure", true).result?.figures;
  const tables = useReferenceList(host, "table", true).result?.tables;
  const floats = useMemo(
    () =>
      figures === undefined || tables === undefined
        ? undefined
        : floatsOf(structure, figures, tables),
    [structure, figures, tables],
  );
  const claimOf = (value: string): string | undefined => {
    const row = values?.find((one) => one.name === value);
    return row?.kind === "claim" ? row.entity : undefined;
  };

  // Whether the definitions are input, by the build's scan of the saved file; the buffer's own text is read here.
  const definitions = useDefinitions(host, path, document.revision);
  const missing = useMissingDefinitions(text, definitions);
  const before = useBeforeBuild(host, path, document.revision);
  /**
   * Where the definitions line goes when this file does not input them and no file it inputs does (the build's scan), else
   * nothing: a file with no preamble gets no guess.
   */
  const preamble = () =>
    inputsDefinitions(text) || (definitions?.inputs === true && !definitions.own)
      ? undefined
      : definitionsPlace(text);
  /** Writes at the caret, and the line of the preamble in the same edit the first time something needs it. */
  const write = (
    added: string,
    block: boolean,
    needs: boolean,
    over = 0,
    cites = false,
    toWrite?: string,
  ) => {
    const place = needs ? preamble() : undefined;
    const list = cites ? bibliographyPlace(text) : undefined;
    const also = [
      ...(place === undefined ? [] : [{ offset: place.offset, text: `\n${DEFINITIONS_INPUT}` }]),
      ...(list === undefined ? [] : [list]),
    ];
    editor.current?.insert(added, { block, over, also, toWrite });
    if (place !== undefined) setFirstUse(place.line);
  };
  /** Loads packages in the preamble, each on its line, with hyperref before the one that has to come after it. */
  const loadPackages = (packages: readonly string[]) => {
    const place = definitionsPlace(text);
    if (place === undefined) return;
    editor.current?.insert("", {
      block: false,
      also: packages.map((name) => ({
        offset: packagePlace(name, text, place.offset),
        text: `\n\\usepackage{${name}}`,
      })),
    });
  };
  /** Another figure in the place of one the text names, with its caption. */
  const renameFigure = (over: TextObject, name: string) => {
    const { from, to } = figureAround(text, over.from) ?? over;
    const caption = `\\kqcaption{${over.name}}`;
    const other = (part: string) => part.replace(caption, `\\kqcaption{${name}}`);
    editor.current?.replaceRange(
      from,
      to,
      other(text.slice(from, over.from)) + name + other(text.slice(over.to, to)),
    );
  };
  const ownOf = (name: string) => values?.find((one) => one.name === name)?.own;
  /** The number of a table of one's own, which was written with what its table says of it. */
  const replacesNumber = (over: TextObject | undefined): over is TextObject =>
    over?.kind === "value" && over.name.endsWith("/value") && ownOf(over.name) !== undefined;
  const insert = (row: RowView) => {
    if (inserting === undefined) return;
    const { kind, over, typed, chosen } = inserting;
    const line =
      chosen === undefined ? undefined : lineForBlock(text, editor.current?.offset() ?? 0);
    if (line !== undefined) editor.current?.goToLine(line);
    if (typed?.name !== undefined)
      write(row.name, false, kind !== "citation", typed.length, kind === "citation");
    else if (over === undefined)
      write(
        typed === undefined
          ? tiedCitation(text.slice(0, editor.current?.offset() ?? 0), row.insertion ?? "")
          : (row.insertion ?? ""),
        kind === "figure" || kind === "table" || line !== undefined,
        kind !== "citation" && kind !== "label",
        typed?.length,
        // A table and a number read from a figure cite the work it is in.
        kind === "passage" || /\\cite\{/.test(row.insertion ?? ""),
        row.toWrite,
      );
    else if (kind === "citation") editor.current?.replaceRange(over.to, over.to, `,${row.name}`);
    else if (kind === "figure") renameFigure(over, row.name);
    else if (replacesNumber(over) && row.insertion !== undefined) {
      // The numbers written beside it are of the same record (ADR-0095 decision 3): they go with it.
      const [entity = ""] = over.name.split("/");
      const to = writtenValueEnd(text, over.end, entity, ownOf(over.name) ?? {});
      editor.current?.replaceRange(over.start, to, row.insertion);
      if (subject?.kind === "value" && subject.name === over.name)
        setSubject({ kind: "value", name: row.name });
    } else editor.current?.replaceRange(over.from, over.to, row.name);
    editor.current?.focus();
    completion.settle();
  };
  const cited = (key: string): number =>
    objects.filter((one) => one.kind === "cite" && one.name === key).length +
    structure.uses.filter(
      ({ macro, argument, file }) => macro === "cite" && argument === key && file !== path,
    ).length;

  /** What the pointer rests on: a mistake says what it is, a figure shows itself, a value says where it comes from. */
  const [resting, setResting] = useState<Resting>();
  const [peeked, setPeeked] = useState<{ readonly name: string; readonly from: number }>();
  /** Where the peeked name is in the text of now: the nearest one to where it was. */
  const peekedAt = peeked && nearestNamed(objects, peeked.name, peeked.from);
  const peekedFrom = peekedAt?.from;
  useEffect(() => {
    if (peekedFrom !== undefined)
      setPeeked((was) =>
        was === undefined || was.from === peekedFrom ? was : { ...was, from: peekedFrom },
      );
  }, [peekedFrom]);
  const timer = useRef<number>(undefined);
  const overTip = useRef(false);
  const shown = useRef(resting);
  shown.current = resting;
  // biome-ignore lint/correctness/useExhaustiveDependencies: new findings are not the ones the tooltip was about.
  useEffect(() => setResting(undefined), [grammar.view]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const rest = (offset: number | undefined) => {
    window.clearTimeout(timer.current);
    const finding = offset === undefined ? undefined : grammar.at(offset);
    const object = offset === undefined || finding ? undefined : objectAt(objects, offset);
    const claim = object?.kind === "value" ? claimOf(object.name) : undefined;
    const result = values?.find((one) => one.name === object?.name)?.own?.resultTitle;
    const from = claim !== undefined ? t`from claim ${claim}` : result && t`from ${result}`;
    editor.current?.setTitle(
      object?.kind !== "value" ? undefined : `\\kqvalue{${object.name}}${from ? ` · ${from}` : ""}`,
    );
    const figure = object?.kind === "figure" ? object.name : undefined;
    if (finding === undefined && figure === undefined) {
      if (shown.current !== undefined && !overTip.current)
        timer.current = window.setTimeout(() => setResting(undefined), 200);
      return;
    }
    if (shown.current && shown.current.finding === finding && shown.current.figure === figure)
      return;
    timer.current = window.setTimeout(
      () =>
        showAt(
          finding ? { finding } : { figure: figure ?? "" },
          finding?.from ?? object?.from ?? 0,
        ),
      300,
    );
  };
  const showAt = (what: Pick<Resting, "finding" | "figure">, offset: number) => {
    const at = editor.current?.rectOf(offset);
    if (at !== undefined) setResting({ ...what, at });
  };

  const show = (kind: Subject["kind"], of: string) => {
    setSubject({ kind, name: of });
    host.showDock("details");
  };
  const press = (offset: number) => {
    const object = objectAt(objects, offset);
    if ((object?.kind === "ref" || object?.kind === "label") && tieOf(object.name) !== undefined)
      return show("equation", object.name);
    if (object?.kind === "value" || object?.kind === "cite") return show(object.kind, object.name);
    const card = [...review.comments, ...review.suggestions].find((item) => {
      const at = "comment" in item ? item.at : item.suggestion.at;
      return at !== undefined && offset >= at.from && offset <= at.to;
    });
    if (card === undefined) return;
    review.select(card.id);
    host.showDock("review");
  };
  /** The place of a label, in the text on screen or in another file of the manuscript. */
  const definitionOf = (label: string): (() => void) | undefined => {
    const own = labels.find((one) => one.name === label);
    if (own)
      return () =>
        editor.current?.goToLine(own.line, own.from - text.lastIndexOf("\n", own.from - 1));
    const other = structure.labels.find((one) => one.name === label && one.file !== path);
    return other && (() => host.openAt(other.file, other.line));
  };
  /** Shows what a label names under the line of `object`. */
  const labelNamed = (name: string) => {
    const own = labels.find((one) => one.name === name);
    return own ? { ...own, file: path } : structure.labels.find((one) => one.name === name);
  };
  const peekOf = ({ name, from }: TextObject): (() => void) | undefined =>
    labelNamed(name) && (() => setPeeked({ name, from }));
  const labelAtCaret = (): TextObject | undefined => {
    const offset = editor.current?.offset();
    const object = offset === undefined ? undefined : objectAt(objects, offset);
    return object?.kind === "ref" || object?.kind === "label" ? object : undefined;
  };
  /**
   * Gives a label another name in every file of the manuscript. The files are written by the server, so what is typed and
   * not saved is saved first; while the person suggests, the text is not theirs to change.
   */
  const renameLabel: ((label: string) => void) | string = suggesting.on
    ? t`While you suggest, the text is not changed.`
    : (label) =>
        host.name({
          label: t`Rename ${label}`,
          value: label,
          help: t`Enter to rename, Esc to cancel`,
          submit: async (typed) => {
            const to = typed.trim();
            try {
              const kept = await host.files.saveAll(structure.files);
              if (kept !== undefined) {
                const file = baseName(kept.path);
                return kept.conflict
                  ? t`${file} changed outside the application. Choose a version first.`
                  : kept.reason;
              }
              const { count } = await host.request("manuscript.label.rename", {
                path: root,
                from: label,
                to,
              });
              setSaid(
                plural(count, {
                  one: `${label} is now ${to} in # place`,
                  other: `${label} is now ${to} in # places`,
                }),
              );
            } catch (error) {
              return messageOf(error);
            }
            return undefined;
          },
          closed: () => editor.current?.focus(),
        });
  const ask = (task: string | undefined, at?: TextObject) => {
    const selected = editor.current?.selected();
    const offset = editor.current?.offset();
    askAgent(
      task,
      selected ||
        (at && text.split("\n")[at.line - 1]) ||
        // With nothing selected, a task is about the paragraph the person is in.
        (task !== undefined && offset !== undefined && paragraphAt(text, offset)) ||
        undefined,
    );
  };
  const openMenu = (request: { x: number; y: number; offset: number }) => {
    setResting(undefined);
    const finding = grammar.at(request.offset);
    const object = objectAt(objects, request.offset);
    const at = { x: request.x, y: request.y, offset: request.offset };
    if (finding)
      setMenu({
        ...at,
        finding,
        target: {
          kind: "finding",
          about: finding.kind,
          words: text.slice(finding.from, finding.to),
          fixes: suggestionsOf(finding),
          word: wordOf(finding, text),
        },
      });
    else if (object)
      setMenu({
        ...at,
        object,
        target: {
          kind: "object",
          object,
          claim: object.kind === "value" ? claimOf(object.name) : undefined,
        },
      });
    else setMenu({ ...at, target: { kind: "text" } });
  };

  const conflict = document.conflict === undefined ? undefined : path;
  const pages = pdf?.pages;
  const closePanel = () => {
    setPanel(undefined);
    focusBuild();
  };
  const found = useAnswer(`${pdfOf(root)} ${build.made} ${pdfShown}`, () =>
    stillThere(host, [pdfOf(root)]).then((files) => files.size > 0),
  );
  const hasPdf = pdf !== undefined || found === true;
  const save = hasPdf ? () => void savePdf(host, pdfOf(root), pdf) : undefined;
  // What the head and the dock draw is made again only when what it shows changes; what it does is read when it is used.
  const saveText = () =>
    void (suggesting.on ? suggesting.flush().catch(() => undefined) : document.save());
  const share = () =>
    shareRows({
      exportPdf: save,
      exportTex: sharing.flatten,
      exportWord: sharing.word,
      makeTalk: () => setMakingTalk(true),
      deposit: HREF.deposit,
      check: () => host.openCheck(root ?? path),
      writeLetter: () => setDrafting("letter"),
      answerReviewers: () => setDrafting("answer"),
      sendForReview: sharing.send,
      openReview: () => reviewFile.current?.click(),
    });
  const act = useRef({ save, suggest, share });
  act.current = { save, suggest, share };
  const toolbar = useMemo(
    () =>
      isCopy ? undefined : (
        <>
          {suggesting.on && (
            <button
              className="btn btn-sm btn-ghost"
              type="button"
              title={t`Your changes become suggestions. Press to edit directly.`}
              onClick={() => act.current.suggest(false)}
            >
              <Icon name="pencil" />
              <Trans>Suggesting</Trans>
              <Icon name="x" size="sm" />
            </button>
          )}
          <BuildButton
            build={build}
            conflict={conflict}
            pages={pages}
            pdfShown={pdfShown}
            act={{
              build: () => session.build(),
              setAuto: (on) => session.setAuto(on),
              problems: () => setPanel("build"),
              showPdf: setPdfShown,
              savePdf: hasPdf ? () => act.current.save?.() : undefined,
            }}
          />
          <button
            className="btn btn-sm btn-ghost btn-icon"
            type="button"
            aria-pressed={pdfShown}
            aria-label={t`Show the PDF`}
            title={
              pdfShown ? tipNow(t`Hide the PDF (Ctrl+Alt+V)`) : tipNow(t`Show the PDF (Ctrl+Alt+V)`)
            }
            onClick={() => setPdfShown(!pdfShown)}
          >
            <Icon name="panel-right" />
          </button>
          <MenuButton
            className="btn btn-sm"
            commands={t`This manuscript`}
            label={t`Submit and share`}
            rows={() => act.current.share()}
          >
            <Trans>Submit and share</Trans>
            <Icon name="chevron-down" size="sm" />
          </MenuButton>
        </>
      ),
    [build, conflict, pages, pdfShown, session, hasPdf, suggesting.on, isCopy, setPdfShown, t],
  );
  const current = outline.findLastIndex((item) => item.file === path && item.line <= line);
  const goToLine = useCallback((target: number) => editor.current?.goToLine(target), []);
  const goToPlace = useCallback(
    (file: string, target: number) =>
      file === path ? goToLine(target) : host.openAt(file, target),
    [path, goToLine, host],
  );
  const sections = useMemo(
    () => [
      {
        id: "outline",
        label: t`Outline`,
        children: <Outline outline={outline} current={current} onGoTo={goToPlace} />,
      },
      ...(floats === undefined || floats.rows.length + floats.left.length === 0
        ? []
        : [
            {
              id: "floats",
              label: t`Figures and tables`,
              children: (
                <FloatList
                  floats={floats}
                  onGoTo={goToPlace}
                  onInsert={(kind, chosen) => setInserting({ kind, chosen })}
                />
              ),
            },
          ]),
    ],
    [outline, current, floats, goToPlace, t],
  );
  /** The words a suggestion is about, for the agent that is asked to make it another way. */
  const askAbout = (task: string, { proposal: { change } }: SuggestionItem) =>
    askFromReview(
      task,
      change.type === "replace"
        ? `${change.quote}\n\nThe suggestion that was made for it:\n\n${change.replacement}`
        : undefined,
    );
  const reviewActs = {
    async post(words: string, kind: Comment["kind"] | "note") {
      if (composing === undefined) return;
      const { anchor } = composing;
      const { id } =
        kind === "note"
          ? await host.request("references.create", {
              from: "manuscript",
              path,
              anchor,
              text: words,
            })
          : await host.request("manuscript.comment", { path, anchor, kind, text: words });
      stopComposing();
      review.select(id);
      setSaid(kind === "note" ? t`Note kept` : t`Comment added`);
      if (kind !== "note") review.wrote();
      if (asksAgent(words)) askFromReview(words, anchor.exact);
    },
    discuss: (item: SuggestionItem, words: string) => askAbout(words, item),
    again(item: SuggestionItem) {
      askAbout(t`Suggest it again for the text as it is now.`, item);
      review.replace(item.id);
    },
    ask: (about: string, words: string) => askFromReview(words, about),
    comment: () => {
      const words = chosenWords();
      if (words !== undefined) return comment(words);
      setSaid(t`There are no words here to comment on.`);
      editor.current?.focus();
    },
  };
  const latestActs = useRef(reviewActs);
  latestActs.current = reviewActs;
  const reviewed = useMemo(
    () => ({
      count: review.waiting,
      panel: (
        <ReviewPanel
          review={review}
          suggesting={isCopy ? undefined : suggesting.on}
          acts={{
            composing,
            comment: () => latestActs.current.comment(),
            suggest: (on) => act.current.suggest(on),
            post: (words, kind) => latestActs.current.post(words, kind),
            cancel: () => {
              setComposing(undefined);
              editor.current?.focus();
            },
            go: ({ line: at }) => editor.current?.goToLine(at),
            say: setSaid,
            discuss: (item, words) => latestActs.current.discuss(item, words),
            again: (item) => latestActs.current.again(item),
            ask: (about, words) => latestActs.current.ask(about, words),
            choosePlace: (id) => {
              setPlacing(id);
              setSaid(t`Select the words in the text, then press Enter`);
              editor.current?.focus();
            },
          }}
        />
      ),
    }),
    [review, composing, suggesting.on, isCopy, t],
  );
  const versions = useVersions(host, document, text);
  const [asked, setAsked] = useState<VersionAsk>();
  const [makingTalk, setMakingTalk] = useState(false);
  /** The text for the journal that the agent is being asked for. */
  const [drafting, setDrafting] = useState<"letter" | "answer" | "methods">();
  const { compared } = versions;
  const cites = useCitedNames(host, compared === undefined ? undefined : text + compared.was);
  const names = useMemo<Names>(
    () => ({
      value: (value) => {
        const number = values?.find((one) => one.name === value)?.value;
        return number === undefined ? undefined : grouped(number);
      },
      source: (key) => cites.get(key),
    }),
    [values, cites],
  );
  const latestVersions = useRef(versions);
  latestVersions.current = versions;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the panel is drawn again only when what it shows changes.
  const versionsTab = useMemo(
    () =>
      isCopy
        ? undefined
        : { panel: <VersionsPanel versions={latestVersions.current} onAsk={setAsked} /> },
    [versions.days, versions.loaded, versions.problem, versions.notKept, compared, isCopy],
  );
  const lines = useMemo(
    () =>
      subject?.kind === "cite"
        ? objects
            .filter((one) => one.kind === "cite" && one.name === subject.name)
            .map((one) => one.line)
        : [],
    [objects, subject],
  );
  const lineKey = lines.join();
  const tie = subject?.kind === "equation" ? tieOf(subject.name) : undefined;
  const equation = useMemo(
    () =>
      tie && (
        <EquationDetails
          tie={tie}
          text={text}
          path={path}
          host={host}
          onCompare={() => setTying(tie.label)}
          onUntied={() => setSubject(undefined)}
        />
      ),
    [tie, text, path, host],
  );
  const details = useMemo(
    () => (
      <Details
        subject={subject}
        structure={structure}
        values={values}
        tables={tables}
        lines={lineKey === "" ? [] : lineKey.split(",").map(Number)}
        translations={translations}
        equation={equation}
        host={host}
        onSubject={setSubject}
      />
    ),
    [subject, structure, values, tables, lineKey, translations, equation, host],
  );
  const writing = grammarStatus(grammar.view, {
    open: () => setPanel("writing"),
    again: grammar.startAgain,
    settings: HREF["settings-latex"],
  });
  const savesItself = build.auto && build.available !== false;
  const tools = useTextTools({
    document,
    host,
    editor,
    goTo,
    text,
    shown: true,
    wrap: true,
    more: {
      live: {
        sections,
        toolbar,
        details,
        review: reviewed,
        versions: versionsTab,
        savesItself,
        status: [
          ...(writing === undefined ? [] : [writing]),
          ...(said === "" ? [] : [{ text: said, title: "", said: true }]),
        ],
        menu: {
          name: t`More for this manuscript`,
          rows: (own) =>
            moreRows(own, {
              save: saveText,
              editor: editor.current,
              exportPdf: save,
              fromRecords: () => setDrafting("methods"),
              manner: () => {
                window.location.hash = HREF["settings-project"];
              },
              suggesting: suggesting.on,
              suggest,
              bar,
              showBar,
              versions: () => host.showDock("versions"),
              nameVersion: () => setAsked({ kind: "name" }),
              giveBack: isCopy ? sharing.give : undefined,
            }),
        },
      },
      nodes: [sections, toolbar, details, reviewed, versionsTab],
      key: JSON.stringify([savesItself, writing, bar, said, suggesting.on, isCopy]),
    },
  });

  // SyncTeX: the PDF goes to the line of the caret, and a place of the PDF brings the text to its line.
  const [sync, setSync] = useState<Shown>();
  const noSync = useCallback(
    (why: "not_built" | "not_there" | "outside") =>
      setSaid(
        why === "not_built"
          ? t`Build the manuscript first: where each line is in the PDF is written then`
          : why === "outside"
            ? t`This place comes from a file that is not in the project`
            : t`Nothing near this place is in the PDF of the last build`,
      ),
    [t],
  );
  const showInPdf = useCallback(() => {
    const at = editor.current?.caret()?.line ?? line;
    setPdfShown(true);
    void host
      .request("manuscript.sync.forward", {
        path: root,
        line: at,
        ...(path === root ? {} : { file: path }),
      })
      .then(
        (found) =>
          found.status === "found"
            ? setSync((before) => ({ rects: found.rects, n: (before?.n ?? 0) + 1 }))
            : noSync(found.why),
        (error: unknown) => setSaid(messageOf(error)),
      );
  }, [host, root, path, line, noSync, setPdfShown]);
  const toSource = useCallback(
    (place: { page: number; x: number; y: number }) =>
      void host.request("manuscript.sync.inverse", { path: root, ...place }).then(
        (found) =>
          found.status === "found" ? goToPlace(found.file, found.line) : noSync(found.why),
        (error: unknown) => setSaid(messageOf(error)),
      ),
    [host, root, goToPlace, noSync],
  );

  // Ctrl+Alt+B builds, V shows or hides the PDF, M comments, N keeps a note of the person's own and J shows the line in the PDF, wherever the focus is.
  const commentKey = useRef(comment);
  commentKey.current = comment;
  const pdfKey = useRef(showInPdf);
  pdfKey.current = showInPdf;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.altKey || !host.isCurrent()) return;
      const key = event.key.toLowerCase();
      if (key === "b") session.build();
      else if (key === "m") commentKey.current();
      else if (key === "n") commentKey.current(undefined, true);
      else if (key === "j") pdfKey.current();
      else if (key === "v") setPdfShown(!pdfShown);
      else return;
      event.preventDefault();
    };
    window.document.addEventListener("keydown", onKeyDown);
    return () => window.document.removeEventListener("keydown", onKeyDown);
  }, [session, host, pdfShown, setPdfShown]);
  const onKey = (event: KeyboardEvent): boolean => {
    if (placing !== undefined && (event.key === "Enter" || event.key === "Escape")) {
      const range = editor.current?.range();
      const words =
        event.key === "Enter" && range !== undefined && range.to > range.from
          ? commentedAt(range.from, range.to)
          : undefined;
      if (event.key === "Enter" && words === undefined) {
        setSaid(t`Select the words in the text, then press Enter`);
        return true;
      }
      setPlacing(undefined);
      if (words === undefined) return true;
      review.select(placing);
      void review.place(placing, words.anchor);
      return true;
    }
    if (event.ctrlKey && event.altKey && event.key.toLowerCase() === "c") {
      setInserting({ kind: "citation" });
      return true;
    }
    if (event.key === "Escape" && peekedAt !== undefined) {
      setPeeked(undefined);
      return true;
    }
    if (event.key === "F12" && event.altKey && !event.ctrlKey && !event.shiftKey) {
      const label = labelAtCaret();
      if (label === undefined) return false;
      if (peeked?.name === label.name) setPeeked(undefined);
      else peekOf(label)?.();
      return true;
    }
    if (event.key === "F12" && !event.ctrlKey && !event.altKey) {
      const label = labelAtCaret();
      if (label === undefined) return false;
      if (event.shiftKey) host.search(label.name);
      else definitionOf(label.name)?.();
      return true;
    }
    if (event.key === "F2" && !event.ctrlKey && !event.altKey && !event.shiftKey) {
      const label = labelAtCaret();
      if (label === undefined) return false;
      if (typeof renameLabel === "string") setSaid(renameLabel);
      else renameLabel(label.name);
      return true;
    }
    return (
      runMarkKey(event, editor.current) || completion.onKey(event) || tools.editorProps.onKey(event)
    );
  };

  const reviewMarks = useMemo<readonly EditorMark[]>(() => {
    const { comments, suggestions, people, current: chosen } = review;
    const written = composing && findPlace(screen.base, composing.anchor);
    const words = written && placeOnScreen(screen, written.from, written.to);
    return [
      ...(suggesting.on
        ? ownMarks(
            screen,
            people.colour({ by: "", byYou: true }),
            suggestions.find(({ id, proposal }) => id === chosen && proposal.by.byYou)?.suggestion
              .at,
          )
        : []),
      ...suggestionMarks(suggestions, people, chosen, suggesting.on),
      ...commentMarks(comments, people, chosen),
      ...(words === undefined ? [] : [{ from: words.from, to: words.to, className: "sel" }]),
    ];
  }, [review, composing, screen, suggesting.on]);
  const objectMarks = useMemo<readonly EditorMark[]>(
    () =>
      objects.flatMap(({ kind, name: of, from, to, start, end }): EditorMark[] => {
        if (kind === "cite" || kind === "figure" || kind === "table" || kind === "passage")
          return [{ from, to, className: "ms-key" }];
        const value = kind === "value" && values?.find((one) => one.name === of)?.value;
        if (!value) return [];
        // The macro is there, and only its name and the number are drawn: it is seen as written while the caret is in it.
        const unless = { from: start, to: end };
        return [
          { from: start, to: from, className: "ms-value", unless },
          {
            from,
            to,
            className: "ms-value-key",
            after: { text: grouped(value), className: "ms-value-number" },
            unless,
          },
          { from: to, to: end, className: "ms-value", unless },
        ];
      }),
    [objects, values],
  );
  const marks = useMemo(() => [...objectMarks, ...reviewMarks], [objectMarks, reviewMarks]);
  const blocks = review.suggestions.flatMap((item): EditorPlace[] => {
    const { at } = item.suggestion;
    return at === undefined ||
      item.proposal.by.kind !== "agent" ||
      item.decided !== undefined ||
      (item.proposal.language === undefined && !isSentence(item.suggestion)) ||
      isStale(item.proposal)
      ? []
      : [
          {
            id: item.proposal.id,
            line:
              at.line +
              (item.proposal.language === undefined
                ? 0
                : text.slice(at.from, at.to).split("\n").length - 1),
            node: <Ghost item={item} review={review} />,
          },
        ];
  });
  const peekedLabel = peekedAt && labelNamed(peekedAt.name);
  if (peekedAt !== undefined && peekedLabel !== undefined)
    blocks.push({
      id: "peek",
      line: peekedAt.line,
      node: (
        <LabelPeek
          key={peekedAt.name}
          label={peekedLabel}
          host={host}
          path={path}
          text={text}
          onGo={() => {
            setPeeked(undefined);
            definitionOf(peekedAt.name)?.();
          }}
          onClose={() => {
            setPeeked(undefined);
            editor.current?.focus();
          }}
        />
      ),
    });
  // A problem in a file this one brings in is marked where it is brought in, while the text is the one that was built.
  const { result } = build;
  const problemsBeside = useMemo<readonly EditorPlace[]>(() => {
    if (result.state !== "failed" || build.stale) return [];
    const folder = root.slice(0, root.lastIndexOf("/") + 1);
    const problems = problemsOf(result, root).filter(({ icon }) => icon === "x-circle");
    return scanLatex(text).inputs.flatMap(({ name: file, line: at }) => {
      const full = `${folder}${file.replace(/^\.\//, "").replace(/(\.tex)?$/, ".tex")}`;
      const problem = problems.find(({ place }) => place?.path === full);
      if (!problem) return [];
      const where = `${full.slice(folder.length)}, ${t`line ${problem.place?.line ?? 1}`}`;
      const what = problem.parts
        .map((part) => (typeof part === "string" ? part : part.code))
        .join("");
      return [
        {
          id: `${at}`,
          line: at,
          node: (
            <span
              className="ms-err"
              role="img"
              aria-label={t`Problem in ${where}`}
              title={`${where}: ${what}`}
            >
              <Icon name="x-circle" size="sm" />
            </span>
          ),
        },
      ];
    });
  }, [result, build.stale, root, text, t]);

  // How many wrote on a line, and who: a press shows it.
  const commentsBeside = useMemo<readonly EditorPlace[]>(() => {
    const { comments, people, select: choose } = review;
    return byLine(comments).map(({ line: at, id, said: all }) => {
      const names = [...new Set(all.map(({ by, byYou }) => (byYou ? t`you` : by)))];
      const who = new Intl.ListFormat(i18n.locale).format(names);
      const name = plural(all.length, {
        one: `# comment on line ${at}, by ${who}`,
        other: `# comments on line ${at}, by ${who}`,
      });
      const colour = all[0] && people.colour(all[0]);
      return {
        id: `comments ${at}`,
        line: at,
        node: (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the card in the Review tab is reached with the keyboard.
          <span
            className={`gm ${colour}`}
            role="img"
            aria-label={name}
            title={name}
            onClick={() => {
              choose(id);
              host.showDock("review");
              requestAnimationFrame(() =>
                window.document.querySelector<HTMLElement>(`.rv[data-id="${id}"]`)?.focus(),
              );
            }}
          >
            <Icon name="comment" />
            <span className="n">{all.length}</span>
          </span>
        ),
      };
    });
  }, [review, host, t, i18n]);
  const beside = useMemo(
    () => [...problemsBeside, ...commentsBeside],
    [problemsBeside, commentsBeside],
  );

  const card = resting?.figure && figures?.find(({ id }) => id === resting.figure);
  const box = card
    ? window.document.querySelector(".ms-source")?.getBoundingClientRect()
    : undefined;
  const wrote = writingOf(grammar.view).map((row) => ({ ...row, where: `${name}:${row.line}` }));
  return (
    <>
      <SharingNotice sharing={sharing} />
      {firstUse !== undefined && !missing && (
        <FirstUseNotice line={firstUse} onClose={() => setFirstUse(undefined)} />
      )}
      {missing && !isCopy && <MissingNotice text={text} onAdd={() => write("", false, true)} />}
      {before !== undefined && !isCopy && (
        <LacksNotice
          before={before}
          text={text}
          onHow={() => setPanel("build")}
          onAdd={loadPackages}
        />
      )}
      {compared !== undefined && (
        <ComparedText
          key={compared.row.id}
          title={compared.row.title}
          text={text}
          edits={versions.edits}
          names={names}
          numbers={outline.filter(({ file }) => file === path).map(({ number }) => number)}
          onBringBack={({ from, to, text: was }) => {
            const again = text.slice(0, from) + was + text.slice(to);
            if (suggesting.on) suggesting.type(again);
            else document.setText(again);
            setSaid(t`The words of before are back in the text`);
          }}
          onGoBack={() => setAsked({ kind: "back", row: compared.row })}
          onDone={versions.done}
        />
      )}
      {/* The text goes on being there under a comparison, with its place and what can be undone. */}
      <div className={pdfShown ? "split" : "split is-single"} hidden={compared !== undefined}>
        <section className="pane" aria-label={t`LaTeX source`}>
          {bar && !isCopy && <InsertBar onInsert={(kind) => setInserting({ kind })} />}
          <div className="pane-body ed-pane">
            <div className="ed-scroll ms-source">
              <TextEditor
                {...tools.editorProps}
                key={String(suggesting.on)}
                path={suggesting.on ? `${path}#suggesting` : path}
                onReady={() => {
                  tools.editorProps.onReady();
                  if (back.current !== undefined) editor.current?.goToLine(back.current);
                  back.current = undefined;
                }}
                value={text}
                readOnly={false}
                marksMargin
                label={t`${name} source`}
                onContextMenu={openMenu}
                diagnostics={grammar.diagnostics}
                marks={marks}
                blocks={blocks}
                beside={beside}
                onHover={rest}
                onPress={press}
                onChange={suggesting.on ? suggesting.type : document.setText}
                onSave={saveText}
                onKey={onKey}
                onCursor={(position, pressed) => {
                  host.publishSelection(position);
                  if (position !== undefined) setLine(position.line);
                  completion.refresh(pressed);
                }}
              />
              {completion.open && (
                <CitePopup
                  list={completion.open.list}
                  rows={completion.open.rows}
                  selected={completion.open.selected}
                  top={completion.open.top}
                  onPick={completion.pick}
                />
              )}
              {card && box && resting && menu === undefined && (
                <FigureCard
                  figure={card}
                  host={host}
                  at={{
                    top: resting.at.top - box.top,
                    bottom: resting.at.bottom - box.top,
                  }}
                />
              )}
            </div>
          </div>
        </section>
        {pdfShown && (
          <PdfPane
            key={root}
            path={pdfOf(root)}
            made={build.made}
            state={stateOf(build, conflict === undefined ? {} : { conflict })}
            onPdf={setPdf}
            sync={sync}
            onPoint={toSource}
          />
        )}
      </div>
      {panel !== undefined && (
        <ProblemsPanel
          tab={panel}
          build={build}
          before={before}
          root={root}
          conflict={conflict}
          pages={pages}
          writing={wrote}
          onTab={setPanel}
          onAgain={() => session.build()}
          onClose={closePanel}
          onGo={(place) => goToPlace(place.path, place.line ?? 1)}
          onLine={goToLine}
        />
      )}
      {resting?.finding !== undefined && menu === undefined && (
        <GrammarTooltip
          finding={resting.finding}
          at={resting.at}
          onFix={(fix) => {
            const { finding } = resting;
            if (finding) editor.current?.replaceRange(finding.from, finding.to, fix);
            setResting(undefined);
          }}
          onIgnore={() => {
            if (resting.finding) grammar.act.ignoreRule(resting.finding.rule);
            setResting(undefined);
          }}
          onEnter={() => {
            overTip.current = true;
            window.clearTimeout(timer.current);
          }}
          onLeave={() => {
            overTip.current = false;
            timer.current = window.setTimeout(() => setResting(undefined), 200);
          }}
        />
      )}
      {menu !== undefined && (
        <Menu
          key={`${menu.x},${menu.y}`}
          {...textMenu(menu.target, {
            editor: editor.current,
            insert: (kind) => setInserting({ kind }),
            replace: (kind) =>
              setInserting({ kind, ...(menu.object === undefined ? {} : { over: menu.object }) }),
            ask: (task) => ask(task, menu.object),
            translates: build.translates,
            showInPdf,
            comment: (() => {
              const words = chosenWords();
              return words && (() => comment(words));
            })(),
            fix: (fix) =>
              menu.finding && editor.current?.replaceRange(menu.finding.from, menu.finding.to, fix),
            ownText: (() => {
              const own = translations.find(
                ({ at }) => at !== undefined && menu.offset >= at.from && menu.offset <= at.to,
              );
              return own && (() => show("own", own.id));
            })(),
            ignoreHere: (() => {
              const here = menu.finding?.here;
              return here === undefined ? undefined : () => grammar.act.ignoreHere(here);
            })(),
            ignoreRule: () => menu.finding && grammar.act.ignoreRule(menu.finding.rule),
            addWord: () =>
              menu.target.kind === "finding" &&
              menu.target.word !== undefined &&
              grammar.act.addWord(menu.target.word),
            show,
            openPdf: (key) =>
              void sourceOf(host, key).then(
                (source) =>
                  source?.pdf === "attached"
                    ? openPdf(host, t`Library`, source)
                    : // The Details say that there is none, or that the source is not in the library.
                      show("cite", key),
                () => show("cite", key),
              ),
            toDefinition: menu.object && definitionOf(menu.object.name),
            peek: menu.object && peekOf(menu.object),
            toUses: (label) => host.search(label),
            rename: renameLabel,
            equation: (() => {
              const label = menu.object?.name;
              if (label === undefined || !provable.some(({ name }) => name === label))
                return undefined;
              const tied = tieOf(label) !== undefined;
              return { tied, run: () => (tied ? show("equation", label) : setTying(label)) };
            })(),
            look: () => menu.object && showAt({ figure: menu.object.name }, menu.object.from),
            useNewer: (() => {
              const { object } = menu;
              const id = figures?.find((one) => one.id === object?.name)?.newer?.id;
              return object === undefined || id === undefined
                ? undefined
                : () => renameFigure(object, id);
            })(),
            openNotebook: (() => {
              const made = figures?.find(({ id }) => id === menu.object?.name);
              const notebook = made?.notebook;
              return notebook === undefined
                ? undefined
                : () =>
                    host.leaveTo("analysis", notebook, undefined, {
                      id: made?.cell,
                      number: made?.cellNumber,
                    });
            })(),
          })}
          at={menu}
          onClose={(refocus) => {
            setMenu(undefined);
            if (refocus) editor.current?.focus();
          }}
        />
      )}
      {review.signing && sharing.asking === undefined && (
        <SignDialog host={host} onClose={review.signed} />
      )}
      {sharing.asking === "sign" && (
        <SignDialog host={host} onClose={sharing.close} onSigned={sharing.signed} />
      )}
      {sharing.asking === "send" && (
        <SendDialog host={host} document={document} sharing={sharing} />
      )}
      {sharing.asking === "flatten" && (
        <FlattenDialog host={host} document={document} sharing={sharing} />
      )}
      {sharing.asking === "word" && (
        <WordDialog host={host} document={document} sharing={sharing} />
      )}
      {makingTalk && <TalkDialog host={host} path={path} onClose={() => setMakingTalk(false)} />}
      {sharing.asking === "give" && sharing.copy !== undefined && (
        <GiveDialog
          copy={sharing.copy}
          you={reviewData.unsigned ? "" : reviewData.you}
          sharing={sharing}
        />
      )}
      <input
        ref={reviewFile}
        type="file"
        accept=".kqreview,.pdf"
        hidden
        aria-label={t`A review that came back`}
        onChange={(event) => {
          const [file] = event.target.files ?? [];
          event.target.value = "";
          if (file !== undefined)
            void sharing.take(file).then((done) => done && host.showDock("review"));
        }}
      />
      {asked !== undefined && (
        <VersionDialog
          ask={asked}
          versions={versions}
          host={host}
          path={path}
          onClose={() => setAsked(undefined)}
          say={setSaid}
        />
      )}
      {drafting === "methods" && (
        <RecordsDialog
          host={host}
          path={path}
          onPut={({ path: file, line, proposalId }) => {
            if (file !== path) {
              host.openAt(file, line);
              return;
            }
            host.showDock("review");
            review.select(proposalId);
            setSaid(t`The suggestion is in the text`);
          }}
          onClose={() => setDrafting(undefined)}
        />
      )}
      {drafting === "letter" && (
        <LetterDialog host={host} path={path} onClose={() => setDrafting(undefined)} />
      )}
      {drafting === "answer" && (
        <AnswerDialog
          host={host}
          path={path}
          versions={versions}
          onClose={() => setDrafting(undefined)}
        />
      )}
      {tying !== undefined && (
        <TieTheorem
          label={tying}
          statement={provable.some(({ name, kind }) => name === tying && kind === "statement")}
          text={text}
          file={
            labels.some(({ name }) => name === tying)
              ? undefined
              : structure.labels.find(({ name }) => name === tying)?.file
          }
          path={path}
          before={tieOf(tying)}
          host={host}
          onTied={() => {
            ties.reload();
            show("equation", tying);
          }}
          onClose={() => setTying(undefined)}
        />
      )}
      {inserting !== undefined && (
        <InsertDialog
          kind={inserting.kind}
          host={host}
          labels={labels}
          structure={structure}
          path={path}
          text={text}
          cited={cited}
          query={inserting.typed?.name}
          chosen={inserting.chosen}
          withWords={inserting.chosen !== undefined}
          nameOnly={inserting.typed?.name !== undefined || inserting.over !== undefined}
          whole={replacesNumber(inserting.over)}
          onInsert={insert}
          onClose={() => setInserting(undefined)}
        />
      )}
    </>
  );
}
