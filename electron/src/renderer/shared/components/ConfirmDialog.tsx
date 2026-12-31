// Shared modal confirmation dialog rendered through a React portal.

import { createPortal } from "react-dom";
import type { CSSProperties, ReactNode } from "react";

// The page's modal question. The parent owns the pending question and passes its labels and
// handlers here; it is portalled to the body so it sits above every layout (a docked HX Edit
// tool window steps aside for body-level `.modal` elements).
export interface ConfirmDialogProps {
  open?: boolean;
  title?: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void;
  onCancel?: () => void;
  children?: ReactNode;
  wide?: boolean;
}

/** Implements the `ConfirmDialog` helper in the confirm dialog module. */
export default function ConfirmDialog({
  open = true,
  title = "",
  message = "",
  confirmLabel = "OK",
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
  children,
  wide = false,
}: ConfirmDialogProps) {
  if (!open) return null;
  return createPortal(
    <div className="modal" role="dialog" aria-modal="true" aria-label={title || "Confirm"}>
      <div className={wide ? "wide" : ""}>
        {title ? <h3>{title}</h3> : null}
        {message ? <p>{message}</p> : null}
        {children}
        <div className="btnrow">
          {onCancel ? (
            <button className="btn" type="button" onClick={onCancel}>
              {cancelLabel}
            </button>
          ) : null}
          <button
            className="btn pri"
            type="button"
            style={{ "--c": "176 112 224" } as CSSProperties}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
