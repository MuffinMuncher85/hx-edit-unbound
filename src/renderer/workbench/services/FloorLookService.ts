// Floor look: the picked block on its scene, the preset's look, the defaults for each kind, and the Art packs tab.
// The page only projects the looks the session sends; every choice goes back as a "look" ask.

import type { Block } from "../../../shared/types/preset";
import type { WorkbenchViewState } from "../../../domain/workbench/chain/layout";
import type { BlockFactsService } from "./BlockFactsService";
import type { ServerSnapshot } from "./ServerSnapshotStore";

import type { LookState, PictureInfo, PresetLookState, SceneInfo } from "./FloorLookTypes";

export interface FloorLookDeps {
  server: ServerSnapshot;
  view: () => WorkbenchViewState;
  dispatch: (action: unknown) => void;
  dispatchTool: (half: string | null | undefined) => void;
  blockFacts: BlockFactsService;
  ask: (name: string, value?: unknown) => void;
  setlistOf: () => number | null;
  number3: (value: number) => string;
  modeWord: (floor: string, demo: string) => string;
  tabDot: (floor: unknown) => unknown;
}

export class FloorLookService {
  private lookScope = "block";
  private lookPart = "scene";
  private lookKind = "amp";
  private lookFind = "";
  private lookFollowed = "";
  private shownLook = "";
  private readonly deps: FloorLookDeps;

  constructor(deps: FloorLookDeps) {
    this.deps = deps;
  }

  setScope(scope: string): void {
    this.lookScope = scope;
    this.lookPart = "scene";
    this.shownLook = "";
    this.publish();
  }

  setPart(part: string): void {
    this.lookPart = part;
    this.shownLook = "";
    this.publish();
  }

  setKind(kind: string): void {
    this.lookKind = kind;
    this.shownLook = "";
    this.publish();
  }

  setFind(text: string): void {
    this.lookFind = String(text || "");
    this.shownLook = "";
    this.publish();
  }

  resetShown(): void {
    this.shownLook = "";
  }

  do(
    op:
      { kind: string; scope?: string; name?: string | null; category?: string; id?: string | null } | null | undefined,
  ): void {
    if (!op) return;
    if (op.kind === "scene") {
      if (op.scope === "block")
        this.deps.ask("look", {
          scope: "block",
          preset: this.presetRef(),
          key: this.lookBlockKey(this.lookBlock()),
          scene: op.name,
        });
      else if (op.scope === "preset")
        this.deps.ask("look", { scope: "preset", preset: this.presetRef(), scene: op.name });
      else if (op.scope === "default")
        this.deps.ask("look", {
          scope: "default",
          category: op.category === undefined ? this.lookKind : op.category,
          scene: op.name,
        });
    } else if (op.kind === "picture") {
      const block = this.lookBlock();
      if (!block) return;
      this.deps.ask("look", {
        scope: "block",
        preset: this.presetRef(),
        key: this.lookBlockKey(block),
        picture: op.id === null || op.id === undefined || op.id === this.ownPictureId(block) ? null : op.id,
      });
    } else if (op.kind === "adoptPreset")
      this.deps.ask("look", { scope: "preset", preset: this.presetRef(), adopt: true });
    else if (op.kind === "clearPreset")
      this.deps.ask("look", { scope: "preset", preset: this.presetRef(), clear: true });
    else if (op.kind === "resetDefaults") this.deps.ask("look", { scope: "default", reset: true });
    else if (op.kind === "saveLook") this.deps.ask("lookSave");
  }

