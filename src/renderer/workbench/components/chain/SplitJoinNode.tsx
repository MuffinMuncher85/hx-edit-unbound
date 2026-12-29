import type { Block } from "../../../../shared/types/preset";

interface SplitJoinNodeProps {
  block?: Block;
  label: string;
  selected?: boolean;
}

export default function SplitJoinNode({ label, selected }: SplitJoinNodeProps) {
  return (
    <div className={"blk" + (selected ? " sel" : "")} title={label}>
      <span className="nm">{label}</span>
    </div>
  );
}
