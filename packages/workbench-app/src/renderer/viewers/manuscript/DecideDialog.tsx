import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import type { Decision, Proposal } from "./types";

/** The person's confirmation, held here: the server decides only when `confirmed` is true. */
export function DecideDialog({
  proposal,
  decision,
  busy,
  onConfirm,
  onCancel,
}: {
  proposal: Proposal;
  decision: Decision;
  busy: boolean;
  onConfirm(): void;
  onCancel(): void;
}) {
  const accept = decision === "accept";
  return (
    <Modal
      title={accept ? "Accept this change?" : "Reject this proposal?"}
      alert
      onCancel={onCancel}
    >
      <p className="dialog-message">
        {accept
          ? `The agent's change is written to ${proposal.path}. This cannot be undone from here.`
          : `The agent's proposal for ${proposal.path} is discarded and the file is not changed.`}
      </p>
      <div className="dialog-actions">
        <button className="btn" type="button" data-autofocus disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button
          className={accept ? "btn btn-primary" : "btn"}
          type="button"
          disabled={busy}
          onClick={onConfirm}
        >
          {accept && <Icon name="check" />}
          {accept ? "Accept change" : "Reject proposal"}
        </button>
      </div>
    </Modal>
  );
}
