// The Levels workflow: its session state, the page's kept preferences, the view-model publishing and the actions the
// LevelsView dispatches. Cross-page concerns (opening/closing the shared session, refreshing the library) are injected.

import {
  workbenchLevelChanges,
  workbenchLevelPlan,
  workbenchLevelTarget,
  workbenchStatusFor,
  workbenchStatusOwner,
} from "../../../domain/workbench";
import type { StatusTrack } from "../../../domain/workbench/library/notices";
import type { LevelChoice } from "../../../domain/workbench/levels/levels";
import { buildLevelsModel } from "./LevelsViewModel";
import type { LevelGuitar, LevelingState, LevelPrefs } from "./LevelsTypes";

import { DEFAULT_PREFS, PER_PRESET, PER_SNAPSHOT, type LevelsServiceDeps } from "./LevelsServiceTypes";

export class LevelsService {
  private readonly deps: LevelsServiceDeps;
  private levelSession = "";
  private levelAskedAt = 0;
  private leveling: LevelingState | null = null;
  private levelText = "";
  private levelBusy = false;
  private levelPrefs: LevelPrefs = { ...DEFAULT_PREFS };
  private levelScope = "current";
  private levelFrom: number | null = null;
  private levelTo: number | null = null;
  private shownLevels = "";
  private readonly levelSkipped = new Set<number>();
  private sessionPage = "";
  private floorStatus: Record<string, unknown> | null = null;
  private statusOwner: StatusTrack | null = null;

  constructor(deps: LevelsServiceDeps) {
    this.deps = deps;
  }

  /** The current session's library status (used by the library view and the save flow). */
  get floor(): Record<string, unknown> | null {
    return this.floorStatus;
  }

  get session(): string {
    return this.levelSession;
  }

  running(): string | null {
    return (this.leveling && this.leveling.running) || null;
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
    const want = this.sessionWanted();
    if (want && this.deps.server.visible && (!this.levelSession || want !== this.sessionPage)) this.openSession(want);
    else if (!want && this.levelSession) this.closeSession();
  }

  viewChanged(): void {
    this.shownLevels = "";
    this.publish();
  }

  receiveSession(kind: string, data: Record<string, unknown>): void {
    if (kind === "status") this.statusMessage(data);
    else if (kind === "closed") this.closedMessage();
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
    return this.runScan();
  }

  cancel(): void {
    this.deps.ask("levels", { do: "levelCancel" });
  }

  apply(): Promise<void> {
    return this.runApply();
  }

  undoLast(): Promise<void> {
    return this.runUndo();
  }

  recordCurrent(): void {
    const guitar = (this.leveling?.guitars || []).find((g) => g.id === this.signal());
    void this.record(guitar ? guitar.name : "");
  }

