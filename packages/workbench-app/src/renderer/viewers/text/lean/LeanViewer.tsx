import { useLingui } from "@lingui/react/macro";
import { useEffect, useMemo, useRef, useState } from "react";
import type { TextEditorHandle } from "../../../ui/TextEditor";
import { HoverTip } from "../../shared/HoverTip";
import { TextBody } from "../../shared/text/TextBody";
import type { TextHost, ViewerProps } from "../../types";
import { GoalsPanel } from "./GoalsPanel";
import { hoverParts, symbolBefore } from "./lean";
import { useLean } from "./useLean";

/** How long the pointer rests on a name before Lean is asked what it is. */
const REST_MS = 350;

interface Tip {
  readonly offset: number;
  readonly at: { left: number; top: number; bottom: number };
  readonly said: readonly string[];
  readonly states: string;
  readonly about: string;
}

/** A Lean file (files-lean.html, ADR-0085): the text, and in the dock its goals and what it proves. */
export default function LeanViewer(props: Omit<ViewerProps, "host"> & { host: TextHost }) {
  const { t } = useLingui();
  const { document, host } = props;
  const editor = useRef<TextEditorHandle>(null);
  const text = document.text ?? "";
  const lean = useLean(host, document, text);

  const [tip, setTip] = useState<Tip>();
  const resting = useRef<{ timer?: ReturnType<typeof setTimeout>; mine: number }>({ mine: 0 });
  useEffect(() => () => clearTimeout(resting.current.timer), []);
  const hide = () => {
    const now = resting.current;
    now.mine++;
    clearTimeout(now.timer);
    now.timer = setTimeout(() => setTip(undefined), 120);
  };
  const onHover = (offset: number | undefined) => {
    hide();
    if (offset === undefined || lean.without !== undefined) return;
    const now = resting.current;
    const { mine } = now;
    const said = (lean.current?.messages ?? [])
      .filter(({ from, to }) => offset >= from && offset <= to)
      .map((message) => message.text);
    setTimeout(async () => {
      if (mine !== now.mine) return;
      const answer = await lean.about("proofs.hover", offset).catch(() => undefined);
      const at = editor.current?.rectOf(offset);
      if (mine !== now.mine || at === undefined) return;
      const known =
        answer?.state === "read" && "text" in answer
          ? hoverParts(answer.text)
          : { states: "", about: "" };
      if (said.length === 0 && known.states === "" && known.about === "") return;
      setTip({ offset, at, said, ...known });
    }, REST_MS);
  };

  const goToDefinition = () => {
    const offset = editor.current?.offset();
    if (offset === undefined) return;
    lean.about("proofs.definition", offset).then(
      (answer) => {
        if (answer.state !== "read") return;
        if ("line" in answer && answer.line !== undefined)
          editor.current?.goToLine(answer.line, answer.column);
        else if ("page" in answer && typeof answer.page === "string") host.openPage(answer.page);
      },
      () => undefined,
    );
  };
  /** `\R` and a space is ℝ. Tab writes the symbol alone. */
  const writeSymbol = (event: KeyboardEvent): boolean => {
    if (event.ctrlKey || event.metaKey || event.altKey || document.text === undefined) return false;
    if (event.key !== " " && event.key !== "Tab" && event.key !== "Enter") return false;
    const caret = editor.current?.caret();
    const end = editor.current?.offset();
    const found = caret && symbolBefore(caret.before);
    if (found === undefined || end === undefined) return false;
    editor.current?.replaceRange(end - found.length, end, found.symbol);
    return event.key === "Tab";
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: what the panel draws of `lean`.
  const panel = useMemo(
    () => <GoalsPanel lean={lean} path={document.path} />,
    [
      lean.read,
      lean.current,
      lean.without,
      lean.goals,
      lean.caret,
      lean.checking,
      lean.refused,
      document,
    ],
  );
  const version = lean.read?.check?.lean;
  return (
    <TextBody
      {...props}
      {...(version === undefined
        ? {}
        : { facts: { facts: [["Lean", t`${version}, with Mathlib ${version}`]] } })}
      code={{
        handle: editor,
        onKey: (event) => {
          if (event.key === "F12" && !event.ctrlKey && !event.altKey) {
            goToDefinition();
            return true;
          }
          return writeSymbol(event);
        },
        onCursor: lean.act.moved,
        onHover,
        complete: lean.complete,
        diagnostics: lean.diagnostics,
        rows: [{ label: t`Go to where it is defined`, keys: "F12", run: goToDefinition }],
        asks: [
          t`Finish this proof`,
          t`Explain this step`,
          t`Say what the theorem states, in words`,
        ],
        more: {
          live: { work: { label: t`Goals`, icon: "target", panel, besideDetails: true } },
          nodes: [panel],
          key: "goals",
        },
        over: tip && (
          <HoverTip
            at={tip.at}
            of={tip}
            className="ln-tip"
            onEnter={() => clearTimeout(resting.current.timer)}
            onLeave={hide}
          >
            {tip.said.map((said) => (
              <p key={said}>{said}</p>
            ))}
            {tip.states !== "" && <pre>{tip.states}</pre>}
            {tip.about !== "" && <p className="meta">{tip.about}</p>}
          </HoverTip>
        ),
      }}
    />
  );
}
