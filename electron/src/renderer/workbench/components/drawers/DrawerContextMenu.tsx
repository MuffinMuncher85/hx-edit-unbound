// Renders the contextual action menu for capture and IR rows.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { DrawerMenuItem } from "../../models";

const TRASH =
  '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h12M8 6V4h4v2M6 6l.7 10h6.6L14 6M9 9v4M11 9v4"/></svg>';

/** Implements the `clampedPosition` helper in the drawer context menu module. */
function clampedPosition(x: number, y: number, rect: DOMRect): { left: number; top: number } {
  return {
    left: Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)),
    top: Math.max(8, Math.min(y, window.innerHeight - rect.height - 8)),
  };
}

/** Implements the `DrawerContextMenu` helper in the drawer context menu module. */
export default function DrawerContextMenu({
  menu,
  onClose,
  onDelete,
}: {
  menu: DrawerMenuItem;
  onClose: () => void;
  onDelete: (menu: DrawerMenuItem) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [at, setAt] = useState<CSSProperties>({ left: menu.x, top: menu.y });
  useLayoutEffect(() => {
    if (ref.current) setAt(clampedPosition(menu.x, menu.y, ref.current.getBoundingClientRect()));
  }, [menu]);
  useEffect(() => {
    /** Implements the `inside` helper in the drawer context menu module. */
    const inside = (event: Event): boolean =>
      !!ref.current && event.target instanceof Node && ref.current.contains(event.target);
    /** Implements the `outside` helper in the drawer context menu module. */
    const outside = (event: Event): void => {
      if (!inside(event)) onClose();
    };
    /** Implements the `escape` helper in the drawer context menu module. */
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    addEventListener("pointerdown", outside, true);
    addEventListener("contextmenu", outside, true);
    addEventListener("keydown", escape, true);
    addEventListener("scroll", onClose, true);
    addEventListener("resize", onClose);
    addEventListener("blur", onClose);
    return () => {
      removeEventListener("pointerdown", outside, true);
      removeEventListener("contextmenu", outside, true);
      removeEventListener("keydown", escape, true);
      removeEventListener("scroll", onClose, true);
      removeEventListener("resize", onClose);
      removeEventListener("blur", onClose);
    };
  }, [onClose]);
  const note =
    menu.which === "captures"
      ? "Removes it from the Floor. The capture stays in the NAM library."
      : "Removes this IR from the Floor.";
  return createPortal(
    <div className="ctxmenu" ref={ref} role="menu" style={at} onContextMenu={(event) => event.preventDefault()}>
      <div className="cmhead">
        <b>{menu.name}</b>
        <small>
          {menu.item.storage === "store" ? "Store number" : "User IR slot"} {menu.item.slot}
        </small>
      </div>
      <button className="cmdelete" role="menuitem" title={note} onClick={() => onDelete(menu)}>
        <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: TRASH }} />
        Delete
      </button>
      <div className="cmnote">{note}</div>
    </div>,
    document.body,
  );
}
