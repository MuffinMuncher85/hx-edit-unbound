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

export class LevelsService {
  private readonly deps: LevelsServiceDeps;
  private readonly workflow: LevelsSessionService;
  private levelPrefs: LevelPrefs = { ...DEFAULT_PREFS };
  private levelScope = "current";
  private levelFrom: number | null = null;
  private levelTo: number | null = null;
  private shownLevels = "";
  private readonly levelSkipped = new Set<number>();

  constructor(deps: LevelsServiceDeps) {
    this.deps = deps;
    this.workflow = new LevelsSessionService(deps, () => this.publish());
  }

  /** The current session's library status (used by the library view and the save flow). */
  get floor(): Record<string, unknown> | null {
    return this.workflow.floor;
  }

  get session(): string {
    return this.workflow.session;
  }

  running(): string | null {
    return this.workflow.running();
  }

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

  sync(): void {
    this.workflow.sync();
  }

  viewChanged(): void {
    this.shownLevels = "";
    this.publish();
  }

  receiveSession(kind: string, data: Record<string, unknown>): void {
    this.workflow.receive(kind, data);
  }

  applyPrefs(levels: unknown): void {
    if (!levels || typeof levels !== "object") return;
    const kept = levels as Partial<LevelPrefs>;
    const offsets = kept.offsets && typeof kept.offsets === "object" ? kept.offsets : {};
    this.levelPrefs = { ...this.levelPrefs, ...kept, offsets };
    this.shownLevels = "";
    this.publish();
  }

  setPref(key: string, value: unknown): void {
    this.savePrefs({ [key]: value });
  }

  setCustom(text: string): void {
    const value = parseFloat(String(text).replace(",", ".").replace("−", "-"));
    this.savePrefs({ custom: Number.isFinite(value) && value <= 0 && value >= -60 ? value : null });
  }

  setRange(which: string, value: string): void {
    const n = parseInt(value, 10);
    if (which === "from") this.levelFrom = n;
    else this.levelTo = n;
    this.shownLevels = "";
    this.publish();
  }

  setScope(value: string): void {
    this.levelScope = value;
    this.shownLevels = "";
    this.publish();
  }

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

  cancel(): void {
    this.deps.ask("levels", { do: "levelCancel" });
  }

  apply(): Promise<void> {
    return applyLevels(this.deps, this.workflow.leveling, this.levelPrefs, this.levelSkipped);
  }

  undoLast(): Promise<void> {
    return undoLevels(this.deps, this.workflow.leveling?.undo);
  }

  recordCurrent(): void {
    const guitar = (this.workflow.leveling?.guitars || []).find((g) => g.id === this.signal());
    void this.record(guitar ? guitar.name : "");
  }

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

  setOffsetFor(key: string, value: number): void {
    const row = this.plan().find((entry) => entry.key === key);
    if (row) this.setOffset(row.key, value);
  }

  stepOffset(key: string, delta: number): void {
    const row = this.plan().find((entry) => entry.key === key);
    if (row) this.setOffset(row.key, (row.offset as number) + delta);
  }

  toggleSkip(preset: number): void {
    if (this.levelSkipped.has(preset)) this.levelSkipped.delete(preset);
    else this.levelSkipped.add(preset);
    this.shownLevels = "";
    this.publish();
  }

  private savePrefs(change: Partial<LevelPrefs>): void {
    this.levelPrefs = { ...this.levelPrefs, ...change };
    this.deps.ask("prefs", { levels: this.levelPrefs });
    this.shownLevels = "";
    this.publish();
  }

  private plan(): LevelPlanRow[] {
    return levelPlan(this.workflow.leveling, levelChoice(this.levelPrefs, this.levelSkipped));
  }

  private signal(): string {
    return levelSignal(this.workflow.leveling, this.levelPrefs);
  }

  private presets(): number[] {
    return levelRangePresets(this.levelScope, this.levelFrom, this.levelTo, !!this.deps.view().full);
  }

  private record(name: string): Promise<void> {
    return recordLevelGuitar(this.deps, name, () => this.savePrefs({ signal: "" }));
  }

  private setOffset(key: string, value: number): void {
    const clamped = Math.max(-12, Math.min(12, Math.round(value * 10) / 10));
    const offsets = { ...this.levelPrefs.offsets };
    if (clamped) offsets[key] = { dB: clamped, when: new Date().toISOString() };
    else delete offsets[key];
    this.savePrefs({ offsets });
  }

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
      estimate: (count) => levelEstimate(this.levelPrefs, count),
      stateSetlist: this.deps.server.state?.preset?.setlist,
      number3: this.deps.number3,
      setlistName: this.deps.setlistName,
    };
  }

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

  publish(): void {
    const view = this.deps.view();
    const full = view.full === "level";
    const half = !view.full && view.half === "level";
    if ((!full && !half) || !this.deps.server.catalog || !this.deps.server.state) return;
    const key = this.shownKey(full, half);
    if (key === this.shownLevels) return;
    this.shownLevels = key;
    this.deps.dispatch({ type: "ui", patch: { levelsView: buildLevelsModel(this.modelInput(full)) } });
  }
}

export type { LevelGuitar } from "./LevelsTypes";