  publish(): void {
    const view = this.deps.view();
    const full = view.full === "look";
    const half = !view.full && view.half === "look";
    if ((!full && !half) || !this.deps.server.catalog || !this.deps.server.state) return;
    if (!this.deps.server.look) {
      this.deps.dispatch({ type: "ui", patch: { lookView: null } });
      this.deps.dispatchTool(half ? "look" : "");
      return;
    }
    this.followBlock();
    const now = this.deps.blockFacts.current();
    const state = this.deps.server.state;
    if (!state) return;
    const captures = ((state.captures as unknown[] | undefined) || []) as Array<{ slot?: number; icon?: string }>;
    const key = JSON.stringify([
      full,
      half,
      this.lookScope,
      this.lookPart,
      this.lookKind,
      this.lookFind,
      this.deps.server.look,
      this.presetKey(),
      state.preset && state.preset.name,
      state.blocks.map((block) => [block.dsp, block.id, block.model, block.slot]),
      now && [now.dsp, now.id],
      captures.map((capture) => [capture.slot, capture.icon]),
    ]);
    if (key === this.shownLook) return;
    this.shownLook = key;
    this.deps.dispatch({ type: "ui", patch: { lookView: this.buildModel() } });
    if (half) this.deps.dispatchTool("look");
  }

  buildModel(): Record<string, unknown> {
    const block = this.lookBlock();
    const mine = this.presetLook();
    const whole = mine && this.usableScene(mine.scene);
    const scope = this.lookScope;
    const say: Record<string, unknown>[] = [];
    const topActions: Record<string, unknown>[] = [];
    const foot: { text: string; action?: unknown } = { text: "" };
    let what: Record<string, unknown> | null = null;
    let grid: Record<string, unknown> | null = null;
    let adoptName = "";
    let moved = 0;
    const presetWords = (): string =>
      this.deps.number3(this.presetNumber()) + " " + (this.deps.server.state?.preset?.name || "");
    if (scope === "defaults") {
      const result = this.defaultsModel(say, topActions);
      moved = result.moved;
      what = result.what;
      grid = result.grid;
      foot.text =
        "Save for the Floor writes these to a file. The Floor takes them when HX Edit closes; Art packs says what it has.";
      if (moved) foot.action = { label: "Put every default back", op: { kind: "resetDefaults" } };
    } else if (!this.presetKey()) {
      say.push({ t: "HX Edit has not said which preset this is yet." });
    } else if (scope === "preset") {
      const result = this.presetModel(say, topActions);
      what = result.what;
      grid = result.grid;
      adoptName = result.adoptName;
      foot.text = "Focus Mode shows this at once. The Floor takes this preset’s background when HX Edit closes.";
    } else if (!block) {
      say.push({ t: "Click a block in the chain to change its look." });
    } else {
      const result = this.blockModel(block, say, topActions, presetWords, whole);
      what = result.what;
      grid = result.grid;
      foot.text =
        "Focus Mode shows this at once. The Floor can’t show one block’s own look yet: it shows the preset’s or the default.";
    }
    const byKind = scope === "defaults";
    const fits = block && (!byKind || this.kindFor(block) === this.lookKind);
    const scene = byKind
      ? this.defaultSceneOf(this.lookKind)
      : block
        ? this.blockScene(block).name
        : (mine && this.usableScene(mine.scene)) || this.defaultSceneOf("default");
    const pic = fits
      ? { urls: this.lookPictures(block as Block), name: this.deps.blockFacts.title(block as Block) }
      : byKind
        ? this.kindPicture(this.lookKind)
        : { urls: [], name: "" };
    const sc = this.scenes()[scene || ""];
    const captures = (
      ((this.deps.server.state?.captures as unknown[] | undefined) || []) as Array<{
        icon?: string;
        slot?: number;
        name?: string;
      }>
    ).filter((capture) => capture.icon);
    return {
      scope,
      part: this.lookPart,
      say,
      what,
      grid,
      topActions,
      foot,
      adoptName,
      scopes: ["block", "preset", "defaults", "packs"],
      floor: this.deps.server.floor,
      packsDot: this.deps.tabDot(this.deps.server.floor),
      stage: {
        background: sc ? 'url("' + (sc.pictures || [])[(sc.pictures || []).length - 1] + '")' : "",
        pictureUrls: pic.urls,
        title: pic.name || "No block picked",
        sub: fits ? this.kindLabel(this.kindFor(block as Block)) : byKind ? this.sceneName(scene) : "",
      },
      capturePictures: {
        count: captures.length,
        items: captures.slice(0, 10).map((capture) => ({
          slot: capture.slot,
          name: capture.name,
          urls: this.deps.blockFacts.captureUrls(capture),
        })),
      },
    };
  }

