import { type FormEvent, useState } from "react";
import { Modal } from "../../ui/Modal";

/** `maps/<name>.canvas` from what the person typed, or the reason it cannot be. */
export function pathFor(typed: string): { path: string } | { problem: string } {
  const name = typed.trim().replace(/\.canvas$/i, "");
  if (name === "") return { problem: "Give the map a name." };
  if (/[\\/]/.test(name)) return { problem: "A name cannot contain a slash." };
  if (name.startsWith(".")) return { problem: "A name cannot start with a dot." };
  return { path: `maps/${name}.canvas` };
}

export function NewMapDialog({
  error,
  busy,
  onCreate,
  onCancel,
}: {
  error: string | undefined;
  busy: boolean;
  onCreate(path: string): void;
  onCancel(): void;
}) {
  const [name, setName] = useState("");
  const target = pathFor(name);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if ("path" in target) onCreate(target.path);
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
            {"path" in target ? (
              <>
                Saved as <code>{target.path}</code>, a JSON Canvas file other tools can open.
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
          <button className="btn btn-primary" type="submit" disabled={!("path" in target) || busy}>
            Create map
          </button>
        </div>
      </form>
    </Modal>
  );
}
