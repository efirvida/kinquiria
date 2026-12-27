import { useLingui } from "@lingui/react/macro";
import { type ReactNode, type RefObject, useRef } from "react";
import { baseName } from "../../../ui/paths";
import { TextEditor, type TextEditorHandle, type TextEditorProps } from "../../../ui/TextEditor";
import type { LiveContributions, TextHost, ViewerProps } from "../../types";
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
  code,
}: Omit<ViewerProps, "host"> & {
  host: TextHost;
  /** The ways to show the file, when the text is one of them (a table), with the names the text and its "…" have there. */
  modes?: LiveContributions["modes"];
  label?: string;
  menuName?: string;
  /** What the status bar calls it, and what Details says of it, when that is not the editor's language and its lines. */
  kind?: string;
  facts?: Pick<LiveContributions, "size" | "facts" | "columns">;
  /** What a text that runs adds to its editor (a script of Analysis): keys, names from the kernel, its blocks, and a card over it. */
  code?: Pick<TextEditorProps, "onKey" | "complete" | "lines"> & {
    readonly handle: RefObject<TextEditorHandle | null>;
    readonly over?: ReactNode;
  };
}) {
  const { t } = useLingui();
  const name = baseName(document.path);
  const own = useRef<TextEditorHandle>(null);
  const editor = code?.handle ?? own;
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
  const locked = document.text === undefined || document.read.limit !== undefined;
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
          onKey={(event) => code?.onKey?.(event) === true || tools.editorProps.onKey(event)}
          {...(code?.complete === undefined ? {} : { complete: code.complete })}
          {...(code?.lines === undefined ? {} : { lines: code.lines })}
        />
        {code?.over}
      </div>
      {tools.contextMenu}
    </>
  );
}
