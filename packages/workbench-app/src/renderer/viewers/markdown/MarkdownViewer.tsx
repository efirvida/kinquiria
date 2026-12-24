import { useLingui } from "@lingui/react/macro";
import { useRef, useState } from "react";
import { MarkdownText } from "../../ui/Markdown";
import { baseName, dirName } from "../../ui/paths";
import { TextEditor, type TextEditorHandle } from "../../ui/TextEditor";
import { useLegacyRead } from "../shared/legacyRead";
import { useTextTools } from "../shared/text/useTextTools";
import { useWholeText } from "../shared/text/useWholeText";
import type { HostApi, ViewerProps } from "../types";

type Mode = "page" | "source" | "both";
/** How each file was last shown, while the application is open. */
const shown = new Map<string, Mode>();

/** The project path an image of the text names, or nothing for an address outside the project. */
function imagePath(from: string, src: string): string | undefined {
  if (/^([a-z][a-z0-9+.-]*:|\/)/i.test(src)) return undefined;
  const parts = dirName(from) === "" ? [] : dirName(from).split("/");
  for (const part of decodeURI(src.split(/[?#]/)[0] ?? "").split("/")) {
    if (part === "..") {
      if (parts.pop() === undefined) return undefined;
    } else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
}

/** An image of the project, read through the bridge; where there is none to draw, its words stand for it. */
function PageImage({ host, path, alt }: { host: HostApi; path: string | undefined; alt: string }) {
  const { read } = useLegacyRead(host, path ?? "", "", path !== undefined && path !== "");
  return read?.kind === "image" ? <img src={read.dataUrl} alt={alt} /> : <span>{alt}</span>;
}

/** Markdown as a page, as its text, or both side by side (files-text.html #markdown). It is written in the text. */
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
  const withText = mode !== "page";
  const tools = useTextTools({
    document,
    host,
    editor,
    goTo,
    text: text ?? "",
    shown: withText && text !== undefined,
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
  const locked = document.text === undefined;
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
          <div className="md-page">
            {/* biome-ignore lint/a11y/useSemanticElements: the page is rich text, which no textarea holds */}
            <div
              role="textbox"
              aria-multiline="true"
              aria-readonly="true"
              aria-label={t`${name} as a page`}
              tabIndex={0}
              onContextMenu={(event) => {
                event.preventDefault();
                tools.openMenu({ x: event.clientX, y: event.clientY });
              }}
              onKeyDown={(event) => {
                if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
                event.preventDefault();
                const box = event.currentTarget.getBoundingClientRect();
                tools.openMenu({ x: box.left + 24, y: box.top + 24 });
              }}
            >
              <MarkdownText
                plain
                page
                math
                text={text}
                image={(src, alt) => (
                  <PageImage host={host} path={imagePath(path, src)} alt={alt} />
                )}
              />
            </div>
          </div>
        )}
      </div>
      {tools.contextMenu}
    </>
  );
}
