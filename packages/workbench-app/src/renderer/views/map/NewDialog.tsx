import { type FormEvent, useState } from "react";
import { Modal } from "../../ui/Modal";
import { type Making, nameFor } from "./note-text";

/** The one dialog of the "+" button: a new map or a new note (docs/design/mockups/map-notes.html, #new). */
export function NewDialog({
  error,
  busy,
  onCreate,
  onCancel,
}: {
  error: string | undefined;
  busy: boolean;
  onCreate(kind: Making, name: string): void;
  onCancel(): void;
}) {
  const [kind, setKind] = useState<Making>("note");
  const [typed, setTyped] = useState("");
  const target = nameFor(kind, typed);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if ("name" in target) onCreate(kind, target.name);
  };
  return (
    <Modal title="New map or note" onCancel={onCancel}>
      <form onSubmit={submit}>
        <div className="dialog-field">
          <fieldset className="seg" aria-label="What to make">
            <button type="button" aria-pressed={kind === "map"} onClick={() => setKind("map")}>
              Map
            </button>
            <button type="button" aria-pressed={kind === "note"} onClick={() => setKind("note")}>
              Note
            </button>
          </fieldset>
        </div>
        <div className="dialog-field">
          <label className="field-label" htmlFor="new-name">
            {kind === "map" ? "Map name" : "Note title"}
          </label>
          <input
            className="input"
            id="new-name"
            data-autofocus
            spellCheck={false}
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          <p className="dialog-note">
            {"name" in target ? (
              target.file !== undefined ? (
                <>
                  Saved as <code>{target.file}</code>, a JSON Canvas file other tools can open.
                </>
              ) : (
                "Saved in the project’s notes as a Markdown file, with its title as the first line."
              )
            ) : (
              typed !== "" && target.problem
            )}
          </p>
        </div>
        {error !== undefined && (
          <p className="notice is-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn btn-primary" type="submit" disabled={!("name" in target) || busy}>
            {kind === "map" ? "Create map" : "Create note"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
