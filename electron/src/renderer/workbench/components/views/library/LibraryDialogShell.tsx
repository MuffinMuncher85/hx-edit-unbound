// The library view's modal shell: portal, backdrop click and Escape to close.

import { useEffect } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/** Implements the `LibraryDialog` helper in the library dialog shell module. */
export default function LibraryDialog({
  children,
  onClose,
  className = "",
}: {
  children?: ReactNode;
  onClose: () => void;
  className?: string;
}) {
  useEffect(() => {
    /** Implements the `key` helper in the library dialog shell module. */
    const key = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, [onClose]);
  return createPortal(
    <div
      className="modal"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={className}>{children}</div>
    </div>,
    document.body,
  );
}
