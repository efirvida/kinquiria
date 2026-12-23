import { DEFINITIONS_INPUT, definitionsPlace, inputsDefinitions } from "@kinquiria/formats";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { languageOf } from "../../languages";
import { ContextMenu } from "../../ui/ContextMenu";
import { Icon } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { TextEditor, type TextEditorHandle } from "../../ui/TextEditor";
import { unavailable } from "../../ui/Unavailable";
import type { LiveContributions, StatusItem, ViewerProps } from "../types";
import { BuildPanel } from "./BuildPanel";
import { statusOf, useBuild, withToolchain } from "./build";
import { CitePopup } from "./CitePopup";
import { Comments } from "./Comments";
import { type EditorTarget, editorRows, valueAt } from "./contextMenu";
import { DecideDialog } from "./DecideDialog";
import {
  FirstUseNotice,
  MissingNotice,
  useDefinitions,
  useMissingDefinitions,
} from "./definitions";
import { GrammarTooltip } from "./GrammarTooltip";
import { type Finding, grammarStatus, suggestionsOf, wordOf } from "./grammar";
import { useCitations, useOutline, useProposals } from "./hooks";
import { InsertPicker } from "./InsertMenu";
import { Outline } from "./Outline";
import { PdfPane } from "./PdfPane";
import { Proposals, waitingOf } from "./Proposals";
import type { PickerKind } from "./references";
import { Toolbar } from "./Toolbar";
import type { Decision, Proposal } from "./types";
import { useGrammar } from "./useGrammar";

/**
 * A LaTeX file as the manuscript (ADR-0060 §11, files-manuscript.html): the source in the editor beside the PDF preview. It
 * edits the document's shared buffer; what it adds around itself goes through the host's slots: the Outline under the tree,
 * Build and the mode switch in the head, Build, Proposals and Comments in the dock, and its items in the status bar.
 */
