// Renders the selected Floor look and Art preview inside Focus Mode.

import { traceRender } from "../../shared/dev/renderTrace";
import { useMemo, useRef } from "react";
import { createParamTools } from "../../shared/controls/useParamDrag";
import { useFocusRuntime, useFocusStore } from "../FocusContext";
import { useFocusLook } from "../hooks/useFocusLook";
import { useGearCutout } from "../hooks/useGearCutout";

/** Implements the `FocusFloorPreview` helper in the focus floor preview module. */
export default function FocusFloorPreview() {
  traceRender("FocusFloorPreview");
  const { ask } = useFocusRuntime();
  const catalog = useFocusStore((s) => s.catalog);
  const state = useFocusStore((s) => s.state);
  const floorPreview = useFocusStore((s) => s.floorPreview);
  const look = useFocusLook();
  const block = look && look.current();
  const m = block && look.model(block);
  const scName = block ? look.sceneOf(block).name : null;
  const sc = scName && catalog?.scenes ? catalog.scenes[scName] : null;
  const small = sc ? (sc.small ? sc.small.picture : sc.pictures?.[sc.pictures.length - 1]) : "";
  const urls = block ? look.pictures(block) : [];
  const canvasRef = useRef(null);
  useGearCutout(urls, [canvasRef]);
  const tools = useMemo(
    () =>
      createParamTools({
        /** Returns the catalog. */
        getCatalog: () => catalog,
        /** Returns the state. */
        getState: () => state,
        ask,
      }),
    [catalog, state, ask],
  );
  const page = block
    ? (m?.params || []).map((p) => ({
        name: p.name,
        text: look.isNam(block) && p.id === "Index" ? (look.capture(block) || {}).name || "" : tools.text(p),
      }))
    : [];
  return (
    <aside className={"floor" + (floorPreview ? "" : " away")} id="floor" aria-label="What the Floor shows">
      <div className="cap">
        <span>On the Floor</span>
        <span id="floorPage">{page.length > 6 ? "Page 1 of " + Math.ceil(page.length / 6) : ""}</span>
      </div>
      <div className="frame">
        <div className="lcd">
          <img className="bg" id="lcdBg" alt="" src={small || undefined} />
          <canvas id="lcdGear" ref={canvasRef} />
          <div className="line" />
          <div className="who">
            <i />
            <b id="lcdCat">{m ? m.category : ""}</b>
            <span id="lcdModel">{m ? m.name : ""}</span>
          </div>
          <div className="cols" id="lcdCols">
            {page.slice(0, 6).map((item, index) => (
              <div key={index}>
                <u>{item.text}</u>
                <s>{item.name}</s>
              </div>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
