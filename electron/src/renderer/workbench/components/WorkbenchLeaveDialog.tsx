// Dialog that asks how to handle unsaved changes when leaving the Workbench or switching context.

import { traceRender } from "../../shared/dev/renderTrace";
import { createPortal } from "react-dom";
import type { CSSProperties } from "react";
import { useWorkbenchRuntime, useWorkbenchStore } from "../WorkbenchContext";

// The unsaved-preset question before a load: Stay here / Don't save / Save, then load.
export default function WorkbenchLeaveDialog() {
  traceRender("WorkbenchLeaveDialog");
  const { actions } = useWorkbenchRuntime();
  const leave = useWorkbenchStore((state) => state.leave);
  if (!leave) return null;
  /** Implements the `answer` helper in the workbench leave dialog module. */
  const answer = (value: string): void => actions.leaveAnswer(value);
  return createPortal(
    <div
      className="modal"
      role="dialog"
      aria-modal="true"
      onClick={(event) => {
        if (event.target === event.currentTarget) answer("stay");
      }}
    >
      <div className="guard">
        <h4>
          <i />
          {leave.title}
        </h4>
        <p>{leave.message}</p>
        <div className="btnrow">
          <button className="btn" onClick={() => answer("stay")}>
            Stay here
          </button>
          <span className="sp" />
          <button className="btn" title={leave.dropTitle} onClick={() => answer("drop")}>
            Don’t save
          </button>
          <button
            className="btn pri"
            style={{ "--c": "176 112 224" } as CSSProperties}
            title={leave.saveTitle}
            onClick={() => answer("save")}
          >
            {leave.saveLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
