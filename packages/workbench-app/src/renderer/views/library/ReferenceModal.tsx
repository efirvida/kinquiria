import { Modal } from "../../ui/Modal";
import { ReferenceBody, useEditMetadata, useRemoveReferenceOf } from "./ReferenceDock";

/**
 * keywords.html: a document title in the Keywords dock opens the reference in a modal, so the metadata
 * can be read without leaving the keywords. The body is the Library dock's own reference (ReferenceBody).
 */
export function ReferenceModal({
  qualifiedRef,
  onClose,
}: {
  qualifiedRef: string;
  onClose(): void;
}) {
  const edit = useEditMetadata(qualifiedRef);
  const remove = useRemoveReferenceOf(
    qualifiedRef,
    edit,
    "ref-modal-remove",
    "ref-modal-edit-note",
  );
  return (
    <>
      <Modal
        title="Reference"
        labelledBy="ref-title"
        className="ref-modal"
        closeId="ref-modal-close"
        onCancel={onClose}
      >
        <div className="ref-modal-head">
          <span className="meta">Reference</span>
        </div>
        <div className="ref-scroll ref-modal-body" id="ref-modal-body">
          <ReferenceBody qualifiedRef={qualifiedRef} />
        </div>
        <div className="dock-foot ref-modal-foot">
          {remove.notice}
          {edit.button("ref-modal-edit", "ref-modal-edit-note")}
          {remove.menu}
          {edit.note("ref-modal-edit-note")}
        </div>
      </Modal>
      {edit.editor}
      {remove.dialog}
    </>
  );
}
