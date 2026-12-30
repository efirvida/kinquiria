import { useLingui } from "@lingui/react/macro";
import type { EditorState } from "prosemirror-state";
import { useRef, useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { openPage } from "../../bridge/native";
import { baseName, lineOf, pathFrom } from "../../ui/paths";
import { TextEditor, type TextEditorHandle } from "../../ui/TextEditor";
import { useTextTools } from "../shared/text/useTextTools";
import { useWholeText } from "../shared/text/useWholeText";
import type { ViewerProps } from "../types";
import { FormatBar } from "./page/FormatBar";
import { PageEditor, type PageHandle } from "./page/PageEditor";
import { pageRows } from "./page/page-rows";

type Mode = "page" | "source" | "both";
/** How each file was last shown, while the application is open. */
const shown = new Map<string, Mode>();

/** Markdown as a page, as its text, or both side by side (files-text.html #markdown). It is written in either. */
export default function MarkdownViewer({ document, host, goTo }: ViewerProps) {
  const { t } = useLingui();
  const { path } = document;
  const name = baseName(path);
  const [chosen, setChosen] = useState<Mode>(() => shown.get(path) ?? "page");
  // An answer of Search in files is a line of the text: the text is shown.
  const seen = useRef(goTo);
  const [asked, setAsked] = useState(goTo !== undefined);
  if (seen.current !== goTo) {
    seen.current = goTo;
    if (goTo !== undefined && !asked) setAsked(true);
  }
  const mode = asked && chosen === "page" ? "source" : chosen;
  const editor = useRef<TextEditorHandle>(null);
  const { text, instead, cut } = useWholeText(document, host);
  const bridge = useBridge();
  const page = useRef<PageHandle>(null);
  const [state, setState] = useState<EditorState>();
  const withText = mode !== "page";
  const tools = useTextTools({
    document,
    host,
    editor,
    goTo,
    text: text ?? "",
    shown: withText && text !== undefined,
    page: {
      rows: () => (page.current && state ? pageRows(page.current, state) : []),
      selected: () => page.current?.selected() ?? "",
      focus: () => page.current?.focus(),
    },
    modes: {
      list: [
        { id: "page", label: t`Page` },
        { id: "source", label: t`Source` },
        { id: "both", label: t`Both` },
      ],
      on: mode,
      select: (id) => {
        shown.set(path, id as Mode);
        setAsked(false);
        setChosen(id as Mode);
      },
    },
  });
  if (text === undefined) return instead;
  const locked = document.text === undefined || document.read.limit !== undefined;
  const follow = (address: string) => {
    if (/^(https?:\/\/|mailto:)/i.test(address)) return openPage(bridge, address);
    const to = pathFrom(path, address);
    if (to) host.openAt(to, lineOf(address));
  };
  return (
    <>
      {cut}
      <div className={mode === "both" ? "md-split" : "md-split is-one"}>
        {withText && (
          <div className="ed-scroll">
            <TextEditor
              {...tools.editorProps}
              path={path}
              value={text}
              readOnly={locked}
              label={locked ? t`${name}, read only` : name}
              onChange={document.setText}
              onSave={() => void document.save()}
              onCursor={host.publishSelection}
            />
          </div>
        )}
        {mode !== "source" && (
          <div className="md-sheet">
            {!locked && <FormatBar state={state} page={page} />}
            <div className="md-page">
              <PageEditor
                key={path}
                text={text}
                onText={document.setText}
                label={t`${name} as a page`}
                readOnly={locked}
                path={path}
                follow={follow}
                onState={setState}
                onContextMenu={tools.openMenu}
                handle={page}
              />
            </div>
          </div>
        )}
      </div>
      {tools.contextMenu}
    </>
  );
}
