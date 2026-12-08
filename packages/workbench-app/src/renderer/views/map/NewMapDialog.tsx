import { type FormEvent, useState } from "react";
import { Modal } from "../../ui/Modal";

/** `<name>.canvas` from what the person typed, or the reason it cannot be. The server puts it where new maps go. */
export function fileNameFor(typed: string): { file: string } | { problem: string } {
  const name = typed.trim().replace(/\.canvas$/i, "");
  if (name === "") return { problem: "Give the map a name." };
  if (/[\\/]/.test(name)) return { problem: "A name cannot contain a slash." };
  if (name.startsWith(".")) return { problem: "A name cannot start with a dot." };
  return { file: `${name}.canvas` };
}

export function NewMapDialog({
  error,
  busy,
  onCreate,
  onCancel,
}: {
  error: string | undefined;
  busy: boolean;
  onCreate(file: string): void;
  onCancel(): void;
}) {
  const [name, setName] = useState("");
  const target = fileNameFor(name);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if ("file" in target) onCreate(target.file);
  };
  return (
    <Modal title="New map" onCancel={onCancel}>
      <form onSubmit={submit}>
        <div className="dialog-field">
          <label className="field-label" htmlFor="new-map-name">
            Map name
          </label>
          <input
            className="input"
            id="new-map-name"
            data-autofocus
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <p className="dialog-note">
            {"file" in target ? (
              <>
                Saved as <code>{target.file}</code>, a JSON Canvas file other tools can open.
              </>
            ) : (
              name !== "" && target.problem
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
          <button className="btn btn-primary" type="submit" disabled={!("file" in target) || busy}>
            Create map
          </button>
        </div>
      </form>
    </Modal>
  );
}
