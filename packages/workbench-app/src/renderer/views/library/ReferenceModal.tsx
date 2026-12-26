import { useLingui } from "@lingui/react/macro";
import { createPortal } from "react-dom";
import { Modal } from "../../ui/Modal";
import { ReferenceBody } from "./ReferenceDock";
import { useReferenceActions } from "./useReferenceActions";

/**
 * keywords.html: a document title in the Keywords dock opens the reference in a window, so it can be read without leaving
 * the keywords. A reference without a PDF opens in it from the References table. The body is the Library dock's own.
 */
export function ReferenceModal({
  qualifiedRef,
  onClose,
}: {
  qualifiedRef: string;
  onClose(): void;
}) {
  const { t } = useLingui();
  const actions = useReferenceActions();
  return (
    <>
      {createPortal(
        <Modal
          title={t`Reference`}
          labelledBy="ref-title"
          className="ref-modal"
          closeId="ref-modal-close"
          onCancel={onClose}
        >
          <div className="ref-modal-head">
            <span className="meta">{t`Reference`}</span>
          </div>
          <div className="ref-scroll ref-modal-body lb-dock" id="ref-modal-body">
            <ReferenceBody qualifiedRef={qualifiedRef} actions={actions} roomy />
          </div>
        </Modal>,
        document.body,
      )}
      {actions.dialogs}
    </>
  );
}
