import { type FormEvent, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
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
  onAdd,
  onCancel,
}: {
  onAdd(root: string): Promise<void>;
  onCancel(): void;
}) {
  const bridge = useBridge();
  const [root, setRoot] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const choose = async () => {
    setBusy(true);
    try {
      // Native dialogs live in main, not in the server's method catalogue. The HTTP tests
      // answer this same request through their dialog stand-in.
      const chosen = await (
        bridge as unknown as {
          request(method: "dialog.chooseFolder", params: object): Promise<string | null>;
        }
      ).request("dialog.chooseFolder", {});
      if (chosen !== null) {
        setRoot(chosen);
        setError(undefined);
      }
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };
  const add = async () => {
    setBusy(true);
    try {
      // There is no read-only inspectFolder method. Do not register while choosing,
      // or claim a library/source count before the server has validated the folder.
      await onAdd(root);
    } catch (failure) {
      const reason = messageOf(failure);
      setError(
        reason === "an existing named library is required"
          ? "This folder is not a library: an existing named library is required."
          : reason,
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Add an existing library"
      header={{
        icon: <Icon name="folder-open" size="lg" />,
        note: "Choose the folder of a library you already have. It can be anywhere on this computer, and any project can read it.",
      }}
      onCancel={onCancel}
    >
      <div className="af-pick">
        <button className="btn" type="button" data-autofocus disabled={busy} onClick={choose}>
          <Icon name="folder-open" />
          Choose folder…
        </button>
        <div className="af-chosen" role="status">
          {root === "" ? (
            <span className="meta">No folder chosen.</span>
          ) : (
            <>
              <b className="mono">
                {root
                  .replace(/[\\/]+$/, "")
                  .split(/[\\/]/)
                  .at(-1) || root}
              </b>
              <span className="meta mono">{root}</span>
            </>
          )}
          {error !== undefined && (
            <span className="st st-sm is-error">
              <Icon name="alert" />
              {error}
            </span>
          )}
        </div>
      </div>
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={root === "" || busy || error !== undefined}
          onClick={add}
        >
          Add library
        </button>
      </div>
    </Modal>
  );
}
