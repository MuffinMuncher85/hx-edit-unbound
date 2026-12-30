// Renders the scene backdrop and gear images for the Rig on stage Workbench layout.

import { traceRender } from "../../../shared/dev/renderTrace";
import { useEffect, useState } from "react";
import { useWorkbenchStore } from "../../WorkbenchContext";
import type { StageModel } from "../../models";

/** Implements the `StageScene` helper in the stage scene module. */
export default function StageScene() {
  traceRender("StageScene");
  const stage = useWorkbenchStore((state) => state.stage);
  const [plates, setPlates] = useState<Array<StageModel | null>>([null, null]);
  const [on, setOn] = useState(0);
  useEffect(() => {
    if (!stage || !stage.on) return;
    const next = on ^ 1;
    setPlates((old) => {
      const copy = [...old];
      copy[next] = stage;
      return copy;
    });
    setOn(next);
    // The scene key is the identity; `on` is read at the moment the scene changes.
  }, [stage && stage.key]);
  return (
    <div className="scene" id="stageScene" aria-hidden="true" hidden={!stage || !stage.on}>
      {plates.map((plate, index) => (
        <i
          key={index}
          className={"plate" + (plate && on === index ? " on" : "")}
          style={
            plate
              ? {
                  backgroundImage: plate.picture ? 'url("' + plate.picture + '")' : "",
                  backgroundPosition: plate.focus
                    ? (100 * (plate.focus[0] ?? 0)).toFixed(1) + "% " + (100 * (plate.focus[1] ?? 0)).toFixed(1) + "%"
                    : "",
                }
              : undefined
          }
        />
      ))}
    </div>
  );
}