  usableScene(name: string | null | undefined): string | null {
    return name && this.scenes()[name] ? name : null;
  }

  presetLook(): PresetLookState | null {
    const kept = this.keptLook();
    return kept && kept.name === (this.deps.server.state?.preset?.name || "") ? kept : null;
  }

  defaultSceneOf(key: string): string | null {
    const look = this.look() || {};
    return key === "default"
      ? this.usableScene(look.assign?.default)
      : this.usableScene(look.assign?.category?.[key]) || this.usableScene(look.assign?.default);
  }

  blockScene(block: Block): { name: string | null; from: string } {
    const mine = this.presetLook();
    const whole = mine && this.usableScene(mine.scene);
    const own = this.usableScene(mine && mine.blocks?.[this.lookBlockKey(block)]?.scene);
    const under = whole || this.defaultSceneOf(this.kindKeyOf(block));
    return own && own !== under ? { name: own, from: "own" } : { name: under, from: whole ? "preset" : "default" };
  }

  givenPicture(block: Block): string | null {
    const id = this.presetLook()?.blocks?.[this.lookBlockKey(block)]?.picture;
    const pictures = this.pictures();
    return id && pictures[id] ? id : null;
  }

  ownPictureId(block: Block): string | null {
    const taken = this.deps.blockFacts.capture(block);
    if (taken && taken.icon) return "capture:" + taken.icon;
    const picture = this.deps.blockFacts.model(block).picture;
    return typeof picture === "string" ? picture : null;
  }

  lookPictures(block: Block): string[] {
    const given = this.givenPicture(block);
    return given
      ? (this.pictures()[given]?.urls || []).concat(this.deps.blockFacts.pictures(block))
      : this.deps.blockFacts.pictures(block);
  }

  kindFor(block: Block): string {
    const key = this.kindKeyOf(block);
    const categories = this.look()?.categories || [];
    return categories.some(([k]) => k === key) ? key : "default";
  }

  lookBlock(): Block | null {
    const now = this.deps.blockFacts.current();
    return now && this.deps.blockFacts.isChain(now) ? now : null;
  }

  lookBlockKey(block: Block | null | undefined): string {
    return block && this.deps.blockFacts.isNam(block) && Number.isInteger(block.slot)
      ? "slot:" + String(block.slot)
      : String(block?.model || "");
  }

  lookKinds(): [string, string][] {
    const look = this.look();
    return [...(look?.categories || []), ["default", "Everything else"]];
  }

  private kindLabel(key: string): string {
    const found = this.lookKinds().find(([k]) => k === key) || [key, key];
    return String(found[1]);
  }

  private kindKeyOf(block: Block): string {
    return this.deps.blockFacts.isNam(block) ? "amp" : String(this.deps.blockFacts.model(block).key || "");
  }

  private defaultsModel(
    say: Record<string, unknown>[],
    topActions: Record<string, unknown>[],
  ): { moved: number; what: Record<string, unknown>; grid: Record<string, unknown> } {
    let moved = 0;
    const label = this.kindLabel(this.lookKind);
    const now = this.defaultSceneOf(this.lookKind);
    const starting = this.factoryOf(this.lookKind);
    say.push(
      { b: this.lookKind === "default" ? "Every other kind of block" : "Every " + label + " block" },
      { t: ", in every preset, unless a preset or a block has a look of its own. These are what the Floor shows." },
    );
    const types = this.lookKinds().map(([key, words]) => {
      const changed = !!this.usableScene(this.factoryOf(key)) && this.defaultSceneOf(key) !== this.factoryOf(key);
      if (changed) moved++;
      return {
        key,
        label: words,
        on: key === this.lookKind,
        changed,
        title: changed ? "Changed from " + this.sceneName(this.factoryOf(key)) : "",
      };
    });
    topActions.push({
      label: this.deps.modeWord("Save for the Floor", "Keep in demo session"),
      primary: true,
      op: { kind: "saveLook" },
      title: "Writes the file the Floor’s picture tool reads: the default backgrounds and the capture pictures",
    });
    const grid = this.sceneGridData(now, "default", { category: this.lookKind, marked: this.usableScene(starting) });
    return { moved, what: { type: "kinds", items: types }, grid };
  }

