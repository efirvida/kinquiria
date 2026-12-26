import { useLingui } from "@lingui/react/macro";
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import { ChangedOutside } from "../../ui/ChangedOutside";
import { LineDiff } from "../../ui/Diff";
import { changeRows } from "../../ui/diff-rows";
import { Row, Say } from "./page";
import { useWork } from "./useWork";

/** What came of saving a text: `now` is the text that is kept, which is another one when `saved` is false. */
export interface Written {
  readonly saved: boolean;
  readonly now: string;
}

/**
 * One text of a page that is kept in a file of the project. It is saved when the person leaves it, over the text they had
 * read: when the file has another one by then, nothing is written and they choose between the two.
 */
export function SavedText({
  stored,
  write,
  label,
  note,
  lines,
  refusal,
  focused = false,
}: {
  /** The text that is kept, as it was last read. */
  stored: string;
  /** Saves `text` only when the text that is kept is still `was`. */
  write(text: string, was: string): Promise<Written>;
  label: string;
  note?: ReactNode;
  /** How many lines are drawn; without it the text is one line, beside its name. */
  lines?: number;
  /** Why it cannot be empty, when it cannot. */
  refusal?: string;
  /** The person asked for this text: the keyboard goes to it when it is drawn. */
  focused?: boolean;
}) {
  const { t } = useLingui();
  const id = useId();
  const field = useRef<HTMLElement>(null);
  // Only when it is drawn: the keyboard is the person's from then on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (focused) field.current?.focus();
  }, []);
  /** What is being written, and the text it began from. */
  const [draft, setDraft] = useState<{ text: string; was: string }>();
  const [theirs, setTheirs] = useState<string>();
  const [saved, setSaved] = useState(false);
  const { busy, problem, run } = useWork();
  const text = draft?.text ?? stored;
  const empty = refusal !== undefined && text.trim() === "";
  const save = (was: string) =>
    void run(async () => {
      if (empty) throw new Error(refusal);
      const { saved: done, now } = await write(text, was);
      if (done || now === text.trim()) {
        // What was typed while this was saved is still to be saved, over what the file has now.
        setDraft((typed) =>
          typed === undefined || typed.text === text ? undefined : { text: typed.text, was: now },
        );
        setTheirs(undefined);
        setSaved(true);
      } else setTheirs(now);
    });
  const leave = () => {
    if (draft === undefined || theirs !== undefined || busy) return;
    if (draft.text === draft.was) setDraft(undefined);
    else save(draft.was);
  };
  const common = {
    id,
    value: text,
    "aria-invalid": empty,
    onChange: (event: { target: { value: string } }) => {
      setSaved(false);
      setDraft({ text: event.target.value, was: draft?.was ?? stored });
    },
    onBlur: leave,
  };
  const said = (
    <>
      <Say bad>{problem}</Say>
      <Say>{saved ? t`Saved.` : ""}</Say>
    </>
  );
  const question = theirs !== undefined && (
    <ChangedOutside
      title={t`This text was changed in the file while you were writing`}
      body={t`Nothing was saved. What the file has now is marked −, and yours +.`}
      busy={busy}
      onMine={() => save(theirs)}
      onOther={() => {
        setDraft(undefined);
        setTheirs(undefined);
      }}
    >
      <LineDiff rows={changeRows(theirs, text.trim())} label={t`What differs`} />
    </ChangedOutside>
  );
  if (lines === undefined)
    return (
      <>
        <Row label={label} labelFor={id} note={note} below={said}>
          <input
            className="input"
            type="text"
            autoComplete="off"
            ref={field as RefObject<HTMLInputElement | null>}
            {...common}
            onKeyDown={(event) => {
              if (event.key === "Enter") leave();
            }}
          />
        </Row>
        {question}
      </>
    );
  return (
    <>
      <div className="set-row is-text">
        <div>
          <p className="row-title">
            <label htmlFor={id}>{label}</label>
          </p>
          {note !== undefined && <p className="meta">{note}</p>}
        </div>
        <textarea
          className="textarea"
          rows={lines}
          ref={field as RefObject<HTMLTextAreaElement | null>}
          {...common}
        />
        {said}
      </div>
      {question}
    </>
  );
}
