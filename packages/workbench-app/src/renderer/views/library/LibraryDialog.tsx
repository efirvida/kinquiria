import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";

/** The dialog of the Library pages (library-ui.js `dialog`): a title with its icon, a body that scrolls, the actions. */
export function LibraryDialog({
  id,
  title,
  note,
  icon,
  wide = false,
  className = "",
  actions,
  onClose,
  children,
}: {
  id: string;
  title: string;
  note?: ReactNode;
  icon: IconName;
  wide?: boolean;
  className?: string;
  /** The buttons at the bottom; without them the corner Close is the way out. */
  actions?: ReactNode;
  onClose(): void;
  children: ReactNode;
}) {
  return createPortal(
    <Modal
      title={title}
      id={id}
      className={`lb-dialog${wide ? " is-wide" : ""}${className === "" ? "" : ` ${className}`}`}
      header={{ icon: <Icon name={icon} size="lg" />, note }}
      onCancel={onClose}
    >
      <div className="lb-dialog-body">{children}</div>
      {actions !== undefined && <div className="dialog-actions">{actions}</div>}
    </Modal>,
    document.body,
  );
}
