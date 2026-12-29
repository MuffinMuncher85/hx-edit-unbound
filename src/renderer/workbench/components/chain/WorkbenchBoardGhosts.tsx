// The floating picture that follows the pointer while a block or a library entry is dragged onto the chain.

import { createPortal } from "react-dom";
import type { CSSProperties } from "react";
import FallbackImage from "../../../shared/components/FallbackImage";
import type { ChainDragState } from "../../hooks/useChainDrag";
import type { LibraryDragModel } from "../../models";
import type { BoardTile } from "../../board-models";

export function BlockDragGhost({ drag }: { drag: Extract<ChainDragState, { kind: "block" }> }) {
  const dragTile = drag.block as unknown as BoardTile;
  return createPortal(
    <div
      className={"ghost" + (drag.target ? " aimed" : "")}
      style={
        {
          "--c": (dragTile.tint || []).join(" "),
          left: drag.x - drag.grabX + "px",
          top: drag.y - drag.grabY + "px",
        } as CSSProperties
      }
    >
      <FallbackImage urls={dragTile.pictures} alt="" />
    </div>,
    document.body,
  );
}

export function LibraryDragGhost({ drag }: { drag: LibraryDragModel }) {
  return createPortal(
    <div
      className={"ghost" + (drag.target ? " aimed" : "")}
      style={
        {
          "--c": (drag.tint || []).join(" "),
          left: (drag.x ?? 0) - 46 + "px",
          top: (drag.y ?? 0) - 46 + "px",
        } as CSSProperties
      }
    >
      {drag.which === "captures" ? (
        <FallbackImage urls={drag.pictureUrls} alt="" />
      ) : (
        <span className="irwave" dangerouslySetInnerHTML={{ __html: drag.irIcon || "" }} />
      )}
    </div>,
    document.body,
  );
}
