// Handles drag-and-drop file routing and renders the active Workbench side drawer.

import { traceRender } from "../../../shared/dev/renderTrace";
import { useRef, useState } from "react";
import type { DragEvent } from "react";
import { useWorkbenchRuntime, useWorkbenchStore } from "../../WorkbenchContext";
import Rail from "./Rail";
import PresetDrawer from "./PresetDrawer";
import CaptureDrawer from "./CaptureDrawer";
import IrDrawer from "./IrDrawer";

const FILE_DRAWERS = new Set(["captures", "irs"]);

/** Implements the `draggingFiles` helper in the workbench side module. */
function draggingFiles(event: DragEvent<HTMLElement>): boolean {
  const types = event.dataTransfer && event.dataTransfer.types;
  return !!types && Array.from(types).includes("Files");
}

/** Implements the `WorkbenchSide` helper in the workbench side module. */
export default function WorkbenchSide() {
  traceRender("WorkbenchSide");
  const { actions } = useWorkbenchRuntime();
  const drawer = useWorkbenchStore((state) => state.view?.drawer) || "";
  const presetDrawer = useWorkbenchStore((state) => state.presetDrawer);
  const drawerData = useWorkbenchStore((state) => state.drawer);
  const dropRows = useWorkbenchStore((state) => state.dropTransfers);
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const accepts = FILE_DRAWERS.has(drawer);
  let content = null;
  if (drawer === "presets" && presetDrawer) content = <PresetDrawer data={presetDrawer} actions={actions} />;
  else if (drawer === "captures" && drawerData) content = <CaptureDrawer data={drawerData} actions={actions} />;
  else if (drawer === "irs" && drawerData) content = <IrDrawer data={drawerData} actions={actions} />;
  const handlers = accepts
    ? {
        /** Handles the drag enter event. */
        onDragEnter(event: DragEvent<HTMLDivElement>) {
          if (!draggingFiles(event)) return;
          event.preventDefault();
          depth.current += 1;
          setOver(true);
        },
        /** Handles the drag over event. */
        onDragOver(event: DragEvent<HTMLDivElement>) {
          if (!draggingFiles(event)) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
        },
        /** Handles the drag leave event. */
        onDragLeave() {
          depth.current = Math.max(0, depth.current - 1);
          if (!depth.current) setOver(false);
        },
        /** Handles the drop event. */
        onDrop(event: DragEvent<HTMLDivElement>) {
          if (!draggingFiles(event)) return;
          event.preventDefault();
          depth.current = 0;
          setOver(false);
          const files = Array.from(event.dataTransfer.files || []);
          if (files.length) actions.importDrop(drawer, files);
        },
      }
    : {};
  return (
    <div className="side" id="side">
      <Rail />
      <aside className="drawer" id="drawer" aria-label="On the Floor" hidden={!drawer} {...handlers}>
        {content}
        {accepts && dropRows.length ? (
          <div className="dropstatus" aria-live="polite">
            {dropRows
              .filter((row) => row.drawer === drawer)
              .map((row) => (
                <span key={row.id} data-state={row.state}>
                  {row.name}: {row.label}
                </span>
              ))}
          </div>
        ) : null}
        {over && accepts && drawerData ? (
          <div className="dropveil" aria-hidden="true">
            {drawerData.dropHint}
          </div>
        ) : null}
      </aside>
    </div>
  );
}
