// The Levels session lifecycle: opening/closing the shared session and handling its status messages.

import { workbenchStatusFor, workbenchStatusOwner } from "../../../domain/workbench";
import type { StatusTrack } from "../../../domain/workbench/library/notices";
import type { LevelingState } from "./LevelsTypes";
import type { LevelsServiceDeps } from "./LevelsServiceTypes";

export class LevelsSessionService {
  private levelSession = "";
  private levelAskedAt = 0;
  private levelingState: LevelingState | null = null;
  private levelText = "";
  private levelBusy = false;
  private sessionPage = "";
  private floorStatus: Record<string, unknown> | null = null;
  private statusOwner: StatusTrack | null = null;

  constructor(
    private readonly deps: LevelsServiceDeps,
    private readonly publish: () => void,
  ) {}

  get floor(): Record<string, unknown> | null {
    return this.floorStatus;
  }

  get session(): string {
    return this.levelSession;
  }

  get leveling(): LevelingState | null {
    return this.levelingState;
  }

  get text(): string {
    return this.levelText;
  }

  get busy(): boolean {
    return this.levelBusy;
  }

  running(): string | null {
    return (this.levelingState && this.levelingState.running) || null;
  }

  sync(): void {
    const want = this.sessionWanted();
    if (want && this.deps.server.visible && (!this.levelSession || want !== this.sessionPage)) this.openSession(want);
    else if (!want && this.levelSession) this.closeSession();
  }

  receive(kind: string, data: Record<string, unknown>): void {
    if (kind === "status") this.statusMessage(data);
    else if (kind === "closed") this.closedMessage();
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
    this.levelingState = null;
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
    this.levelingState = (data.level as LevelingState | null) || this.levelingState;
    this.levelText = workbenchStatusFor(this.statusOwner, "level");
    this.levelBusy = !!data.busy;
    this.floorStatus = { ...data, text: workbenchStatusFor(this.statusOwner, "library") };
    this.publish();
    this.deps.libraryRefresh();
  }

  private closedMessage(): void {
    const was = this.levelSession;
    this.levelSession = "";
    this.levelingState = null;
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

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }
}
