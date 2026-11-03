import { useMemo, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { Unavailable } from "../../ui/Unavailable";
import { KeywordPicker } from "./KeywordPicker";
import type { KeywordListRow } from "./keyword-group-list";
import {
  PROPOSAL_NOTE,
  proposalDraft,
  type TaxonomyView,
  type ThemeProposalView,
  type ThemeView,
  treeRows,
} from "./taxonomy";
import {
  type EditorDraft,
  parentChoices,
  pickerItems,
  saveParams,
  validateDraft,
} from "./taxonomy-editor";

const unsaid = "The theme could not be saved.";

/**
 * The theme editor (docs/design/mockups/taxonomy.html `.th-editor`): a dialog with three columns, Theme | Includes |
 * Excludes. Includes and Excludes are picked from the keywords and preferred terms of the library, never typed.
 * Saving appends a line to the taxonomy's history.
 */
export function ThemeEditorModal({
  view,
  theme,
  proposal,
  libraryId,
  groups,
  keywords,
  onSaved,
  onCancel,
}: {
  view: TaxonomyView;
  /** The theme being edited; none: a new theme (or the one a proposal of the agent would make). */
  theme: ThemeView | undefined;
  /** The agent's proposal being accepted (review queue): the editor opens prefilled from it, and saving marks it accepted. */
  proposal?: ThemeProposalView;
  libraryId: string | undefined;
  groups: readonly KeywordListRow[];
  /** Why the keywords cannot be picked yet: loading, or the reason they failed. */
  keywords: { readonly loading: boolean; readonly error: string | undefined };
  /** The theme was saved: its id and the name it was saved under. */
  onSaved(themeId: string, label: string): void;
  onCancel(): void;
}) {
  const bridge = useBridge();
  const title =
    proposal !== undefined
      ? `Accept ${proposal.name} as a theme`
      : theme === undefined
        ? "New theme"
        : `Edit ${theme.label}`;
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
        ...(libraryId === undefined ? {} : { libraryId }),
      })
      .then(
        (saved) => onSaved(saved.themeId, draft.label.trim()),
        (error: unknown) => setProblem(messageOf(error) || unsaid),
      )
      .finally(() => setSaving(false));
  };
  const picker = (side: "includes" | "excludes") => {
    const other = side === "includes" ? "Excludes" : "Includes";
    if (keywords.error !== undefined)
      return <Unavailable title="Keywords">{keywords.error}</Unavailable>;
    if (keywords.loading)
      return <Unavailable title="Keywords">The keywords of the library are loading.</Unavailable>;
    return (
      <KeywordPicker
        label={side === "includes" ? "Includes" : "Excludes"}
        items={items}
        chosen={draft[side]}
        filterId={`th-${side}-filter`}
        empty={side === "includes" ? "No keyword yet: the theme stays empty." : "Nothing excluded."}
        disabled={saving}
        takenBy={(form) =>
          draft[side === "includes" ? "excludes" : "includes"].includes(form) ? other : undefined
        }
        onChange={(chosen) => set({ [side]: chosen })}
      />
    );
  };
  return (
    <Modal title={title} labelledBy="th-edit-title" className="th-editor" onCancel={cancel}>
      <div className="th-editor-head">
        <h2 className="dialog-title" id="th-edit-title">
          {title}
        </h2>
        <p className="dialog-note">
          <Icon name="info" />
          {proposal === undefined
            ? "Saving adds a line to the theme’s history: what changed, who and when."
            : PROPOSAL_NOTE}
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
            Theme
          </h3>
          <label className="field-label" htmlFor="th-label">
            Theme name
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
            Parent theme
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
            <option value="">None (top level)</option>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.id}>
                {parent.label}
              </option>
            ))}
          </select>
          <label className="field-label" htmlFor="th-definition">
            Definition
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
            Includes
          </h3>
          <p className="field-help">
            A source joins the theme when one of its keywords is here. A preferred term counts all
            its variants.
          </p>
          <div className="th-picker" id="th-includes-picker">
            {picker("includes")}
          </div>
        </section>
        <section className="th-col" aria-labelledby="th-exc-l">
          <h3 className="ref-label" id="th-exc-l">
            Excludes
          </h3>
          <p className="field-help">A keyword here keeps the source out of the theme.</p>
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
            Keywords come from the sources; make new ones or preferred terms in{" "}
            <a href={HREF.keywords}>Keywords</a>.
          </span>
        </p>
        <button className="btn" type="button" id="th-cancel" disabled={saving} onClick={cancel}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          type="button"
          id="th-save"
          disabled={saving}
          onClick={save}
        >
          <Icon name="save" />
          Save
        </button>
      </div>
    </Modal>
  );
}
