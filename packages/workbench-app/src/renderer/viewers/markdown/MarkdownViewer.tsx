import { useLingui } from "@lingui/react/macro";
import { useRef, useState } from "react";
import { MarkdownText } from "../../ui/Markdown";
import { ProjectImage } from "../../ui/ProjectImage";
import { ProjectLink } from "../../ui/ProjectLink";
import { baseName } from "../../ui/paths";
import { TextEditor, type TextEditorHandle } from "../../ui/TextEditor";
import { useTextTools } from "../shared/text/useTextTools";
import { useWholeText } from "../shared/text/useWholeText";
import type { ViewerProps } from "../types";

type Mode = "page" | "source" | "both";
/** How each file was last shown, while the application is open. */
const shown = new Map<string, Mode>();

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
  const locked = document.text === undefined || document.read.limit !== undefined;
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
                link={(address, words) => (
                  <ProjectLink from={path} address={address} open={host.openAt}>
                    {words}
                  </ProjectLink>
                )}
                image={(src, alt) => <ProjectImage from={path} src={src} alt={alt} />}
              />
            </div>
          </div>
        )}
      </div>
      {tools.contextMenu}
    </>
  );
}