  async removeGuitar(): Promise<void> {
    const guitar = (this.leveling?.guitars || []).find((g) => g.id === this.signal());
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

  private sessionWanted(): string {
    const view = this.deps.view();
    if (view.full === "level" || (!view.full && view.half === "level")) return "level";
    return view.full === "library" ? "library" : "";
  }

  private openSession(want: string): void {
    if (!this.levelSession) {
      this.levelSession = "asking";
      this.levelAskedAt = this.now();
    }
    this.sessionPage = want;
    this.deps.ask("levels", { do: "open", page: want });
    if (want === "library") this.deps.libraryRefresh();
  }

  private closeSession(): void {
    this.levelSession = "";
    this.sessionPage = "";
    this.leveling = null;
    this.levelText = "";
    this.floorStatus = null;
    this.statusOwner = null;
    this.deps.ask("levels", { do: "close" });
  }

  private statusMessage(data: Record<string, unknown>): void {
    if (!this.levelSession) return;
    const page = typeof data.levelPage === "boolean" ? (data.levelPage ? "level" : "library") : this.sessionPage;
    this.statusOwner = workbenchStatusOwner(this.statusOwner, data.text, page);
    this.levelSession = "open";
    this.leveling = (data.level as LevelingState | null) || this.leveling;
    this.levelText = workbenchStatusFor(this.statusOwner, "level");
    this.levelBusy = !!data.busy;
    this.floorStatus = { ...data, text: workbenchStatusFor(this.statusOwner, "library") };
    this.shownLevels = "";
    this.publish();
    this.deps.libraryRefresh();
  }

  private closedMessage(): void {
    const was = this.levelSession;
    this.levelSession = "";
    this.leveling = null;
    this.floorStatus = null;
    this.sessionPage = "";
    this.statusOwner = null;
    if (this.deps.view().full === "library") {
      if (was === "asking" && this.now() - this.levelAskedAt < 4000) {
        this.sync();
        return;
      }
      this.deps.libraryRefresh();
      return;
    }
    if (!this.sessionWanted()) return;
    if (was === "asking" && this.now() - this.levelAskedAt < 4000) {
      this.sync();
      return;
    }
    if (this.levelText) this.deps.toast("Levels closed: " + this.levelText);
    this.deps.setView("close", "level");
  }

  private savePrefs(change: Partial<LevelPrefs>): void {
    this.levelPrefs = { ...this.levelPrefs, ...change };
    this.deps.ask("prefs", { levels: this.levelPrefs });
    this.shownLevels = "";
    this.publish();
  }

  private choice(): LevelChoice {
    return { ...this.levelPrefs, skipped: [...this.levelSkipped] };
  }

  private plan(): ReturnType<typeof workbenchLevelPlan> {
    return workbenchLevelPlan((this.leveling && this.leveling.rows) || [], this.choice());
  }

  private signal(): string {
    const guitars = (this.leveling && this.leveling.guitars) || [];
    const nam = !!(this.leveling && this.leveling.nam);
    const choice = this.levelPrefs.signal;
    if (choice === "nam" && nam) return "nam";
    if (guitars.some((g) => g.id === choice)) return choice;
    const last = guitars.length ? guitars[guitars.length - 1]?.id : undefined;
    return (this.leveling && this.leveling.lastGuitar) || last || (nam ? "nam" : "");
  }

  private ready(): boolean {
    const signal = this.signal();
    return signal === "nam"
      ? !!(this.leveling && this.leveling.nam)
      : ((this.leveling && this.leveling.guitars) || []).some((g) => g.id === signal);
  }

  private unit(): string {
    return this.levelPrefs.metric === "peak" ? "dBFS" : "LUFS";
  }

  private minutes(seconds: number): string {
    if (seconds < 55) return Math.max(5, Math.round(seconds / 5) * 5) + " s";
    const halves = Math.max(2, Math.round(seconds / 30));
    const whole = Math.floor(halves / 2);
    if (seconds > 600) return Math.round(seconds / 60) + " min";
    return (whole ? String(whole) : "") + (halves % 2 ? "½" : "") + " min";
  }

  private estimate(presets: number): string {
    const count = this.levelPrefs.snapshots === "all" ? 8 : Number(this.levelPrefs.snapshots);
    const a = this.minutes(presets * (PER_PRESET + count * PER_SNAPSHOT[0]));
    const b = this.minutes(presets * (PER_PRESET + count * PER_SNAPSHOT[1]));
    return (
      "About " +
      (a === b ? a : a.endsWith(" min") && b.endsWith(" min") ? a.replace(" min", "") + " to " + b : a + " to " + b)
    );
  }

  private presets(): number[] {
    if (this.levelScope !== "range" || !this.deps.view().full) return [];
    let from = Number(this.levelFrom);
    let to = Number(this.levelTo);
    if (!Number.isInteger(from) || !Number.isInteger(to)) return [];
    from = Math.max(0, Math.min(127, from));
    to = Math.max(0, Math.min(127, to));
    if (to < from) [from, to] = [to, from];
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  }

  private async runScan(): Promise<void> {
    const presets = this.presets();
    const now = this.leveling?.current?.preset?.preset ?? null;
    if (presets.some((n) => n !== now)) {
      const ok = await this.deps.confirm(
        "Scan " +
          presets.length +
          (presets.length === 1 ? " preset" : " presets") +
          " (" +
          this.deps.number3(presets[0] as number) +
          " to " +
          this.deps.number3(presets[presets.length - 1] as number) +
          ")? Each one is loaded on the Floor in turn, so unsaved changes to the current preset are lost. " +
          this.estimate(presets.length) +
          ". Nothing is changed or saved.",
        "Scan",
      );
      if (ok !== true) return;
    }
    this.levelSkipped.clear();
    this.deps.ask("levels", {
      do: "levelScan",
      arg: JSON.stringify({
        presets,
        snapshots: this.levelPrefs.snapshots === "all" ? "all" : Number(this.levelPrefs.snapshots),
        signal: this.signal() || null,
      }),
    });
  }

  private async runApply(): Promise<void> {
    const plan = this.plan();
    const changes = workbenchLevelChanges(plan);
    const presets = Object.keys(changes).map(Number);
    const now = this.leveling?.current?.preset?.preset ?? null;
    if (!presets.length) return;
    if (presets.some((n) => n !== now)) {
      const ok = await this.deps.confirm(
        "Change the output Level of " +
          presets.length +
          (presets.length === 1 ? " preset" : " presets") +
          " (" +
          presets.map(this.deps.number3).join(", ") +
          ") and save each one on the Floor? The old levels are kept, so Undo can put them back.",
        "Apply and save",
      );
      if (ok !== true) return;
    }
    const target = workbenchLevelTarget((this.leveling && this.leveling.rows) || [], this.choice());
    this.deps.ask("levels", {
      do: "levelApply",
      arg: JSON.stringify({ changes, target: { value: target.value, metric: this.levelPrefs.metric } }),
    });
  }

  private async runUndo(): Promise<void> {
    const undo = this.leveling && this.leveling.undo;
    if (!undo) return;
    if (undo.saved) {
      const ok = await this.deps.confirm(
        "Put the old output levels back on " +
          undo.presets.map(this.deps.number3).join(", ") +
          " and save those presets again?",
        "Undo",
      );
      if (ok !== true) return;
    }
    this.deps.ask("levels", { do: "levelUndo" });
  }

  private async record(name: string): Promise<void> {
    const typed = await this.deps.confirm(
      "Plug your guitar into the Floor’s guitar input and name it (optional), like “Strat · neck”. After a 3-2-1 countdown, play for " +
        "10 seconds the way you usually do: some chords and some single notes. Nobody hears it. Two seconds of it become the test signal, kept on this PC only. " +
        "A name you already have is recorded again.",
      "Record",
      name || "",
    );
    if (typed === false) return;
    this.savePrefs({ signal: "" });
    this.deps.ask("levels", { do: "levelGuitar", arg: String(typed).slice(0, 40) });
  }

  private setOffset(key: string, value: number): void {
    const clamped = Math.max(-12, Math.min(12, Math.round(value * 10) / 10));
    const offsets = { ...this.levelPrefs.offsets };
    if (clamped) offsets[key] = { dB: clamped, when: new Date().toISOString() };
    else delete offsets[key];
    this.savePrefs({ offsets });
  }

  publish(): void {
    const view = this.deps.view();
    const full = view.full === "level";
    const half = !view.full && view.half === "level";
    if ((!full && !half) || !this.deps.server.catalog || !this.deps.server.state) return;
    const key = JSON.stringify([
      full,
      half,
      this.leveling,
      this.levelText,
      this.levelBusy,
      this.levelPrefs,
      this.levelScope,
      this.levelFrom,
      this.levelTo,
      [...this.levelSkipped],
    ]);
    if (key === this.shownLevels) return;
    this.shownLevels = key;
    const model = buildLevelsModel({
      full,
      leveling: this.leveling,
      levelText: this.levelText,
      levelBusy: this.levelBusy,
      prefs: this.levelPrefs,
      scope: this.levelScope,
      from: this.levelFrom,
      to: this.levelTo,
      presets: this.presets(),
      skipped: this.levelSkipped,
      ready: this.ready(),
      signal: this.signal(),
      unit: this.unit(),
      running: this.running(),
      estimate: (count) => this.estimate(count),
      stateSetlist: this.deps.server.state.preset?.setlist,
      number3: this.deps.number3,
      setlistName: this.deps.setlistName,
    });
    this.deps.dispatch({ type: "ui", patch: { levelsView: model } });
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }
}

export type { LevelGuitar };
