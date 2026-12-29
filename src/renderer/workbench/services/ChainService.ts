// The Workbench chain: its pending optimistic changes, layout sizes, drag-fit checks and the board view model.

import {
  workbenchAddFollow,
  workbenchMixNote,
  workbenchNodeGaps,
  workbenchPaths,
  workbenchPending,
  workbenchSplitNote,
} from "../../../domain/workbench";
import type { AddFollow, AddRequest } from "../../../domain/workbench/chain/selection";
import type { ChainBlock, ChainPath } from "../../../domain/workbench/chain/chain";
import type { PendingChange } from "../../../domain/workbench/history/pending";
import type { Block } from "../../../shared/types/preset";
import type { BlockFactsService } from "./BlockFactsService";
import type { ServerSnapshot } from "./ServerSnapshotStore";
import type { Tone3000Service } from "./Tone3000Service";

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
  dispatch: (action: unknown) => void;
  ask: (name: string, value?: unknown) => void;
  blockFacts: BlockFactsService;
  tone3000: Tone3000Service;
  getLayout: () => string;
  getPicking: () => ChainPicking | null | undefined;
  getBlockView: (block: Block) => Record<string, unknown> | null;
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

  constructor(deps: ChainServiceDeps) {
    this.deps = deps;
  }

  invalidate(): void {
    this.shownChain = "";
  }

  get tileTop(): number {
    return this.sizes.TILE_TOP;
  }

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

  shownBlocks(): ChainBlock[] {
    const state = this.deps.server.state;
    if (!state) return [];
    if (this.pending && typeof this.pending.until === "number" && Date.now() > this.pending.until) this.pending = null;
    const view = workbenchPending(state.blocks, this.pending, this.deps.server.catalog?.nam?.[0] ?? "");
    if (view.settled) this.pending = null;
    return view.blocks as unknown as ChainBlock[];
  }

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
    this.deps.dispatch({ type: "ui", patch: { board: this.buildChainModel(paths, width, now) } });
  }

  fitsOn(block: Block, path: number): boolean {
    if (path === block.dsp) return true;
    const view = (this.deps.server.dsp && this.deps.server.dsp[path]) as { used?: number; budget?: number } | undefined;
    const cost = this.deps.blockFacts.costOf(
      this.deps.blockFacts.costKey(block),
      this.deps.blockFacts.stereoBlock(block),
    );
    return !view || typeof view.used !== "number" || !Number.isFinite(cost) || view.used + cost <= (view.budget ?? 0);
  }

  splitFormat(split: Block): (key: string, value: unknown) => string {
    const model = this.deps.blockFacts.model(split);
    const params = (Array.isArray(model.params) ? model.params : []) as Array<{ id?: string }>;
    return (key, value) => {
      const param = params.find((item) => item.id === key);
      return param ? this.deps.getShown(param, value) : String(value);
    };
  }

  private chainSizes(paths: ChainPath[]): ChainSizes {
    const s =
      this.deps.getLayout() === "stage"
        ? this.deps.stage.sizes(paths)
        : ((CHAIN_SIZES[this.deps.getLayout()] || CHAIN_SIZES["workbench"]) as ChainSizes);
    this.sizes = { ...s, TAG: s.TAG || 0 };
    return this.sizes;
  }

  private chainTileView(block: Block): Record<string, unknown> {
    const view = this.deps.getBlockView(block) || {};
    const stage = this.deps.getLayout() === "stage";
    return {
      ...view,
      pictures: stage ? this.deps.stage.pictures(block) : this.deps.blockFacts.pictures(block),
      gear: stage ? this.deps.stage.gearClass(block) : null,
    };
  }

  private buildChainModel(
    paths: ChainPath[],
    width: number,
    now: Block | { dsp: number; id: string } | null,
  ): Record<string, unknown> {
    const layout = this.deps.getLayout();
    const nowKey = now ? now.dsp + "|" + now.id : null;
    const preview = this.deps.tone3000.previewNow();
    const previewKeyValue = preview && preview.block ? preview.block.dsp + "|" + preview.block.id : null;
    const tile = (block: Block | null): Record<string, unknown> | null => (block ? this.chainTileView(block) : null);
    const io = (end: { block: Block; name: string } | null): Record<string, unknown> | null =>
      end ? { name: end.name, view: this.chainTileView(end.block) } : null;
    const picking = this.deps.getPicking();
    return {
      layout,
      width,
      sizes: {
        YA: this.sizes.YA,
        YB: this.sizes.YB,
        TILE_H: this.sizes.TILE_H,
        TILE_TOP: this.sizes.TILE_TOP,
        TILE_W: this.sizes.TILE_W,
        TAG: this.sizes.TAG,
      },
      nowKey,
      preview: preview
        ? {
            tone: preview.tone,
            blockKey: previewKeyValue,
            kept: preview.kept,
            trial: preview.trial,
            free: preview.free,
            blockName: preview.block ? this.deps.blockFacts.title(preview.block) : "",
            blockDsp: preview.block ? preview.block.dsp : null,
          }
        : null,
      stage:
        layout === "stage"
          ? { name: this.deps.server.state ? this.deps.stage.sceneName() : "", pinned: this.deps.stage.pinned() }
          : null,
      dsp: [this.dspShare(0), this.dspShare(1)],
      pickingPlace: picking && picking.empty ? { dsp: picking.dsp, lane: picking.lane, place: picking.place } : null,
      paths: paths.map((path) => ({
        ...path,
        a: path.a.map(tile),
        b: path.b ? path.b.map(tile) : null,
        input: io(path.input),
        output: io(path.output),
        inputB: io(path.inputB),
        outputB: io(path.outputB),
        split: path.split
          ? {
              ...this.chainTileView(path.split),
              note: workbenchSplitNote(path.split, this.splitFormat(path.split)),
              gaps: workbenchNodeGaps(path, "split"),
            }
          : null,
        join: path.join
          ? {
              ...this.chainTileView(path.join),
              note: workbenchMixNote(path.join),
              gaps: workbenchNodeGaps(path, "join"),
            }
          : null,
      })),
    };
  }

  private dspShare(index: number): { share: number; level: string } | null {
    const view =
      this.deps.server.dsp &&
      (this.deps.server.dsp[index] as { used?: number; budget?: number; level?: string } | undefined);
    return view && typeof view.used === "number" && view.budget
      ? { share: Math.round((100 * view.used) / view.budget), level: view.level || "" }
      : null;
  }
}
