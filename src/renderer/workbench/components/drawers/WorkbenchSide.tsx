import { useRef, useState } from "react";
import type { DragEvent } from "react";
import { useWorkbench } from "../../WorkbenchContext";
import Rail from "./Rail";
import PresetDrawer from "./PresetDrawer";
import CaptureDrawer from "./CaptureDrawer";
import IrDrawer from "./IrDrawer";

const FILE_DRAWERS = new Set(["captures", "irs"]);

function draggingFiles(event: DragEvent<HTMLElement>): boolean {
  const types = event.dataTransfer && event.dataTransfer.types;
  return !!types && Array.from(types).includes("Files");
}

export default function WorkbenchSide() {
  const { ui, actions } = useWorkbench();
  const drawer = (ui.view && ui.view.drawer) || "";
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const accepts = FILE_DRAWERS.has(drawer);
  let content = null;
  if (drawer === "presets" && ui.presetDrawer) content = <PresetDrawer data={ui.presetDrawer} actions={actions} />;
  else if (drawer === "captures" && ui.drawer) content = <CaptureDrawer data={ui.drawer} actions={actions} />;
  else if (drawer === "irs" && ui.drawer) content = <IrDrawer data={ui.drawer} actions={actions} />;
  const handlers = accepts
    ? {
        onDragEnter(event: DragEvent<HTMLDivElement>) {
          if (!draggingFiles(event)) return;
          event.preventDefault();
          depth.current += 1;
          setOver(true);
        },
        onDragOver(event: DragEvent<HTMLDivElement>) {
          if (!draggingFiles(event)) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
        },
        onDragLeave() {
          depth.current = Math.max(0, depth.current - 1);
          if (!depth.current) setOver(false);
        },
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
        {over && accepts && ui.drawer ? (
          <div className="dropveil" aria-hidden="true">
            {ui.drawer.dropHint}
          </div>
        ) : null}
      </aside>
    </div>
  );
}