  private presetModel(
    say: Record<string, unknown>[],
    topActions: Record<string, unknown>[],
  ): { what: Record<string, unknown>; grid: Record<string, unknown>; adoptName: string } {
    const kept = this.keptLook();
    const cur = this.presetLook();
    const selected = cur && this.usableScene(cur.scene);
    say.push(
      { b: this.deps.number3(this.presetNumber()) + " " + (this.deps.server.state?.preset?.name || "") },
      { t: ". Every block in this preset that has no look of its own." },
    );
    const adoptName = kept && !cur ? kept.name || "" : "";
    const what = {
      type: "preset",
      whole: !!selected,
      background: selected ? this.sceneThumb(selected) : "",
      label: selected ? this.sceneName(selected) : "By kind of block",
    };
    const grid = this.sceneGridData(selected, "preset", { none: "By kind of block" });
    if (cur) topActions.push({ label: "Put this preset back on the defaults", op: { kind: "clearPreset" } });
    return { what, grid, adoptName };
  }

  private blockModel(
    block: Block,
    say: Record<string, unknown>[],
    topActions: Record<string, unknown>[],
    presetWords: () => string,
    whole: string | null | false,
  ): { what: Record<string, unknown>; grid: Record<string, unknown> } {
    const model = this.deps.blockFacts.model(block);
    const from = this.blockScene(block);
    const given = this.givenPicture(block);
    const shownId = given || this.ownPictureId(block);
    say.push(
      { b: this.deps.blockFacts.title(block) },
      { t: " in " + presetWords() + ". Only this block, only in this preset. Everything else keeps its look." },
    );
    const pictures = this.pictures();
    const what = {
      type: "parts",
      items: [
        {
          id: "scene",
          words: "Background",
          now: this.sceneName(from.name),
          changed: from.from === "own",
          background: this.sceneThumb(from.name),
        },
        {
          id: "picture",
          words: "Picture",
          now: given ? pictures[given]?.name : this.deps.blockFacts.title(block),
          changed: !!given,
          urls: this.lookPictures(block),
        },
      ],
    };
    let grid: Record<string, unknown>;
    if (this.lookPart === "scene") {
      grid = this.sceneGridData(from.name, "block", {
        key: this.lookBlockKey(block),
        marked: whole || this.defaultSceneOf(this.kindKeyOf(block)),
        mark: whole ? "Preset" : "Default",
      });
      if (from.from === "own")
        topActions.push({
          label: whole ? "Use the preset’s" : "Use the default",
          op: { kind: "scene", scope: "block", name: null, key: this.lookBlockKey(block) },
        });
    } else {
      const query = this.lookFind.trim().toLowerCase();
      const group = this.deps.blockFacts.isNam(block) ? "NAM" : model.category;
      const all = Object.entries(pictures).filter(
        ([, picture]) => !query || (picture.name || "").toLowerCase().includes(query),
      );
      const list = (query ? all : all.filter(([id, picture]) => picture.group === group || id === shownId)).slice(
        0,
        80,
      );
      grid = {
        type: "pictures",
        query: this.lookFind,
        empty: !list.length,
        cells: list.map(([id, picture]) => ({ id, name: picture.name, urls: picture.urls, on: id === shownId })),
      };
      if (given) topActions.push({ label: "Use its own", op: { kind: "picture", id: null } });
    }
    return { what, grid };
  }

