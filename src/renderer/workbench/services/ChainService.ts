// The Workbench chain: its pending optimistic changes, layout sizes, drag-fit checks and the board view model.

import { workbenchAddFollow, workbenchPaths, workbenchPending } from "../../../domain/workbench";
import type { AddFollow, AddRequest } from "../../../domain/workbench/chain/selection";
import type { ChainBlock, ChainPath } from "../../../domain/workbench/chain/chain";
import type { PendingChange } from "../../../domain/workbench/history/pending";
import type { Block } from "../../../shared/types/preset";
import type { BlockFactsService } from "./BlockFactsService";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { Tone3000Service } from "./Tone3000Service";
import { buildChainModel, chainSplitFormat } from "./ChainViewModel";
import type { InspectorBlockView } from "../models";
import type { BoardModel } from "../board-models";

export interface ChainSizes {
  YA: number;
  YB: number;
  TILE_H: number;
  TILE_TOP: number;
  TILE_W: number;
  TAG: number;
}

export interface ChainPicking {
  empty?: boolean;
  adding?: boolean;
  dsp?: number;
  lane?: number;
  place?: number;
}

export interface ChainAskValue {
  id?: string;
  dsp: number;
  [key: string]: unknown;
}

export interface ChainStage {
  sizes(paths: ChainPath[]): ChainSizes;
  pictures(block: Block): string[];
  gearClass(block: Block): string[];
  sceneName(): string;
  pinned(): boolean;
  key(): unknown;
}

export interface ChainServiceDeps {
  server: ServerSnapshot;
  setBoard: (board: BoardModel | null) => void;
  ask: (name: string, value?: unknown) => void;
  blockFacts: BlockFactsService;
  tone3000: Tone3000Service;
  getLayout: () => string;
  getPicking: () => ChainPicking | null | undefined;
  getBlockView: (block: Block) => InspectorBlockView | null;
  getShown: (param: unknown, value: unknown) => string;
  measureBoard: (sizes: ChainSizes) => number | null;
  stage: ChainStage;
}

const PENDING_MS = 3000;
const CHAIN_SIZES: Record<string, ChainSizes> = {
  workbench: { YA: 52, YB: 166, TILE_H: 104, TILE_TOP: 52, TILE_W: 105, TAG: 88 },
  classicplus: { YA: 36, YB: 136, TILE_H: 84, TILE_TOP: 34, TILE_W: 105, TAG: 0 },
};

interface PendingRecord extends PendingChange {
  until?: number;
  [key: string]: unknown;
}

export class ChainService {
  addFollow: AddFollow | null = null;
  private sizes: ChainSizes = { ...(CHAIN_SIZES["workbench"] as ChainSizes) };
  private shownChain = "";
  private pending: PendingRecord | null = null;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly deps: ChainServiceDeps;

  /** Initializes the ChainService instance and its dependencies. */
  constructor(deps: ChainServiceDeps) {
    this.deps = deps;
  }

  /** Implements the `invalidate` helper in the chain service module. */
  invalidate(): void {
    this.shownChain = "";
  }

  /** Returns the tile top value. */
  get tileTop(): number {
    return this.sizes.TILE_TOP;
  }

  /** Implements the `ask` helper in the chain service module. */
  ask(action: string, value: ChainAskValue): void {
    const state = this.deps.server.state;
    const block =
      state && value.id ? state.blocks.find((entry) => entry.dsp === value.dsp && entry.id === value.id) : null;
    this.addFollow = action === "add" ? workbenchAddFollow(value as unknown as AddRequest, state, Date.now()) : null;
    const wait = action === "move" && value.to !== undefined && value.lane === 1 ? 6000 : PENDING_MS;
    this.pending = { action, ...value, block: block ? { ...block } : null, until: Date.now() + wait } as PendingRecord;
    this.deps.ask(action, value);
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = setTimeout(() => {
      this.pending = null;
      if (this.deps.server.catalog && this.deps.server.state) this.publish(true);
    }, wait + 50);
    if (this.deps.server.catalog && this.deps.server.state) this.publish(true);
  }

  /** Implements the `shownBlocks` helper in the chain service module. */
  shownBlocks(): ChainBlock[] {
    const state = this.deps.server.state;
    if (!state) return [];
    if (this.pending && typeof this.pending.until === "number" && Date.now() > this.pending.until) this.pending = null;
    const view = workbenchPending(state.blocks, this.pending, this.deps.server.catalog?.nam?.[0] ?? "");
    if (view.settled) this.pending = null;
    return view.blocks as unknown as ChainBlock[];
  }

  /** Implements the `publish` operation. */
  publish(force?: boolean): void {
    const server = this.deps.server;
    if (!server.catalog || !server.state) return;
    const state = server.state;
    const paths = workbenchPaths(this.shownBlocks(), server.catalog, state.topology as unknown[]);
    const sizes = this.chainSizes(paths);
    const width = this.deps.measureBoard(sizes);
    if (width == null) return;
    const picking = this.deps.getPicking();
    const now =
      picking && picking.adding
        ? state.blocks.find(
            (block) =>
              block.dsp === picking.dsp &&
              /^block/.test(block.id) &&
              block.position === picking.place &&
              block.path === picking.lane,
          ) || { dsp: picking.dsp ?? 0, id: "pending" }
        : this.deps.blockFacts.current();
    const captures = (Array.isArray(state.captures) ? state.captures : []) as Array<{
      slot?: number;
      name?: string;
      icon?: string;
    }>;
    const irs = (Array.isArray(state.irs) ? state.irs : []) as Array<{ slot?: number; name?: string }>;
    const key = JSON.stringify([
      width,
      this.deps.getLayout(),
      sizes,
      paths.map((path) =>
        [
          path.a,
          path.b,
          path.from,
          path.to,
          path.split,
          path.join,
          path.inputB,
          path.outputB,
          path.input,
          path.output,
        ].map((value) => JSON.stringify(value)),
      ),
      now && [now.dsp, now.id],
      captures.map((capture) => [capture.slot, capture.name, capture.icon]),
      irs.map((ir) => [ir.slot, ir.name]),
      server.dsp,
      this.deps.getLayout() === "stage" ? this.deps.stage.key() : null,
      this.deps.tone3000.previewKey(),
    ]);
    if (!force && key === this.shownChain) return;
    this.shownChain = key;
    this.deps.setBoard(buildChainModel({ deps: this.deps, sizes, paths, width, now }));
  }

  /** Checks the `fitsOn` condition. */
  fitsOn(block: Block, path: number): boolean {
    if (path === block.dsp) return true;
    const view = (this.deps.server.dsp && this.deps.server.dsp[path]) as { used?: number; budget?: number } | undefined;
    const cost = this.deps.blockFacts.costOf(
      this.deps.blockFacts.costKey(block),
      this.deps.blockFacts.stereoBlock(block),
    );
    return !view || typeof view.used !== "number" || !Number.isFinite(cost) || view.used + cost <= (view.budget ?? 0);
  }

  /** Splits the format. */
  splitFormat(split: Block): (key: string, value: unknown) => string {
    return chainSplitFormat(this.deps, split);
  }

  /** Implements the `chainSizes` helper in the chain service module. */
  private chainSizes(paths: ChainPath[]): ChainSizes {
    const s =
      this.deps.getLayout() === "stage"
        ? this.deps.stage.sizes(paths)
        : ((CHAIN_SIZES[this.deps.getLayout()] || CHAIN_SIZES["workbench"]) as ChainSizes);
    this.sizes = { ...s, TAG: s.TAG || 0 };
    return this.sizes;
  }
}
