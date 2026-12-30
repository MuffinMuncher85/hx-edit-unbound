// The Levels workflow: its session state, the page's kept preferences, the view-model publishing and the actions the
// LevelsView dispatches. Cross-page concerns (opening/closing the shared session, refreshing the library) are injected.

import { buildLevelsModel } from "./LevelsViewModel";
import type { LevelPrefs, LevelPlanRow } from "./LevelsTypes";
import type { LevelsModelInput } from "./LevelsViewModelTypes";
import { DEFAULT_PREFS, type LevelsServiceDeps } from "./LevelsServiceTypes";
import { LevelsSessionService } from "./LevelsSessionService";
import { applyLevels, recordLevelGuitar, scanLevels, undoLevels } from "./LevelsServiceActions";
import {
  levelChoice,
  levelEstimate,
  levelPlan,
  levelRangePresets,
  levelReady,
  levelSignal,
  levelUnit,
} from "./LevelsServiceCalc";
import type { LevelsViewModel } from "../view-models";

export class LevelsService {
  private readonly deps: LevelsServiceDeps;
  private readonly workflow: LevelsSessionService;
  private levelPrefs: LevelPrefs = { ...DEFAULT_PREFS };
  private levelScope = "current";
  private levelFrom: number | null = null;
  private levelTo: number | null = null;
  private shownLevels = "";
  private readonly levelSkipped = new Set<number>();

  /** Initializes the LevelsService instance and its dependencies. */
  constructor(deps: LevelsServiceDeps) {
    this.deps = deps;
    this.workflow = new LevelsSessionService(deps, () => this.publish());
  }

  /** The current session's library status (used by the library view and the save flow). */
  get floor(): Record<string, unknown> | null {
    return this.workflow.floor;
  }

  /** Returns the session value. */
  get session(): string {
    return this.workflow.session;
  }

  /** Implements the `running` helper in the levels service module. */
  running(): string | null {
    return this.workflow.running();
  }

  /** Implements the `confirmLeave` helper in the levels service module. */
  async confirmLeave(): Promise<boolean> {
    const running = this.running();
    if (!running) return true;
    const ok = await this.deps.confirm(
      (running === "apply" ? "Levels is applying. " : "Levels is busy. ") +
        "Closing it stops that and puts the presets back as they were.",
      "Close Levels",
    );
    return ok === true;
  }

  /** Implements the `sync` operation. */
  sync(): void {
    this.workflow.sync();
  }

  /** Implements the `viewChanged` helper in the levels service module. */
  viewChanged(): void {
    this.shownLevels = "";
    this.publish();
  }

  /** Implements the `receiveSession` helper in the levels service module. */
  receiveSession(kind: string, data: Record<string, unknown>): void {
    this.workflow.receive(kind, data);
  }

  /** Applies the prefs. */
  applyPrefs(levels: unknown): void {
    if (!levels || typeof levels !== "object") return;
    const kept = levels as Partial<LevelPrefs>;
    const offsets = kept.offsets && typeof kept.offsets === "object" ? kept.offsets : {};
    this.levelPrefs = { ...this.levelPrefs, ...kept, offsets };
    this.shownLevels = "";
    this.publish();
  }

  /** Sets the pref. */
  setPref(key: string, value: unknown): void {
    this.savePrefs({ [key]: value });
  }

  /** Sets the custom. */
  setCustom(text: string): void {
    const value = parseFloat(String(text).replace(",", ".").replace("−", "-"));
    this.savePrefs({ custom: Number.isFinite(value) && value <= 0 && value >= -60 ? value : null });
  }

  /** Sets the range. */
  setRange(which: string, value: string): void {
    const n = parseInt(value, 10);
    if (which === "from") this.levelFrom = n;
    else this.levelTo = n;
    this.shownLevels = "";
    this.publish();
  }

  /** Sets the scope. */
  setScope(value: string): void {
    this.levelScope = value;
    this.shownLevels = "";
    this.publish();
  }

  /** Implements the `scan` helper in the levels service module. */
  scan(): Promise<void> {
    return scanLevels({
      deps: this.deps,
      presets: this.presets(),
      leveling: this.workflow.leveling,
      prefs: this.levelPrefs,
      signal: this.signal(),
      skipped: this.levelSkipped,
    });
  }

  /** Implements the `cancel` operation. */
  cancel(): void {
    this.deps.ask("levels", { do: "levelCancel" });
  }

  /** Implements the `apply` operation. */
  apply(): Promise<void> {
    return applyLevels(this.deps, this.workflow.leveling, this.levelPrefs, this.levelSkipped);
  }

  /** Implements the `undoLast` helper in the levels service module. */
  undoLast(): Promise<void> {
    return undoLevels(this.deps, this.workflow.leveling?.undo);
  }