export default function ManuscriptViewer({ document, host, goTo: asked }: ViewerProps) {
  const { path } = document;
  const name = baseName(path);
  const editor = useRef<TextEditorHandle>(null);
  const [line, setLine] = useState(1);
  const [ready, setReady] = useState(false);
  // A line somebody asked to see (an answer of Search in files).
  useEffect(() => {
    if (ready && asked !== undefined) editor.current?.goToLine(asked.line);
  }, [ready, asked]);
  const [picker, setPicker] = useState<PickerKind>();
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    target: EditorTarget;
    /** For a grammar finding: where it is, so that a replacement is written over exactly it. */
    finding?: { from: number; to: number; rule: string };
  }>();
  const { build: answered, serial, run } = useBuild(host, path);
  // What this computer has to build with: with no LaTeX environment the panel says so before anything is pressed.
  const [toolchain, setToolchain] = useState<Methods["manuscript.toolchain"]["result"]>();
  useEffect(() => {
    let live = true;
    host.request("manuscript.toolchain", {}).then(
      (report) => live && setToolchain(report),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [host]);
  const build = useMemo(() => withToolchain(answered, toolchain), [answered, toolchain]);
  const [pages, setPages] = useState<number>();
  const found = useProposals(host, path, document.revision);
  const outline = useOutline(host, document);
  const cite = useCitations(host, editor);
  const grammar = useGrammar(host, path, document.text, document.revision);
  /** The finding the pointer rests on and where its word is: its tooltip is open (manuscript-editor.js's lint tooltip). */
  const [tip, setTip] = useState<{
    finding: Finding;
    at: { left: number; top: number; bottom: number };
  }>();
  const tipTimer = useRef<number | undefined>(undefined);
  const overTip = useRef(false);
  const shown = useRef(tip);
  shown.current = tip;
  // New findings (a new check answered) are not the ones the tooltip was about.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the view is what is being watched.
  useEffect(() => setTip(undefined), [grammar.view]);
  useEffect(() => () => window.clearTimeout(tipTimer.current), []);
  const hover = useCallback(
    (offset: number | undefined) => {
      window.clearTimeout(tipTimer.current);
      const finding = offset === undefined ? undefined : grammar.at(offset);
      if (finding === undefined) {
        if (shown.current !== undefined && !overTip.current)
          tipTimer.current = window.setTimeout(() => setTip(undefined), 200);
        return;
      }
      if (shown.current?.finding === finding) return;
      tipTimer.current = window.setTimeout(() => {
        const at = editor.current?.rectOf(finding.from);
        if (at !== undefined) setTip({ finding, at });
      }, 300);
    },
    [grammar.at],
  );
  // Whether the definitions are input, by the build's scan of the saved file; the buffer's own text is read here.
  const definitions = useDefinitions(host, path, document.revision);
  const missing = useMissingDefinitions(document.text ?? "", definitions);
  const [firstUse, setFirstUse] = useState<{ path: string; line: number }>();
  const [deciding, setDeciding] = useState<{ proposal: Proposal; decision: Decision }>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();

  const { reload } = found;
  const decide = useCallback(async () => {
    if (!deciding) return;
    setBusy(true);
    try {
      const result = await host.request("manuscript.decide", {
        proposalId: deciding.proposal.id,
        decision: deciding.decision,
        confirmed: true,
      });
      setNotice(
        result.status === "stale"
          ? "The file changed since it was proposed, so nothing was applied."
          : undefined,
      );
    } catch (error) {
      setNotice(messageOf(error));
    } finally {
      setBusy(false);
      setDeciding(undefined);
      reload();
    }
  }, [deciding, host, reload]);

  const onDecide = useCallback(
    (proposal: Proposal, decision: Decision) => setDeciding({ proposal, decision }),
    [],
  );
  /**
   * Where the definitions line goes when this file does not input them and no file it inputs does (the build's scan), else
   * nothing: a file with no preamble gets no guess.
   */
  const preamble = useCallback(() => {
    const text = document.text ?? "";
    if (inputsDefinitions(text) || (definitions?.inputs === true && !definitions.own))
      return undefined;
    return definitionsPlace(text);
  }, [document.text, definitions]);
  /** A picker's choice: the text at the caret, and the preamble's line in the same undoable edit the first time. */
  const insert = useCallback(
    (text: string, block: boolean) => {
      const place = preamble();
      editor.current?.insert(text, {
        block,
        ...(place === undefined
          ? {}
          : { also: [{ offset: place.offset, text: `\n${DEFINITIONS_INPUT}` }] }),
      });
      if (place !== undefined) setFirstUse({ path, line: place.line });
    },
    [preamble, path],
  );
  const addLine = useCallback(() => {
    const place = preamble();
    if (place === undefined) return;
    editor.current?.insert("", {
      also: [{ offset: place.offset, text: `\n${DEFINITIONS_INPUT}` }],
    });
    setFirstUse({ path, line: place.line });
  }, [preamble, path]);
  /** The editor asked for its context menu: what is under the click decides which menu it is. */
  const openMenu = useCallback(
    (request: { x: number; y: number; offset: number }) => {
      setTip(undefined);
      const found = grammar.at(request.offset);
      if (found !== undefined) {
        const word = wordOf(found, document.text ?? "");
        setMenu({
          x: request.x,
          y: request.y,
          target: {
            kind: "finding",
            rule: found.message,
            suggestions: suggestionsOf(found),
            ...(word === undefined ? {} : { word }),
          },
          finding: { from: found.from, to: found.to, rule: found.rule },
        });
        return;
      }
      const onValue = valueAt(document.text ?? "", request.offset) !== undefined;
      setMenu({ x: request.x, y: request.y, target: { kind: onValue ? "value" : "selection" } });
    },
    [document.text, grammar.at],
  );
  /** Ctrl+B and Ctrl+I, which the Format submenu's hints promise; every other key is the citation list's. */
  const onKey = useCallback(
    (event: KeyboardEvent): boolean => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
        const wrapper = event.key === "b" ? "\\textbf{" : event.key === "i" ? "\\emph{" : undefined;
        if (wrapper !== undefined) {
          editor.current?.wrap(wrapper, "}");
          return true;
        }
      }
      return cite.onKey(event);
    },
    [cite.onKey],
  );
  const goTo = useCallback((target: number) => editor.current?.goToLine(target), []);

  const waiting = waitingOf(found.proposals).length;
  const status = useMemo<readonly StatusItem[]>(
    () => [
      statusOf(build, name),
      {
        icon: "sparkle",
        text: `${waiting} agent proposal${waiting === 1 ? "" : "s"} pending`,
        title: "Agent proposals waiting for a person to accept or reject them",
      },
      grammarStatus(grammar.view),
    ],
    [build, name, waiting, grammar.view],
  );

  const contribution = useMemo<LiveContributions>(
    () => ({
      sections: [
        {
          id: "outline",
          label: "Outline",
          children: <Outline path={path} outline={outline} onGoTo={goTo} />,
        },
      ],
      toolbar: <Toolbar file={name} build={build} onBuild={run} />,
      dock: {
        initial: "proposals",
        tabs: [
          {
            id: "build",
            label: "Build",
            icon: "hammer",
            panel: <BuildPanel file={name} build={build} pages={pages} onBuild={run} />,
          },
          {
            id: "proposals",
            label: "Proposals",
            icon: "diff",
            panel: (
              <Proposals
                proposals={found.proposals}
                error={found.error}
                notice={notice}
                onDecide={onDecide}
              />
            ),
          },
          { id: "comments", label: "Comments", icon: "comment", panel: <Comments /> },
        ],
      },
      status,
    }),
    [
      path,
      name,
      outline,
      goTo,
      build,
      pages,
      run,
      found.proposals,
      found.error,
      notice,
      onDecide,
      status,
    ],
  );
  const { contribute } = host;
  useEffect(() => contribute(contribution), [contribute, contribution]);

  if (document.text === undefined)
    return (
      <p className="notice is-warn" role="status">
        <Icon name="lock" />
        Not editable: the file is over the 2 MB edit limit
      </p>
    );
  return (
    <>
      <div className="split">
        <section className="pane" aria-label="LaTeX source">
          <div className="pane-head">
            <span className="path">{name}</span>
            {picker !== undefined && (
              <InsertPicker
                host={host}
                kind={picker}
                onInsert={insert}
                onClose={() => setPicker(undefined)}
              />
            )}
            <span className="grow" />
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label="Comment on the selection"
              {...unavailable("Commenting on a selection")}
            >
              <Icon name="comment" />
            </button>
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label="Note on the selection"
              {...unavailable("A note on a selection")}
            >
              <Icon name="note" />
            </button>
            {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the mode switch as a div with role="group" */}
            <div className="seg" role="group" aria-label="Editing mode">
              <button type="button" aria-pressed="true">
                <Icon name="pencil" size="sm" />
                Editing
              </button>
              <button
                type="button"
                aria-pressed="false"
                aria-disabled="true"
                title="Suggesting: not yet available. Edits go straight into the file."
              >
                <Icon name="pencil" size="sm" />
                Suggesting
              </button>
            </div>
          </div>
          {firstUse?.path === path && missing === undefined && (
            <FirstUseNotice line={firstUse.line} />
          )}
          {missing !== undefined && (
            <MissingNotice file={name} uses={missing} text={document.text} onAdd={addLine} />
          )}
          <div className="pane-body ed-pane">
            <div className="ed-scroll">
              <TextEditor
                path={path}
                value={document.text}
                language={languageOf(path)}
                readOnly={false}
                wrap
                label={`${name} source`}
                handle={editor}
                onReady={() => setReady(true)}
                onContextMenu={openMenu}
                diagnostics={grammar.diagnostics}
                onHover={hover}
                onChange={document.setText}
                onSave={() => void document.save()}
                onKey={onKey}
                onCursor={(position) => {
                  host.publishSelection(position);
                  if (position !== undefined) setLine(position.line);
                  cite.refresh();
                }}
              />
              {cite.open && (
                <CitePopup
                  options={cite.open.options}
                  selected={cite.open.selected}
                  top={cite.open.top}
                  kq={cite.open.kq}
                  onPick={cite.pick}
                />
              )}
            </div>
          </div>
        </section>
        <PdfPane path={path} line={line} build={build} serial={serial} onPages={setPages} />
      </div>
      {tip !== undefined && menu === undefined && (
        <GrammarTooltip
          finding={tip.finding}
          at={tip.at}
          onFix={(text) => {
            editor.current?.replaceRange(tip.finding.from, tip.finding.to, text);
            setTip(undefined);
          }}
          onIgnore={() => {
            grammar.act.ignoreRule(tip.finding.rule);
            setTip(undefined);
          }}
          onEnter={() => {
            overTip.current = true;
            window.clearTimeout(tipTimer.current);
          }}
          onLeave={() => {
            overTip.current = false;
            tipTimer.current = window.setTimeout(() => setTip(undefined), 200);
          }}
        />
      )}
      {menu !== undefined && (
        <ContextMenu
          label={
            menu.target.kind === "value"
              ? "Editor, ledger value"
              : menu.target.kind === "finding"
                ? "Editor, grammar finding"
                : "Editor, selection"
          }
          x={menu.x}
          y={menu.y}
          icons={menu.target.kind === "selection"}
          items={editorRows(menu.target, {
            clipboard: (command) => editor.current?.run(command),
            wrap: (before, after) => editor.current?.wrap(before, after),
            insert: setPicker,
            replace: (text) =>
              menu.finding &&
              editor.current?.replaceRange(menu.finding.from, menu.finding.to, text),
            addWord: () =>
              menu.target.kind === "finding" &&
              menu.target.word !== undefined &&
              grammar.act.addWord(menu.target.word),
            ignoreRule: () => menu.finding && grammar.act.ignoreRule(menu.finding.rule),
          })}
          onClose={(restoreFocus) => {
            setMenu(undefined);
            if (restoreFocus) editor.current?.focus();
          }}
        />
      )}
      {deciding && (
        <DecideDialog
          proposal={deciding.proposal}
          decision={deciding.decision}
          busy={busy}
          onConfirm={() => void decide()}
          onCancel={() => setDeciding(undefined)}
        />
      )}
    </>
  );
}
