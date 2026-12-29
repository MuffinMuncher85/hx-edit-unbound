// Renders the split or mixer node marker between chain lanes.

import type { Block } from "../../../../shared/types/preset";

interface SplitJoinNodeProps {
  block?: Block;
  label: string;
  selected?: boolean;
}

/** Implements the `SplitJoinNode` helper in the split join node module. */
export default function SplitJoinNode({ label, selected }: SplitJoinNodeProps) {
  return (
    <div className={"blk" + (selected ? " sel" : "")} title={label}>
      <span className="nm">{label}</span>
    </div>
  );
}
