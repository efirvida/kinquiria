import { Modal } from "../../ui/Modal";

/** "Leave without saving?": asked before a tab of the view is left with unsaved edits (a map or a note). */
export function LeaveDialog({
  what,
  consequence,
  onKeep,
  onDiscard,
}: {
  /** What has unsaved changes: `bonded.canvas`. */
  what: string;
  /** What leaving does to them: "Leaving this map discards them." */
  consequence: string;
  onKeep(): void;
  onDiscard(): void;
}) {
  return (
    <Modal title="Leave without saving?" alert onCancel={onKeep}>
      <p className="dialog-message">
        {what} has changes that are not saved. {consequence}
      </p>
      <div className="dialog-actions">
        <button className="btn" type="button" data-autofocus onClick={onKeep}>
          Keep editing
        </button>
        <button className="btn btn-primary" type="button" onClick={onDiscard}>
          Discard changes
        </button>
      </div>
    </Modal>
  );
}
