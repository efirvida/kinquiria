import { useLingui } from "@lingui/react/macro";
import type { EditorState } from "prosemirror-state";
import { useRef, useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { openPage } from "../../bridge/native";
import { messageOf } from "../../bridge/refusal";
import { Failure } from "../../ui/Failure";
import { baseName, lineOf, pathFrom } from "../../ui/paths";
import { TextEditor, type TextEditorHandle } from "../../ui/TextEditor";
import { useTextTools } from "../shared/text/useTextTools";
import { useWholeText } from "../shared/text/useWholeText";
import type { ViewerProps } from "../types";
import { FormatBar } from "./page/FormatBar";
import { PageEditor, type PageHandle } from "./page/PageEditor";
import { pageRows } from "./page/page-rows";
import { usePageFind } from "./page/usePageFind";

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
  const find = usePageFind(page, state);
  const [refused, setRefused] = useState<string>();
  const keep = async (blob: Blob) => {
    setRefused(undefined);
    try {
      const picture = await base64Of(blob);
      const kept = await host.request("files.picture", { path, picture, name: "image" });
      return baseName(kept.path);
    } catch (error) {
      setRefused(messageOf(error));
      return undefined;
    }
  };
  const withText = mode !== "page";
  const tools = useTextTools({
    document,
    host,
    editor,
    goTo,
    text: text ?? "",
    shown: withText && text !== undefined,
    page: {
      rows: () => (page.current && state ? pageRows(page.current, state, find.open) : []),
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
          // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the page and of its find bar pass here
          <div className="md-sheet" onKeyDown={find.onKeyDown}>
            {!locked && <FormatBar state={state} page={page} />}
            {find.bar}
            {refused !== undefined && <Failure>{refused}</Failure>}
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
                onPicture={keep}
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

async function base64Of(blob: Blob): Promise<string> {
  const read = new FileReader();
  const ended = new Promise((resolve, reject) => {
    read.onload = resolve;
    read.onerror = () => reject(read.error);
  });
  read.readAsDataURL(blob);
  await ended;
  return String(read.result).replace(/^[^,]*,/, "");
}
