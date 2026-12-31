import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { messageOf, refusalOf, useBridge, useRequest } from "../../bridge/bridge";
import { goReference, HREF } from "../../route";
import { isoMinute } from "../../ui/day";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { useShortPath } from "../../ui/useShortPath";
import { usePdfSelection } from "../reader/use-selection";
import { useDoiFill } from "./doi-fill";
import { KeywordSuggest } from "./KeywordSuggest";
import { keywordGroupList, type ProvenanceIndex } from "./keyword-group-list";
import type { ConceptView, KeywordIndex } from "./keyword-index";
import type { Suggestable } from "./keyword-suggest";
import {
  addedKeywords,
  applySelection,
  CLEARABLE,
  type EditRefusal,
  refusalFrom as editRefusalFrom,
  hasChanges,
  heldKeywordLabel,
  loadedValues,
  markOf,
  planEdit,
  SELECTION_FIELDS,
  selectionLabel,
  typedFields,
} from "./library-edit";
import {
  EDIT_FIELDS,
  type EditField,
  editsFrom,
  formValues,
  fromOf,
  kindOf,
  provenanceOf,
  typeOptions,
} from "./library-import";
import { type InboxRow, type Location, nameOf, type SourceDetail } from "./types";
import { useVocabulary } from "./useVocabulary";

const NO_LOCATIONS: readonly Location[] = [];

/** The library's keywords and preferred terms as the field suggests them: a term with its variants, a keyword with its label. */
export function keywordChoices(
  index: KeywordIndex | undefined,
  concepts: readonly ConceptView[] | undefined,
  provenance: ProvenanceIndex | undefined,
): Suggestable[] {
  if (index === undefined || concepts === undefined) return [];
  const seen = new Set<string>();
  return keywordGroupList(index.groups, concepts, {
    includeEmpty: true,
    ...(provenance === undefined ? {} : { provenance }),
  }).flatMap((entry) => {
    if (seen.has(entry.label)) return [];
    seen.add(entry.label);
    return [
      {
        form: entry.label,
        count: entry.sourceCount,
        term: entry.kind === "term",
        variants: entry.kind === "term" ? entry.members.map((member) => member.label) : [],
      },
    ];
  });
}

interface Row {
  readonly name: EditField;
  readonly label: string;
  readonly control: "input" | "mono" | "short" | "textarea" | "keywords" | "type";
}

/** The mockup's field rows, in its order: the label, the control's classes and whether the row spans the form. */
function useRows(): readonly Row[] {
  const { t } = useLingui();
  return [
    { name: "title", label: t`Title`, control: "input" },
    { name: "authors", label: t`Authors`, control: "input" },
    { name: "year", label: t`Year`, control: "short" },
    { name: "venue", label: t`Venue`, control: "input" },
    { name: "doi", label: "DOI", control: "mono" },
    { name: "issn", label: "ISSN", control: "mono" },
    { name: "isbn", label: "ISBN", control: "mono" },
    { name: "url", label: "URL", control: "mono" },
    { name: "abstract", label: t`Abstract`, control: "textarea" },
    { name: "keywords", label: t`Keywords`, control: "keywords" },
    { name: "volume", label: t`Volume`, control: "short" },
    { name: "pages", label: t`Pages`, control: "short" },
    { name: "publisher", label: t`Publisher`, control: "input" },
    { name: "type", label: t`Type`, control: "type" },
  ];
}

