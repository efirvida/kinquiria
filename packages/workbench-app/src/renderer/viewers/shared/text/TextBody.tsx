import { useLingui } from "@lingui/react/macro";
import { useRef } from "react";
import { baseName } from "../../../ui/paths";
import { TextEditor, type TextEditorHandle } from "../../../ui/TextEditor";
import type { LiveContributions, ViewerProps } from "../../types";
import { useTextTools } from "./useTextTools";
import { useWholeText } from "./useWholeText";

/**
 * A text file in the editor. It edits the document's shared buffer, never a copy (ADR-0060 §5); a text above the edit
 * limit opens for reading (files-text.html #too-large).
 */
export function TextBody({
  document,
  host,
  goTo,
  modes,
  label,
  menuName,
  kind,
  facts,
}: ViewerProps & {
  /** The ways to show the file, when the text is one of them (a table), with the names the text and its "…" have there. */
  modes?: LiveContributions["modes"];
  label?: string;
  menuName?: string;
  /** What the status bar calls it, and what Details says of it, when that is not the editor's language and its lines. */
  kind?: string;
  facts?: Pick<LiveContributions, "size" | "facts">;
}) {
  const { t } = useLingui();
  const name = baseName(document.path);
  const editor = useRef<TextEditorHandle>(null);
  const { text, instead, cut } = useWholeText(document, host);
  const tools = useTextTools({
    document,
    host,
    editor,
    goTo,
    text: text ?? "",
    shown: text !== undefined,
    modes,
    menuName,
    kindName: kind,
    facts,
  });
  if (text === undefined) return instead;
  const locked = document.text === undefined;
  return (
    <>
      {cut}
      <div className="ed-scroll">
        <TextEditor
          {...tools.editorProps}
          path={document.path}
          value={text}
          readOnly={locked}
          label={label ?? (locked ? t`${name}, read only` : name)}
          onChange={document.setText}
          onSave={() => void document.save()}
          onCursor={host.publishSelection}
        />
      </div>
      {tools.contextMenu}
    </>
  );
}
