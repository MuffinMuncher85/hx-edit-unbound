// The library view's modal shell: portal, backdrop click and Escape to close.

import { useEffect } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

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
