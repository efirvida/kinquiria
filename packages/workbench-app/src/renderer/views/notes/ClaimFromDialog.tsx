import { useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { useBridge } from "../../bridge/bridge";
import { AskDialog } from "../../ui/AskDialog";

/** A claim made where its first evidence is: a passage in the reader (reader-page.js `newClaim`) or a note (note-parts.js `claimFrom`). */
export function ClaimFromDialog({
  title,
  quote,
  suggested = "",
  note,
  evidence,
  onMade,
  onClose,
}: {
  title: string;
  quote?: string | undefined;
  suggested?: string;
  /** What will be made, in one sentence. */
  note: string;
  /** The note that marks the passage; it is made now when the passage has none. */
  evidence(): Promise<string>;
  onMade?(id: string): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const field = useId();
  const [text, setText] = useState(suggested);
  return (
    <AskDialog
      title={title}
      action={t`Make draft`}
      ready={text.trim() !== ""}
      act={async () => {
        const made = await bridge.request("ledger.claim.save", {
          text,
          evidence: [{ note: await evidence(), relation: "supports" }],
        });
        onMade?.(made.id);
      }}
      onClose={onClose}
    >
      {quote !== undefined && <blockquote className="quote">{quote}</blockquote>}
      <div className="dialog-field">
        <label className="field-label" htmlFor={field}>{t`What do you claim?`}</label>
        <textarea
          className="textarea"
          id={field}
          rows={3}
          data-autofocus
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      <p className="dialog-note">{note}</p>
    </AskDialog>
  );
}