  /** Implements the `recordCurrent` helper in the levels service module. */
  recordCurrent(): void {
    const guitar = (this.workflow.leveling?.guitars || []).find((g) => g.id === this.signal());
    void this.record(guitar ? guitar.name : "");
  }

  /** Removes the guitar. */
  async removeGuitar(): Promise<void> {
    const guitar = (this.workflow.leveling?.guitars || []).find((g) => g.id === this.signal());
    if (!guitar) return;
    const ok = await this.deps.confirm(
      "Delete the recording “" +
        guitar.name +
        "”? Scans cannot use it afterwards. Presets already leveled with it keep their levels.",
      "Delete",
    );
    if (ok === true) {
      this.savePrefs({ signal: "" });
      this.deps.ask("levels", { do: "levelGuitarRemove", arg: guitar.id });
    }
  }

  /** Sets the offset for. */
  setOffsetFor(key: string, value: number): void {
    const row = this.plan().find((entry) => entry.key === key);
    if (row) this.setOffset(row.key, value);
  }

  /** Implements the `stepOffset` helper in the levels service module. */
  stepOffset(key: string, delta: number): void {
    const row = this.plan().find((entry) => entry.key === key);
    if (row) this.setOffset(row.key, (row.offset as number) + delta);
  }

  /** Toggles the skip. */
  toggleSkip(preset: number): void {
    if (this.levelSkipped.has(preset)) this.levelSkipped.delete(preset);
    else this.levelSkipped.add(preset);
    this.shownLevels = "";
    this.publish();
  }

  /** Saves the prefs. */
  private savePrefs(change: Partial<LevelPrefs>): void {
    this.levelPrefs = { ...this.levelPrefs, ...change };
    this.deps.ask("prefs", { levels: this.levelPrefs });
    this.shownLevels = "";
    this.publish();
  }

  /** Implements the `plan` helper in the levels service module. */
  private plan(): LevelPlanRow[] {
    return levelPlan(this.workflow.leveling, levelChoice(this.levelPrefs, this.levelSkipped));
  }

  /** Implements the `signal` helper in the levels service module. */
  private signal(): string {
    return levelSignal(this.workflow.leveling, this.levelPrefs);
  }

  /** Implements the `presets` helper in the levels service module. */
  private presets(): number[] {
    return levelRangePresets(this.levelScope, this.levelFrom, this.levelTo, !!this.deps.view().full);
  }

  /** Implements the `record` helper in the levels service module. */
  private record(name: string): Promise<void> {
    return recordLevelGuitar(this.deps, name, () => this.savePrefs({ signal: "" }));
  }

  /** Sets the offset. */
  private setOffset(key: string, value: number): void {
    const clamped = Math.max(-12, Math.min(12, Math.round(value * 10) / 10));
    const offsets = { ...this.levelPrefs.offsets };
    if (clamped) offsets[key] = { dB: clamped, when: new Date().toISOString() };
    else delete offsets[key];
    this.savePrefs({ offsets });
  }

  /** Implements the `modelInput` helper in the levels service module. */
  private modelInput(full: boolean): LevelsModelInput {
    const leveling = this.workflow.leveling;
    const signal = this.signal();
    return {
      full,
      leveling,
      levelText: this.workflow.text,
      levelBusy: this.workflow.busy,
      prefs: this.levelPrefs,
      scope: this.levelScope,
      from: this.levelFrom,
      to: this.levelTo,
      presets: this.presets(),
      skipped: this.levelSkipped,
      ready: levelReady(leveling, signal),
      signal,
      unit: levelUnit(this.levelPrefs),
      running: this.running(),
      /** Implements the `estimate` helper in the levels service module. */
      estimate: (count) => levelEstimate(this.levelPrefs, count),
      stateSetlist: this.deps.server.state?.preset?.setlist,
      number3: this.deps.number3,
      setlistName: this.deps.setlistName,
    };
  }

  /** Returns the shown key. */
  private shownKey(full: boolean, half: boolean): string {
    return JSON.stringify([
      full,
      half,
      this.workflow.leveling,
      this.workflow.text,
      this.workflow.busy,
      this.levelPrefs,
      this.levelScope,
      this.levelFrom,
      this.levelTo,
      [...this.levelSkipped],
    ]);
  }

  /** Implements the `publish` operation. */
  publish(): void {
    const view = this.deps.view();
    const full = view.full === "level";
    const half = !view.full && view.half === "level";
    if ((!full && !half) || !this.deps.server.catalog || !this.deps.server.state) return;
    const key = this.shownKey(full, half);
    if (key === this.shownLevels) return;
    this.shownLevels = key;
    this.deps.setLevelsView(buildLevelsModel(this.modelInput(full)) as unknown as LevelsViewModel);
  }
}

export type { LevelGuitar } from "./LevelsTypes";
