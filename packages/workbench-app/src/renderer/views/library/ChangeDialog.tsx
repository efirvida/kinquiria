import { Trans } from "@lingui/react/macro";
import { type FormEvent, type ReactNode, useState } from "react";
import { messageOf } from "../../bridge/bridge";
import { Failure } from "../../ui/Failure";
import type { IconName } from "../../ui/Icon";
import { LibraryDialog } from "./LibraryDialog";
import type { LibraryManagerState } from "./useLibraryManager";

/** A dialog that makes one change: it closes when the change is made, and says why when it is refused. */
export function ChangeDialog({
  manager,
  id,
  title,
  icon,
  note,
  confirm,
  doing,
  danger = false,
  ready = true,
  act,
  onStop,
  children,
}: {
  manager: LibraryManagerState;
  id: string;
  title: string;
  icon: IconName;
  note?: string;
  confirm: string;
  /** What the button says while a change that takes long is made. */
  doing?: string;
  danger?: boolean;
  ready?: boolean;
  act(): Promise<void> | void;
  /** Closing the dialog while the change is made stops it. */
  onStop?(): void;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const close = () => {
    if (busy) onStop?.();
    manager.open(undefined);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await act();
      manager.open(undefined);
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };
  return (
    <LibraryDialog
      id={id}
      title={title}
      icon={icon}
      note={note}
      onClose={close}
      actions={
        <>
          <button className="btn" type="button" onClick={close}>
            <Trans>Cancel</Trans>
          </button>
          <button
            className={`btn ${danger ? "btn-danger" : "btn-primary"}`}
            type="submit"
            form={`${id}-form`}
            disabled={!ready || busy}
          >
            {busy ? (doing ?? confirm) : confirm}
          </button>
        </>
      }
    >
      <form id={`${id}-form`} className="lb-form" onSubmit={(event) => void submit(event)}>
        {children}
      </form>
      {error !== undefined && <Failure>{error}</Failure>}
    </LibraryDialog>
  );
}
