import { type FormEvent, useState } from "react";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { type Location, nameOf } from "./types";

function Failure({ error }: { error: string | undefined }) {
  return error === undefined ? null : (
    <p className="notice is-error" role="alert">
      <Icon name="alert" />
      {error}
    </p>
  );
}

/** Renaming changes existing metadata, so it needs a person's confirmation (`confirmed: true`). */
export function RenameDialog({
  location,
  error,
  onConfirm,
  onCancel,
}: {
  location: Location;
  error: string | undefined;
  onConfirm(name: string): void;
  onCancel(): void;
}) {
  const [name, setName] = useState(nameOf(location));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() !== "") onConfirm(name.trim());
  };
  return (
    <Modal title={`Rename ${nameOf(location)}?`} alert onCancel={onCancel}>
      <form onSubmit={submit}>
        <p className="dialog-note">
          This changes the library’s name in its own metadata. Its id, <code>{location.id}</code>,
          and every reference to it stay as they are.
        </p>
        <div className="dialog-field">
          <label className="field-label" htmlFor="rename-name">
            New name
          </label>
          <input
            className="input"
            id="rename-name"
            data-autofocus
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <Failure error={error} />
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn btn-primary" type="submit" disabled={name.trim() === ""}>
            Rename
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function NewLibraryDialog({
  error,
  onCreate,
  onCancel,
}: {
  error: string | undefined;
  onCreate(values: { name: string; read: boolean }): void;
  onCancel(): void;
}) {
  const [name, setName] = useState("");
  // A library made here is usually made to be read here, so it joins this project's path unless unticked.
  const [read, setRead] = useState(true);
  const ready = name.trim() !== "";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready) onCreate({ name: name.trim(), read });
  };
  return (
    <Modal title="New library" onCancel={onCancel}>
      <form onSubmit={submit}>
        <div className="dialog-field">
          <label className="field-label" htmlFor="new-name">
            Name
          </label>
          <input
            className="input"
            id="new-name"
            data-autofocus
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <p className="meta">
            It is kept in the shared libraries folder, so any project can read it.
          </p>
        </div>
        <div className="dialog-field">
          <label>
            <input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />
            Read it in this project
          </label>
        </div>
        <Failure error={error} />
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn btn-primary" type="submit" disabled={!ready}>
            Create library
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function AddFolderDialog({
  error,
  onAdd,
  onCancel,
}: {
  error: string | undefined;
  onAdd(root: string): void;
  onCancel(): void;
}) {
  const [root, setRoot] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (root.trim() !== "") onAdd(root.trim());
  };
  return (
    <Modal title="Add an existing folder" onCancel={onCancel}>
      <form onSubmit={submit}>
        <p className="dialog-note">
          The folder must already hold a library. Nothing in it is changed.
        </p>
        <div className="dialog-field">
          <label className="field-label" htmlFor="add-root">
            Folder, inside the project
          </label>
          <input
            className="input"
            id="add-root"
            data-autofocus
            value={root}
            onChange={(e) => setRoot(e.target.value)}
          />
        </div>
        <Failure error={error} />
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn btn-primary" type="submit" disabled={root.trim() === ""}>
            Add folder
          </button>
        </div>
      </form>
    </Modal>
  );
}
