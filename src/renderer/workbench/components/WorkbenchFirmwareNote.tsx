// Banner that explains missing firmware or catalog prerequisites and allows the user to dismiss it.

import { useWorkbenchRuntime, useWorkbenchStore } from "../WorkbenchContext";
import { workbenchFirmwareNote } from "../../../domain/workbench/index";

/** Implements the `WorkbenchFirmwareNote` helper in the workbench firmware note module. */
export default function WorkbenchFirmwareNote() {
  const { store } = useWorkbenchRuntime();
  const options = useWorkbenchStore((state) => state.server.options);
  const dismissed = useWorkbenchStore((state) => state.firmwareDismissed);
  const text = workbenchFirmwareNote(options, dismissed);
  return (
    <div className="fwnote" id="fwnote" role="status" hidden={!text}>
      <span>{text}</span>
      <button
        className="btn sm"
        id="fwnoteOk"
        onClick={() => store.getState().dismissFirmware(String((options && options.firmwareNotice) || ""))}
      >
        OK
      </button>
    </div>
  );
}
