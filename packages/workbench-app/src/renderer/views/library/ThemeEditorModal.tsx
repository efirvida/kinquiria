import { Trans, useLingui } from "@lingui/react/macro";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { messageOf, useBridge } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { KeywordPicker } from "./KeywordPicker";
import {
  type EditorDraft,
  parentChoices,
  pickerItems,
  saveParams,
  validateDraft,
} from "./taxonomy-editor";
import {
  proposalDraft,
  type TaxonomyView,
  type ThemeProposalView,
  type ThemeView,
  treeRows,
} from "./theme-tree";
import type { Vocabulary } from "./useVocabulary";

/**
 * The theme editor (docs/design/mockups/theme-editor.js): a dialog with three columns, Theme | Includes |
 * Excludes. Includes and Excludes are picked from the keywords and preferred terms of the library, never typed.
 * Saving appends a line to the taxonomy's history.
 */
export function ThemeEditorModal({
  view,
  theme,
  proposal,
  vocabulary,
  onSaved,
  onCancel,
}: {
  view: TaxonomyView;
  /** The theme being edited; none: a new theme (or the one a proposal of the agent would make). */
  theme: ThemeView | undefined;
  /** The agent's proposal being accepted (review queue): the editor opens prefilled from it, and saving marks it accepted. */
  proposal?: ThemeProposalView;
  /** The keywords and preferred terms of the library the theme belongs to. */
  vocabulary: Vocabulary;
  /** The theme was saved: its id and the name it was saved under. */
  onSaved(themeId: string, label: string): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { groups, libraryId } = vocabulary;
  const title = theme === undefined ? t`New theme` : t`Edit theme`;
  const [draft, setDraft] = useState<EditorDraft>(
    proposal !== undefined
      ? proposalDraft(proposal, groups)
      : {
          label: theme?.label ?? "",
          parentId: theme?.parentId,
          definition: theme?.definition ?? "",
          includes: theme?.includes ?? [],
          excludes: theme?.excludes ?? [],
        },
  );
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);
  const items = useMemo(() => pickerItems(groups), [groups]);
  const parents = treeRows(view.themes)
    .rows.map((row) => row.theme)
    .filter((t) => parentChoices(view.themes, theme?.id).some((choice) => choice.id === t.id));
  const set = (patch: Partial<EditorDraft>) => {
    setDraft({ ...draft, ...patch });
    setProblem(undefined);
  };
  const cancel = () => {
    if (!saving) onCancel();
  };
  const save = () => {
    const message = validateDraft(draft, view.themes, theme?.id);
    if (message !== undefined) return setProblem(message);
    setSaving(true);
    bridge
      .request("taxonomy.theme.save", {
        ...saveParams(draft, theme?.id),
        ...(proposal === undefined ? {} : { proposalId: proposal.id }),
        ...(libraryId === null ? {} : { libraryId }),
      })
      .then(
        (saved) => onSaved(saved.themeId, draft.label.trim()),
        (error: unknown) => setProblem(messageOf(error)),
      )
      .finally(() => setSaving(false));
  };
  const picker = (side: "includes" | "excludes") => {
    const failure = vocabulary.error ?? vocabulary.conceptsError;
    if (failure !== undefined) return <p className="ref-line">{failure}</p>;
    if (vocabulary.loading)
      return (
        <p className="ref-line">
          <Trans>Loading keywords…</Trans>
        </p>
      );
    const other = side === "includes" ? t`Excludes` : t`Includes`;
    return (
      <KeywordPicker
        label={side === "includes" ? t`Includes` : t`Excludes`}
        items={items}
        chosen={draft[side]}
        filterId={`th-${side}-filter`}
        empty={
          side === "includes" ? t`No keyword yet: the theme stays empty.` : t`Nothing excluded.`
        }
        disabled={saving}
        takenBy={(form) =>
          draft[side === "includes" ? "excludes" : "includes"].includes(form) ? other : undefined
        }
        onChange={(chosen) => set({ [side]: chosen })}
      />
    );
  };
  return createPortal(
    <Modal title={title} labelledBy="th-edit-title" className="th-editor" onCancel={cancel}>
      <div className="th-editor-head">
        <h2 className="dialog-title" id="th-edit-title">
          {title}
        </h2>
        <p className="dialog-note">
          <Icon name="info" />
          {proposal === undefined
            ? t`The change is added to the theme’s history.`
            : t`Suggested by the agent. Change what you need, then accept.`}
        </p>
      </div>
      <form
        className="th-editor-cols"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <section className="th-col" aria-labelledby="th-col-theme">
          <h3 className="ref-label" id="th-col-theme">
            <Trans>Theme</Trans>
          </h3>
          <label className="field-label" htmlFor="th-label">
            <Trans>Theme name</Trans>
          </label>
          <input
            className="input"
            id="th-label"
            type="text"
            data-autofocus
            disabled={saving}
            value={draft.label}
            onChange={(event) => set({ label: event.target.value })}
          />
          <label className="field-label" htmlFor="th-parent">
            <Trans>Parent theme</Trans>
          </label>
          <select
            className="select"
            id="th-parent"
            disabled={saving}
            value={draft.parentId ?? ""}
            onChange={(event) =>
              set({ parentId: event.target.value === "" ? undefined : event.target.value })
            }
          >
            <option value="">{t`None (top level)`}</option>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.id}>
                {parent.label}
              </option>
            ))}
          </select>
          <label className="field-label" htmlFor="th-definition">
            <Trans>Definition</Trans>
          </label>
          <textarea
            className="textarea"
            id="th-definition"
            rows={6}
            disabled={saving}
            value={draft.definition}
            onChange={(event) => set({ definition: event.target.value })}
          />
        </section>
        <section className="th-col" aria-labelledby="th-inc-l">
          <h3 className="ref-label" id="th-inc-l">
            <Trans>Includes</Trans>
          </h3>
          <p className="field-help">
            <Trans>
              A reference is suggested for the theme when it has one of these keywords. A preferred
              term counts all its variants.
            </Trans>
          </p>
          <div className="th-picker" id="th-includes-picker">
            {picker("includes")}
          </div>
        </section>
        <section className="th-col" aria-labelledby="th-exc-l">
          <h3 className="ref-label" id="th-exc-l">
            <Trans>Excludes</Trans>
          </h3>
          <p className="field-help">
            <Trans>A reference with one of these is left out.</Trans>
          </p>
          <div className="th-picker" id="th-excludes-picker">
            {picker("excludes")}
          </div>
        </section>
      </form>
      <p className="notice is-error" role="alert" hidden={problem === undefined}>
        {problem}
      </p>
      <div className="dialog-actions th-editor-foot">
        <p className="meta">
          <Icon name="info" />
          <span>
            <Trans>
              A keyword is missing? Add it in <a href={HREF.keywords}>Keywords</a>.
            </Trans>
          </span>
        </p>
        <button className="btn" type="button" id="th-cancel" disabled={saving} onClick={cancel}>
          <Trans>Cancel</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          id="th-save"
          disabled={saving}
          onClick={save}
        >
          <Icon name="save" />
          <span>{proposal === undefined ? t`Save` : t`Accept`}</span>
        </button>
      </div>
    </Modal>,
    document.body,
  );
}
