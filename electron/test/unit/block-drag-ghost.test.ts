import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BlockDragGhost } from "../../src/renderer/workbench/components/chain/WorkbenchBoardGhosts";
import type { ChainDragState } from "../../src/renderer/workbench/hooks/useChainDrag";

vi.mock("react-dom", () => ({
  createPortal: (children: unknown) => children,
}));

type BlockDrag = Extract<ChainDragState, { kind: "block" }>;

function drag(overrides: Partial<BlockDrag> = {}): BlockDrag {
  return {
    kind: "block",
    block: { dsp: 0, id: "block1" },
    pictures: ["/assets/amp.png"],
    tint: [12, 34, 56],
    x: 100,
    y: 120,
    grabX: 10,
    grabY: 20,
    target: null,
    ...overrides,
  };
}

describe("block drag ghost", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows the dragged tile's picture and tint", () => {
    vi.stubGlobal("document", { body: {} });
    const markup = renderToStaticMarkup(createElement(BlockDragGhost, { drag: drag() }));
    expect(markup).toContain('src="/assets/amp.png"');
    expect(markup).toContain("--c:12 34 56");
  });
});
