// Renders one DSP path's sequence of blocks in the alternate Workbench chain view.

import type { Block } from "../../../../shared/types/preset";
import BlockTile from "./BlockTile";
import SplitJoinNode from "./SplitJoinNode";

interface DspPathProps {
  dsp: number;
  blocks?: Block[];
  selected?: string;
  onSelect?: (block: Block) => void;
  nameOf?: (block: Block) => string;
  tintOf?: (block: Block) => number[];
}

/** Returns the DSP path. */
export default function DspPath({ dsp, blocks = [], selected, onSelect, nameOf, tintOf }: DspPathProps) {
  return (
    <section className="dsp-path" data-dsp={dsp}>
      {blocks.map((block) =>
        block.id === "split" || block.id === "join" ? (
          <SplitJoinNode
            key={block.id}
            block={block}
            selected={selected === block.id}
            label={block.id === "split" ? "Split" : "Mixer"}
          />
        ) : (
          <BlockTile
            key={block.id}
            block={block}
            name={nameOf ? nameOf(block) : block.model}
            tint={tintOf ? tintOf(block) : []}
            selected={selected === block.id}
            onClick={() => onSelect?.(block)}
          />
        ),
      )}
    </section>
  );
}