  private followBlock(): void {
    const now = this.deps.blockFacts.current();
    const at = now ? now.dsp + ":" + now.id + ":" + now.model : "";
    if (at === this.lookFollowed) return;
    this.lookFollowed = at;
    this.lookPart = "scene";
    this.lookFind = "";
    if (now && this.deps.blockFacts.isChain(now) && this.deps.server.look) this.lookKind = this.kindFor(now);
  }

  private sceneGridData(
    now: string | null | undefined,
    scope: string,
    extra: { category?: string; key?: string; none?: string; marked?: string | null; mark?: string } = {},
  ): Record<string, unknown> {
    const cells: Record<string, unknown>[] = [];
    if (extra.none)
      cells.push({ name: null, label: extra.none, current: !now, marked: false, mark: "", title: "", thumb: "" });
    for (const name of Object.keys(this.scenes())) {
      const marked = name === extra.marked;
      cells.push({
        name,
        label: this.sceneName(name),
        current: name === now,
        marked,
        mark: marked ? extra.mark || "Default" : "",
        title: marked
          ? this.sceneName(name) + " (" + (extra.mark || "Default").toLowerCase() + ")"
          : this.sceneName(name),
        thumb: this.sceneThumb(name),
      });
    }
    return {
      type: "scenes",
      scope,
      category: extra.category === undefined ? null : extra.category,
      key: extra.key || null,
      none: extra.none || null,
      now,
      marked: extra.marked || null,
      mark: extra.mark || "Default",
      cells,
    };
  }

  private kindPicture(key: string): { urls: string[]; name: string } {
    const now = this.lookBlock();
    const mine = now && this.kindFor(now) === key ? now : this.blocksOfKind(key)[0];
    if (mine) return { urls: this.lookPictures(mine), name: this.deps.blockFacts.title(mine) };
    const label = this.kindLabel(key);
    const pictures = this.pictures();
    const found = Object.values(pictures).find((picture) => picture.group === label);
    return found ? { urls: found.urls || [], name: label } : { urls: [], name: label };
  }

  private blocksOfKind(key: string): Block[] {
    const blocks = this.deps.server.state?.blocks || [];
    return blocks.filter((block) => this.deps.blockFacts.isChain(block) && this.kindFor(block) === key);
  }

  private factoryOf(key: string): string | undefined {
    const look = this.look();
    return key === "default" ? look?.factory?.default : look?.factory?.category?.[key];
  }

  private keptLook(): PresetLookState | null {
    const key = this.presetKey();
    return (this.deps.server.look && key && this.look()?.presets?.[key]) || null;
  }

  private presetKey(): string | null {
    const setlist = this.deps.setlistOf();
    const preset = this.deps.server.state?.preset;
    return setlist !== null && preset && Number.isInteger(preset.number) ? setlist + ":" + preset.number : null;
  }

  private presetRef(): { setlist: number | null; number: number } {
    return { setlist: this.deps.setlistOf(), number: this.presetNumber() };
  }

  private presetNumber(): number {
    return this.deps.server.state?.preset?.number ?? 0;
  }

  sceneName(name: string | null | undefined): string {
    return (name && this.scenes()[name]?.name) || "";
  }

  private sceneThumb(name: string | null | undefined): string {
    const scene = name ? this.scenes()[name] : undefined;
    return scene ? scene.small?.picture || (scene.pictures || [])[(scene.pictures || []).length - 1] || "" : "";
  }

  private scenes(): Record<string, SceneInfo> {
    const catalog = this.deps.server.catalog as { scenes?: Record<string, SceneInfo> } | null;
    return catalog?.scenes || {};
  }

  private pictures(): Record<string, PictureInfo> {
    const catalog = this.deps.server.catalog as { pictures?: Record<string, PictureInfo> } | null;
    return catalog?.pictures || {};
  }

  private look(): LookState | null {
    return this.deps.server.look as LookState | null;
  }
}