/** The control of one field row, as the mockup draws it: one component for the inbox's editor and the accepted reference's. */
function FieldControl({
  field,
  value,
  onChange,
  keywords,
  describedBy,
  autoFocus,
  disabled,
}: {
  field: Row;
  value: string;
  onChange(value: string): void;
  keywords: {
    items: readonly Suggestable[];
    unavailable: boolean;
    held?: readonly string[];
    hint?: ReactNode;
  };
  describedBy?: string;
  autoFocus?: boolean;
  /** A field being cleared is not edited (the mockup disables it). */
  disabled?: boolean;
}) {
  const id = `ed-${field.name}-in`;
  const types = typeOptions();
  switch (field.control) {
    case "textarea":
      return (
        <textarea
          className="textarea"
          id={id}
          name={field.name}
          rows={3}
          value={value}
          disabled={disabled === true}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "type":
      return (
        <select
          className="select"
          id={id}
          name={field.name}
          value={value}
          disabled={disabled === true}
          onChange={(e) => onChange(e.target.value)}
        >
          {/* A stored type keeps its own value, and takes the place of the choice that reads the same. */}
          {types
            .filter((option) => option.value === value || option.label !== kindOf(value))
            .map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          {!types.some((option) => option.value === value) && (
            <option value={value}>{kindOf(value)}</option>
          )}
        </select>
      );
    case "keywords":
      return (
        <KeywordSuggest
          id={id}
          name={field.name}
          value={value}
          items={keywords.items}
          unavailable={keywords.unavailable}
          onChange={onChange}
          {...(keywords.held === undefined ? {} : { held: keywords.held })}
          {...(keywords.hint === undefined ? {} : { hint: keywords.hint })}
        />
      );
    case "mono":
      return (
        <input
          className="input mono"
          id={id}
          name={field.name}
          autoComplete="off"
          value={value}
          disabled={disabled === true}
          {...(describedBy === undefined ? {} : { "aria-describedby": describedBy })}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case "short":
      return (
        <input
          className="input ed-short"
          id={id}
          name={field.name}
          autoComplete="off"
          value={value}
          inputMode={field.name === "year" ? "numeric" : undefined}
          disabled={disabled === true}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    default:
      return (
        <input
          className="input"
          id={id}
          name={field.name}
          autoComplete="off"
          value={value}
          disabled={disabled === true}
          onChange={(e) => onChange(e.target.value)}
          {...(autoFocus === true ? { "data-autofocus": "" } : {})}
        />
      );
  }
}

/** Where the editor is drawn: a dialog over the page, or the dock's own column beside the PDF (the reader's Reference tab). */
export type EditorLayout = "dialog" | "inline";

/**
 * The frame of the editor, which is all that differs between its two layouts (docs/design/mockups/reference-editor.js): a
 * modal dialog with its header and actions inside the form, or a column of the reader's dock (no scrim, so the PDF stays
 * beside it) with Cancel and Save in the dock's foot.
 */
function EditorFrame({
  layout,
  accepted,
  title,
  saveLabel,
  note,
  busy,
  onCancel,
  onSubmit,
  noSave,
  saveOff,
  children,
}: {
  layout: EditorLayout;
  /** An accepted reference's editor (Clear, keywords only grow) or a waiting document's. */
  accepted: boolean;
  title?: string;
  saveLabel?: string;
  note: ReactNode;
  busy: boolean;
  onCancel(): void;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  /** The editor could not load what it edits: only Cancel is offered. */
  noSave?: boolean;
  /** Save waits (a refresh's updates are undecided); the reason is its title. */
  saveOff?: string;
  children: ReactNode;
}) {
  const { t } = useLingui();
  const name = title ?? t`Edit metadata`;
  const heading = useRef<HTMLHeadingElement>(null);
  const inline = layout === "inline";
  useEffect(() => {
    // The button that opened the editor leaves with the summary it was in; focus goes to the heading, which leaves the PDF's selection alone.
    if (inline) heading.current?.focus({ preventScroll: true });
  }, [inline]);
  const actions = (
    <>
      <button className="btn" type="button" id="ed-cancel" onClick={onCancel}>
        <Trans>Cancel</Trans>
      </button>
      {noSave !== true && (
        <button
          className="btn btn-primary"
          type="submit"
          id="ed-save"
          disabled={busy || saveOff !== undefined}
          {...(saveOff === undefined ? {} : { title: saveOff })}
          {...(inline ? { form: "ed-form" } : {})}
        >
          {saveLabel ?? t`Save`}
        </button>
      )}
    </>
  );
  const form = (
    <form id="ed-form" noValidate onSubmit={onSubmit}>
      {children}
      {!inline && <div className="dialog-actions">{actions}</div>}
    </form>
  );
  if (!inline)
    return createPortal(
      <Modal
        title={name}
        className={`edit-ref${accepted ? " is-accepted" : ""}`}
        header={{ icon: <Icon name="pencil" size="lg" />, note }}
        onCancel={onCancel}
      >
        {form}
      </Modal>,
      document.body,
    );
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws a div with role=region; a section would restyle it */}
      <div
        className="dock-scroll ref-scroll rd-edit"
        role="region"
        aria-label={name}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users scroll this region
        tabIndex={0}
      >
        <section className={`edit-ref is-inline${accepted ? " is-accepted" : ""}`}>
          <div className="ed-head">
            <h3 className="ref-label" id="ed-title" tabIndex={-1} ref={heading}>
              {name}
            </h3>
            <p className="dialog-note" id="ed-note">
              {note}
            </p>
          </div>
          {form}
        </section>
      </div>
      <div className="dock-foot" id="ref-edit-foot">
        {actions}
      </div>
    </>
  );
}

/**
 * One field row. In the inline layout the label sits above its control, and the fields a passage of the PDF can fill have the
 * button that puts the selected text in them (Use the selected text as <field>): replaced for a single-value field, added
 * for the abstract and the keywords. Disabled, with the reason, while nothing is selected.
 */
function EditRow({
  field,
  layout,
  control,
  mark,
  tail,
  picked,
  onUse,
  off,
}: {
  field: Row;
  layout: EditorLayout;
  control: ReactNode;
  mark: ReactNode;
  tail?: ReactNode;
  picked: string;
  onUse(passage: string): void;
  /** The field is being cleared: the passage cannot go in it. */
  off?: boolean;
}) {
  const { t } = useLingui();
  const label = (
    <label className="field-label" htmlFor={`ed-${field.name}-in`}>
      {field.label}
    </label>
  );
  const adds = field.name === "abstract" || field.name === "keywords";
  const unavailable = picked === "" || off === true;
  return (
    <div className={`ed-row${field.control === "textarea" ? " ed-row-wide" : ""}`}>
      {layout === "inline" && SELECTION_FIELDS.includes(field.name) ? (
        <div className="ed-label-line">
          {label}
          <button
            className="btn btn-ghost btn-icon btn-sm ed-use"
            type="button"
            data-use={field.name}
            aria-label={selectionLabel(field.label)}
            title={
              picked === ""
                ? t`Select text in the PDF first`
                : adds
                  ? t`Add the selected text to ${field.label}`
                  : t`Put the selected text in ${field.label}`
            }
            disabled={unavailable}
            aria-disabled={unavailable}
            // The click must not take the PDF's selection away.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onUse(picked)}
          >
            <Icon name="corner-down" />
          </button>
        </div>
      ) : (
        label
      )}
      {control}
      <span className="ed-prov" data-prov={field.name}>
        {mark}
      </span>
      {tail}
    </div>
  );
}

/** What a field's provenance looks like: a typed mark, the source it was read from, or that nothing was read. */
export function Provenance({
  state,
  label,
}: {
  state: "typed" | "read" | "none" | "cleared" | "kept";
  label: string;
}) {
  if (state === "cleared")
    return (
      <span className="chip">
        <Icon name="x" />
        {label}
      </span>
    );
  if (state === "typed")
    return (
      <span className="chip typed-chip">
        <Icon name="pencil" />
        {label}
      </span>
    );
  if (state === "read")
    return (
      <span className="chip">
        <Icon name="file-text" />
        {label}
      </span>
    );
  return <span className="meta">{label}</span>;
}

/** The editor's values, and which of them the record filled (so they read "From the record found", not "Typed by you"). */
interface Form {
  readonly values: Record<EditField, string>;
  readonly filled: Partial<Record<EditField, string>>;
}

/**
 * A field the person typed is never overwritten by the record: it is typed when it differs from what the file had
 * and from what the record filled in.
 */
function typedIn(form: Form, name: EditField, initial: Record<EditField, string>): boolean {
  const value = form.values[name];
  return value !== initial[name] && value !== form.filled[name];
}

/** The record's values laid over the form: every field the record holds, except one the person typed. */
function withRecord(
  form: Form,
  found: Partial<Record<EditField, string>>,
  initial: Record<EditField, string>,
): Form {
  const values = { ...form.values };
  const filled = { ...form.filled };
  for (const [name, value] of Object.entries(found) as [EditField, string][]) {
    if (typedIn(form, name, initial)) continue;
    values[name] = value;
    filled[name] = value;
  }
  return { values, filled };
}

/** A refusal of what was typed: a duplicate names the record it collides with; anything else is shown as said. */
type Refusal =
  | {
      readonly kind: "duplicate";
      readonly field: "DOI" | "ISBN";
      readonly value: string;
      readonly library: string;
      readonly ref: string;
    }
  | { readonly kind: "other"; readonly message: string };

function refusalFrom(failure: unknown): Refusal {
  const refusal = editRefusalFrom(refusalOf(failure).code, messageOf(failure));
  return refusal.kind === "duplicate"
    ? refusal
    : { kind: "other", message: "message" in refusal ? refusal.message : messageOf(failure) };
}

type Edits = Methods["imports.update"]["params"]["fields"];

/**
 * The editor of a reference that is in no library yet: a waiting document (imports-inbox.html `#edit-ref`) or a new one
 * typed by hand. `onSave` gets only the changed fields. A refusal is shown here and the editor stays open, so nothing
 * typed is lost.
 */
function DraftEditor({
  initial,
  libraryId,
  layout,
  title,
  saveLabel,
  note,
  top,
  provenance,
  onSave,
  onCancel,
  onDiscard,
}: {
  initial: Record<EditField, string>;
  /** The library whose keywords are suggested. */
  libraryId: string;
  layout: EditorLayout;
  title?: string;
  saveLabel?: string;
  note: ReactNode;
  /** What stands over the fields. */
  top?: ReactNode;
  provenance(
    field: EditField,
    current: string,
  ): { state: "typed" | "read" | "none"; label: string };
  onSave(edits: Edits): Promise<void>;
  onCancel(): void;
  /** Discards the document (the refusal of a held DOI offers it); the caller confirms first. */
  onDiscard?: (() => void) | undefined;
}) {
  const { t } = useLingui();
  const rows = useRows();
  const picked = usePdfSelection(layout === "inline");
  const [form, setForm] = useState<Form>({ values: initial, filled: {} });
  const [refusal, setRefusal] = useState<Refusal>();
  const [busy, setBusy] = useState(false);
  const doiFill = useDoiFill({
    doi: form.values.doi,
    refresh: false,
    onRecord: (found) => setForm((previous) => withRecord(previous, found, initial)),
  });
  // The keyword list of the document's library, read the way the Keywords view reads it (the same hook as the term editor).
  const keywords = useKeywordChoices(libraryId);

  const setField = (name: EditField, value: string) =>
    setForm((previous) => ({ ...previous, values: { ...previous.values, [name]: value } }));

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const edits = editsFrom(initial, form.values);
    if (Object.keys(edits).length === 0) {
      onCancel();
      return;
    }
    setBusy(true);
    setRefusal(undefined);
    try {
      await onSave(edits as Edits);
    } catch (failure) {
      const next = refusalFrom(failure);
      setRefusal(next);
      if (next.kind === "duplicate")
        document.getElementById(next.field === "DOI" ? "ed-doi-in" : "ed-isbn-in")?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <EditorFrame
      layout={layout}
      accepted={false}
      busy={busy}
      onCancel={onCancel}
      onSubmit={(event) => void save(event)}
      note={note}
      {...(title === undefined ? {} : { title })}
      {...(saveLabel === undefined ? {} : { saveLabel })}
    >
      <>
        {refusal !== undefined && (
          <RefusalNotice refusal={refusal}>
            {onDiscard !== undefined && (
              <button className="btn btn-sm" type="button" id="ed-discard" onClick={onDiscard}>
                <Trans>Discard this document</Trans>
              </button>
            )}
          </RefusalNotice>
        )}
        {top}
        <div className="ed-grid">
          {rows.map((field) => {
            const current = form.values[field.name];
            const filled = form.filled[field.name];
            const prov =
              filled !== undefined && current === filled
                ? { state: "read" as const, label: t`From the record found` }
                : provenance(field.name, current);
            const set = (value: string) => {
              if (field.name === "doi") doiFill.reset();
              setField(field.name, value);
            };
            const control = (
              <FieldControl
                field={field}
                value={current}
                onChange={set}
                keywords={keywords}
                {...(field.name === "doi" ? { describedBy: "ed-fill-msg" } : {})}
                {...(field.name === "title" ? { autoFocus: true } : {})}
              />
            );
            return (
              <EditRow
                key={field.name}
                field={field}
                layout={layout}
                picked={picked}
                onUse={(passage) => set(applySelection(field.name, current, passage))}
                control={
                  field.name === "doi" ? (
                    <div className="ed-doi-line">
                      {control}
                      {doiFill.button}
                    </div>
                  ) : (
                    control
                  )
                }
                mark={<Provenance state={prov.state} label={prov.label} />}
                tail={field.name === "doi" ? doiFill.message : undefined}
              />
            );
          })}
        </div>
      </>
    </EditorFrame>
  );
}

/** Why what was typed is not saved; a record that already holds the identifier is linked. */
function RefusalNotice({ refusal, children }: { refusal: EditRefusal; children?: ReactNode }) {
  return (
    <div className="notice is-error" id="ed-refusal" role="alert">
      <Icon name="x-circle" />
      <div>
        {refusal.kind === "duplicate" ? (
          <>
            <p>
              <Trans>
                <b>Not saved.</b> {refusal.field} <code>{refusal.value}</code> already belongs to{" "}
                <b>{refusal.library}</b>, as <code>{refusal.ref}</code>. The same work would be kept
                twice.
              </Trans>
            </p>
            <div className="refusal-actions">
              {refusal.ref.includes(":") && (
                <a
                  className="btn btn-sm"
                  href={HREF.library}
                  onClick={(event) => {
                    event.preventDefault();
                    goReference(refusal.ref);
                  }}
                >
                  <Trans>Open {refusal.ref}</Trans>
                </a>
              )}
              {children}
            </div>
          </>
        ) : refusal.kind === "keyword" ? (
          <p>
            <Trans>
              <b>Not saved.</b> The keyword <code>{refusal.keyword}</code> is already held by the
              library. A keyword is a declared label and cannot be attached to a second reference
              from here. Nothing was saved, not even the other changes.
            </Trans>
          </p>
        ) : (
          <p>
            <Trans>
              <b>Not saved.</b> {refusal.message}
            </Trans>
          </p>
        )}
      </div>
    </div>
  );
}

/** The keywords a library has, as the keyword field suggests them. */
function useKeywordChoices(libraryId: string) {
  const libraries = useRequest("library.libraries", {});
  const path = useMemo<readonly Location[]>(
    () => libraries.data?.path ?? NO_LOCATIONS,
    [libraries.data],
  );
  const { index, concepts, provenance, error, conceptsError } = useVocabulary(path, libraryId);
  const items = useMemo(
    () => keywordChoices(index, concepts, provenance),
    [index, concepts, provenance],
  );
  return {
    items,
    unavailable:
      error !== undefined || conceptsError !== undefined || libraries.error !== undefined,
  };
}

/** The reference editor for one document waiting for a library: Save sends the changed fields to imports.update. */
export function ReferenceEditor({
  row,
  layout = "dialog",
  onSaved,
  onCancel,
  onDiscard,
}: {
  row: InboxRow;
  layout?: EditorLayout;
  onSaved(): void;
  onCancel(): void;
  onDiscard?(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [initial] = useState(() => formValues(row));
  const at = isoMinute(row.importedAt);
  const source = useShortPath()(fromOf(row));
  return (
    <DraftEditor
      initial={initial}
      libraryId={row.libraryId}
      layout={layout}
      note={t`Imported ${at} from ${source}. Fields you type are marked as typed; the file itself is not changed.`}
      provenance={(field, current) => provenanceOf(row, field, current, initial[field])}
      onSave={async (fields) => {
        await bridge.request("imports.update", { id: row.id, fields });
        onSaved();
      }}
      onCancel={onCancel}
      onDiscard={onDiscard}
    />
  );
}

const EMPTY = Object.fromEntries(
  EDIT_FIELDS.map((field) => [field, field === "type" ? "unknown" : ""]),
) as Record<EditField, string>;

/** A reference nobody could find, typed by hand and added to a library ("Type it yourself…"). */
export function NewReferenceEditor({
  libraries,
  libraryId,
  onLibrary,
  onAdded,
  onCancel,
}: {
  libraries: readonly Location[];
  libraryId: string;
  onLibrary(libraryId: string): void;
  onAdded(ref: string): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  return (
    <DraftEditor
      initial={EMPTY}
      libraryId={libraryId}
      layout="dialog"
      title={t`Add a reference`}
      saveLabel={t`Add`}
      note={t`What you type is marked as typed by you.`}
      top={
        <div className="lb-field">
          <label htmlFor="add-to">
            <Trans>Add to</Trans>
          </label>
          <LibrarySelect id="add-to" libraries={libraries} value={libraryId} onChange={onLibrary} />
        </div>
      }
      provenance={(field, current) =>
        current === EMPTY[field]
          ? { state: "none", label: t`Empty` }
          : { state: "typed", label: t`Typed by you` }
      }
      onSave={async (fields) =>
        onAdded((await bridge.request("library.reference.add", { libraryId, fields })).qualifiedRef)
      }
      onCancel={onCancel}
    />
  );
}

/** The libraries a reference can go into, as one field. */
export function LibrarySelect({
  id,
  libraries,
  value,
  onChange,
}: {
  id: string;
  libraries: readonly Location[];
  value: string;
  onChange(libraryId: string): void;
}) {
  return (
    <select
      className="select"
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {libraries.map((library) => (
        <option key={library.id} value={library.id}>
          {nameOf(library)}
        </option>
      ))}
    </select>
  );
}

/**
 * The reference editor for a reference already in a library (ADR-0057; docs/design/mockups/reference-editor.js, opened by
 * library.html `#ref-edit` and the reference modal). It loads `library.source`, saves with `library.source.edit` and sends
 * only the fields that changed, the fields cleared explicitly and the keywords that are new. A refusal is said in words and
 * the dialog stays open, so nothing typed is lost.
 */
export function AcceptedReferenceEditor({
  qualifiedRef,
  layout = "dialog",
  onSaved,
  onCancel,
}: {
  qualifiedRef: string;
  layout?: EditorLayout;
  onSaved(): void;
  onCancel(): void;
}) {
  const detail = useRequest("library.source", { qualifiedRef });
  const note = useEditNote();
  if (detail.error !== undefined)
    return (
      <EditorFrame
        layout={layout}
        accepted
        busy={false}
        noSave
        note={note}
        onCancel={onCancel}
        onSubmit={(event) => event.preventDefault()}
      >
        <Failure>{detail.error}</Failure>
      </EditorFrame>
    );
  if (detail.data === undefined) return null;
  return (
    <AcceptedForm detail={detail.data} layout={layout} onSaved={onSaved} onCancel={onCancel} />
  );
}

function useEditNote(): string {
  const { t } = useLingui();
  return t`What you change here is your own assertion, laid over what was read from the file and the records. The original stays in the history; nothing is overwritten.`;
}

function AcceptedForm({
  detail,
  layout,
  onSaved,
  onCancel,
}: {
  detail: SourceDetail;
  layout: EditorLayout;
  onSaved(): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const rows = useRows();
  const note = useEditNote();
  const bridge = useBridge();
  const picked = usePdfSelection(layout === "inline");
  const loaded = useMemo(() => loadedValues(detail), [detail]);
  const typed = useMemo(() => typedFields(detail), [detail]);
  const held = detail.metadata.keywords;
  const [values, setValues] = useState<Record<EditField, string>>(loaded);
  const [cleared, setCleared] = useState<ReadonlySet<EditField>>(new Set());
  /** What a refresh from the DOI put in each field; a field still holding it is marked From the record found. */
  const [filled, setFilled] = useState<Partial<Record<EditField, string>>>({});
  /** The fields a refresh changed that the person has not decided on yet, with the value each had. */
  const [pending, setPending] = useState<Partial<Record<EditField, string>>>({});
  const [decided, setDecided] = useState(false);
  const [refusal, setRefusal] = useState<EditRefusal>();
  const [busy, setBusy] = useState(false);
  const choices = useKeywordChoices(detail.libraryId);

  /** Accepting keeps the new value; keeping the previous puts the old one back. */
  const decide = (names: readonly EditField[], accept: boolean) => {
    if (!accept)
      setValues((previous) => {
        const back = { ...previous };
        for (const name of names) back[name] = pending[name] ?? previous[name];
        return back;
      });
    setFilled((previous) => {
      const next = { ...previous };
      if (!accept) for (const name of names) delete next[name];
      return next;
    });
    setPending((previous) => {
      const next = { ...previous };
      for (const name of names) delete next[name];
      return next;
    });
    setDecided(true);
  };

  /** The record laid over the form: every field it holds, except one the person typed (before or in this session) or cleared. */
  const doiFill = useDoiFill({
    doi: values.doi,
    refresh: true,
    updates: {
      count: Object.keys(pending).length,
      decided,
      acceptAll: () => decide(Object.keys(pending) as EditField[], true),
      keepAll: () => decide(Object.keys(pending) as EditField[], false),
    },
    onRecord: (found) => {
      const next = { ...filled };
      const update: Partial<Record<EditField, string>> = {};
      const proposed: Partial<Record<EditField, string>> = {};
      setDecided(false);
      for (const [name, value] of Object.entries(found) as [EditField, string][]) {
        if (name === "keywords" || cleared.has(name) || typed.has(name)) continue;
        if (values[name] !== loaded[name] && values[name] !== filled[name]) continue;
        update[name] = value;
        next[name] = value;
        if (values[name] !== value) proposed[name] = pending[name] ?? values[name];
      }
      setValues((previous) => ({ ...previous, ...update }));
      setFilled(next);
      setPending(proposed);
    },
  });

  const toggleClear = (name: EditField) => {
    const next = new Set(cleared);
    if (next.has(name)) {
      next.delete(name);
      setValues((previous) => ({ ...previous, [name]: loaded[name] }));
    } else {
      next.add(name);
      setValues((previous) => ({ ...previous, [name]: "" }));
    }
    setCleared(next);
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (Object.keys(pending).length > 0) return;
    const plan = planEdit(loaded, values, cleared, held);
    if (!hasChanges(plan)) {
      onCancel();
      return;
    }
    setBusy(true);
    setRefusal(undefined);
    try {
      await bridge.request("library.source.edit", {
        qualifiedRef: detail.qualifiedRef,
        fields: plan.fields,
        ...(plan.clear.length > 0 ? { clear: plan.clear } : {}),
      });
      onSaved();
    } catch (failure) {
      const raised = editRefusalFrom(refusalOf(failure).code, messageOf(failure));
      const next =
        raised.kind === "keyword"
          ? {
              ...raised,
              keyword: heldKeywordLabel(raised.keyword, addedKeywords(held, values.keywords)),
            }
          : raised;
      setRefusal(next);
      if (next.kind === "duplicate")
        document.getElementById(next.field === "DOI" ? "ed-doi-in" : "ed-isbn-in")?.focus();
      else if (next.kind === "keyword") document.getElementById("ed-keywords-in")?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <EditorFrame
      layout={layout}
      accepted
      busy={busy}
      note={note}
      onCancel={onCancel}
      onSubmit={(event) => void save(event)}
      {...(Object.keys(pending).length > 0
        ? { saveOff: t`Accept or keep the previous value of each updated field first` }
        : {})}
    >
      <>
        {refusal !== undefined && <RefusalNotice refusal={refusal} />}
        <div className="ed-grid">
          {rows.map((field) => {
            const name = field.name;
            const isCleared = cleared.has(name);
            const mark =
              !isCleared && filled[name] !== undefined && values[name] === filled[name]
                ? { state: "read" as const, label: t`From the record found` }
                : markOf(name, loaded[name], values[name], isCleared, typed.has(name));
            const clearable = CLEARABLE.includes(name) && (loaded[name] !== "" || isCleared);
            const change = (value: string) => {
              if (name === "doi") doiFill.reset();
              setValues((previous) => ({ ...previous, [name]: value }));
            };
            const control = (
              <FieldControl
                field={field}
                value={values[name]}
                onChange={change}
                keywords={{
                  ...choices,
                  held,
                  hint: t`Keywords can be added here, including ones other references already have; the ones the source declares stay. Separate new ones with commas or semicolons.`,
                }}
                disabled={isCleared}
                {...(name === "doi" ? { describedBy: "ed-fill-msg" } : {})}
                {...(name === "title" ? { autoFocus: true } : {})}
              />
            );
            return (
              <EditRow
                key={name}
                field={field}
                layout={layout}
                picked={picked}
                off={isCleared}
                onUse={(passage) => change(applySelection(name, values[name], passage))}
                control={
                  name === "doi" ? (
                    <div className="ed-doi-line">
                      {control}
                      {doiFill.button}
                    </div>
                  ) : (
                    control
                  )
                }
                tail={name === "doi" ? doiFill.message : undefined}
                mark={
                  <>
                    {pending[name] !== undefined ? (
                      <>
                        <span className="chip is-pending">
                          <Icon name="refresh" />
                          <Trans>Update proposed</Trans>
                        </span>
                        <span className="meta ed-was">
                          {pending[name] === "" ? t`Was empty` : t`Was: ${pending[name]}`}
                        </span>
                        <button
                          className="btn btn-sm"
                          type="button"
                          data-accept={name}
                          aria-label={t`Accept the new ${field.label}`}
                          onClick={() => decide([name], true)}
                        >
                          <Trans>Accept</Trans>
                        </button>
                        <button
                          className="btn btn-ghost btn-sm"
                          type="button"
                          data-reject={name}
                          aria-label={t`Keep the previous ${field.label}`}
                          onClick={() => decide([name], false)}
                        >
                          <Trans>Keep previous</Trans>
                        </button>
                      </>
                    ) : (
                      <Provenance state={mark.state} label={mark.label} />
                    )}
                    {clearable && pending[name] === undefined && (
                      <button
                        className="btn btn-ghost btn-sm ed-clear"
                        type="button"
                        data-clear={name}
                        aria-label={isCleared ? t`Keep ${field.label}` : t`Clear ${field.label}`}
                        onClick={() => toggleClear(name)}
                      >
                        {isCleared ? t`Keep` : t`Clear`}
                      </button>
                    )}
                  </>
                }
              />
            );
          })}
        </div>
      </>
    </EditorFrame>
  );
}
