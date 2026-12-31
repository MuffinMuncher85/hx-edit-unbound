// The signal-chain board's stage scene and DSP meter headers.

import type { BoardMeter, BoardStage } from "../../board-models";
import type { WorkbenchActions } from "../../WorkbenchFacade";
import { BOARD_FLOOR, BOARD_PIN } from "./WorkbenchBoardChrome";

/** Implements the `FlowHead` helper in the workbench board heads module. */
export function FlowHead({ dsp }: { dsp: Array<BoardMeter | null | undefined> }) {
  return (
    <div className="flowhead">
      <span>Signal flow</span>
      <span className="sp" />
      {[0, 1].map((k) => (
        <span key={k} className="dspm">
          DSP {k + 1} <b className="num">{dsp[k] ? dsp[k].share + "%" : "—"}</b>
          {dsp[k] ? (
            <span className={"meter " + (dsp[k].level || "")}>
              <i style={{ width: Math.min(100, dsp[k].share) + "%" }} />
            </span>
          ) : null}
        </span>
      ))}
    </div>
  );
}

/** Implements the `StageHead` helper in the workbench board heads module. */
export function StageHead({ stage, actions }: { stage: BoardStage | null; actions: Partial<WorkbenchActions> }) {
  if (!stage) return null;
  return (
    <div className="stagehead">
      <button
        className="glassbtn"
        title="The scene behind the gear: Floor look (this preset’s own, else its kind’s default)"
        onClick={() => actions.chainScene?.()}
      >
        <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: BOARD_FLOOR }} />
        Scene: {stage.name || "none"}
      </button>
      <button
        className={"glassbtn scenepin" + (stage.pinned ? " on" : "")}
        aria-pressed={stage.pinned}
        aria-label="One scene for this preset"
        title={
          stage.pinned
            ? "One scene for this preset. Click to let the scene follow the picked block."
            : "The scene follows the picked block. Click to keep one scene for this preset."
        }
        onClick={() => actions.chainToggleScenePin?.()}
        dangerouslySetInnerHTML={{ __html: BOARD_PIN }}
      />
    </div>
  );
}
