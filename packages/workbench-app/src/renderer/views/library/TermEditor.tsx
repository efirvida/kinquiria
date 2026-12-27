import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { KeywordPicker } from "./KeywordPicker";
import { type ConceptView, conceptByForm } from "./keyword-index";
import { type KeywordOption, type TermDraft, termProblem } from "./term-editor";

/**
 * The ONE preferred term editor (docs/design/mockups/term-editor.js): variants are picked from the keywords that
 * exist, never typed. Keywords and the Review queue both open it; only what they do on save differs.
 */
export function TermEditor({
  title,
  submit,
  draft,
  keywords,
  concepts,
  scope,
  onSave,
  onCancel,
}: {
  title: string;
  submit?: string;
  draft: TermDraft;
  keywords: readonly KeywordOption[];
  /** The scope the keywords come from, for the name of the list. */
  scope: string;
  /** The project's preferred terms: a keyword one of them holds cannot be picked again. */
  concepts: readonly ConceptView[];
  onSave(result: { name: string; variants: string[] }): Promise<void>;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const [name, setName] = useState(draft.name);
  const [touched, setTouched] = useState(false);
  const [chosen, setChosen] = useState<string[]>([...new Set(draft.variants)]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const holders = conceptByForm(concepts);
  const problem = termProblem({ name, variants: chosen });
  const cancel = () => {
    if (!busy) onCancel();
  };
  const error = failure ?? (touched ? problem : undefined);
  return createPortal(
    <Modal title={title} className="kt-editor" onCancel={cancel}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setTouched(true);
          if (problem || busy) return;
          setBusy(true);
          setFailure(undefined);
          onSave({ name: name.trim(), variants: [...chosen] })
            .catch((reason: unknown) =>
              setFailure(reason instanceof Error ? reason.message : String(reason)),
            )
            .finally(() => setBusy(false));
        }}
      >
        <div className="dialog-field">
          <label className="field-label" htmlFor="term-name">
            <Trans>Preferred term</Trans>
          </label>
          <input
            className="input"
            id="term-name"
            data-autofocus
            autoComplete="off"
            required
            disabled={busy}
            aria-describedby="term-name-note"
            value={name}
            onChange={(event) => {
              setName(event.currentTarget.value);
              setTouched(true);
              setFailure(undefined);
            }}
          />
          <p className="field-help" id="term-name-note">
            <Trans>The word you want to see in the list: one of the variants or a new one.</Trans>
          </p>
        </div>
        <div className="dialog-field">
          <span className="field-label" id="term-variants-label">
            <Trans>Variants</Trans>{" "}
            <span className="tnum" id="term-picked-count">
              {chosen.length}
            </span>
          </span>
          <div id="term-picker">
            <KeywordPicker
              label={t`Keywords in ${scope}`}
              items={keywords}
              chosen={chosen}
              disabled={busy}
              filterId="term-filter"
              empty={t`Pick at least two keywords below.`}
              takenBy={(form) => {
                const holder = holders.get(form);
                return holder !== undefined && holder.id !== draft.conceptId
                  ? holder.preferredLabel
                  : undefined;
              }}
              onChange={(next) => {
                setChosen(next);
                setFailure(undefined);
              }}
            />
          </div>
        </div>
        <p className="notice is-error" role="alert" hidden={!error}>
          {error}
        </p>
        <p className="dialog-note kt-note">
          <Icon name="info" />
          <Trans>Your references keep the words their authors printed.</Trans>
        </p>
        <div className="dialog-actions">
          <button className="btn" type="button" id="term-cancel" disabled={busy} onClick={cancel}>
            <Trans>Cancel</Trans>
          </button>
          <button
            className="btn btn-primary"
            type="submit"
            disabled={busy || problem !== undefined}
          >
            {busy ? t`Saving…` : (submit ?? t`Save preferred term`)}
          </button>
        </div>
      </form>
    </Modal>,
    document.body,
  );
}
