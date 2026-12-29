// Renders a single signal-chain block tile with its LED, picture, label, and selection state.

import type { CSSProperties, ReactNode } from "react";
import type { Block } from "../../../../shared/types/preset";

interface BlockTileProps {
  block: Block;
  name?: string;
  tint?: number[];
  selected?: boolean;
  onClick?: () => void;
  children?: ReactNode;
}

/** Implements the `BlockTile` helper in the block tile module. */
export default function BlockTile({ block, name, tint, selected, onClick, children }: BlockTileProps) {
  const className =
    "blk" +
    (selected ? " sel" : "") +
    (block.enabled ? "" : " off") +
    (block.path === 1 && /^block/.test(block.id) ? " low" : "");
  return (
    <button
      className={className}
      style={{ "--c": (tint || []).join(" ") } as CSSProperties}
      onClick={onClick}
      title={(name || "") + (block.enabled ? "" : " (bypassed)")}
    >
      {children || <span className="nm">{name}</span>}
    </button>
  );
}
