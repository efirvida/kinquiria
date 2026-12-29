import { useMemo, useRef } from "react";
import type { TextEditorHandle } from "../../ui/TextEditor";
import { TextBody } from "../shared/text/TextBody";
import { useHoverCard } from "../shared/useHoverCard";
import type { TextHelp, ViewerProps } from "../types";

const NONE = () => [];

/** A text whose place knows what can be written in it, and what is wrong there (analysis-folder.html#script-options). */
export function HelpedText({ help, ...props }: ViewerProps & { help: TextHelp }) {
  const editor = useRef<TextEditorHandle>(null);
  const text = props.document.text ?? "";
  const markers = useMemo(() => help.check(text), [help, text]);
  const { onHover, card } = useHoverCard(editor, async (offset) => {
    const said = markers.filter(({ from, to }) => offset >= from && offset <= to);
    if (said.length === 0) return undefined;
    return (
      <>
        {said.map(({ message }) => (
          <p key={message}>{message}</p>
        ))}
        <p className="meta">{said[0]?.source}</p>
      </>
    );
  });
  return (
    <TextBody
      {...props}
      code={{
        handle: editor,
        complete: help.complete,
        completeAfter: " -=,/",
        diagnostics: { markers, fixes: NONE },
        onHover,
        over: card,
      }}
    />
  );
}
