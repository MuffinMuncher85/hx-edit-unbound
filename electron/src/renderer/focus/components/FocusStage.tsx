// Renders the Focus Mode stage with the gear cutout, scene, and current-block overlay.

import { traceRender } from "../../shared/dev/renderTrace";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import { useFocusRuntime, useFocusStore } from "../FocusContext";
import { useFocusLook } from "../hooks/useFocusLook";
import { useGearCutout } from "../hooks/useGearCutout";
import type { FocusScene } from "../models";

/** Implements the `focusGearBox` helper in the focus stage module. */
function focusGearBox(G: number, shape: number, widest: number): { w: number; h: number } {
  // {w, h} of the gear's box for a picture `shape` wide per high, where G is the height of tall gear.
  if (!(shape > 1)) return { w: G, h: G };
  let h = G / Math.pow(shape, 0.4),
    w = h * shape;
  if (w > widest) {
    w = widest;
    h = w / shape;
  }
  return { w, h };
}

/** Implements the `FocusStage` helper in the focus stage module. */
export default function FocusStage({ sceneRef }: { sceneRef: RefObject<HTMLElement | null> }) {
  traceRender("FocusStage");
  const { store } = useFocusRuntime();
  const catalog = useFocusStore((s) => s.catalog);
  const state = useFocusStore((s) => s.state);
  const picking = useFocusStore((s) => s.picking);
  const lookOpen = useFocusStore((s) => s.lookOpen);
  const look = useFocusLook();
  const block = look && look.current();
  const m = block && look.model(block);
  const taken = block && look.capture(block);
  const urls = block ? look.pictures(block) : [];
  const gearRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const plateRefs = [useRef<HTMLDivElement | null>(null), useRef<HTMLDivElement | null>(null)] as const;
  const plateState = useRef<{ on: number; names: Array<string | null> }>({ on: 0, names: [null, null] });
  const [plateOn, setPlateOn] = useState(0);
  const [frames, setFrames] = useState<Array<FocusScene | null>>([null, null]);
  const { drawn, found } = useGearCutout(urls, [canvasRef]);
  const sceneName = block ? look.sceneOf(block).name : null;

  // Two scene plates cross-fade; a missing large picture falls back to the scene's small one.
  useEffect(() => {
    if (!catalog) return;
    const mine = plateState.current;
    if (mine.names[mine.on] === sceneName) return;
    if (!sceneName || !catalog.scenes?.[sceneName]) {
      mine.names = [null, null];
      mine.on = 0;
      setPlateOn(0);
      setFrames([null, null]);
      return;
    }
    const next = mine.on ^ 1;
    mine.names[next] = sceneName;
    mine.on = next;
    setFrames((old) => {
      const copy = [...old];
      copy[next] = catalog.scenes?.[sceneName] || null;
      return copy;
    });
    setPlateOn(next);
  }, [sceneName, catalog]);

  // Size and place the gear and each plate as the original Focus view did: the focus point of
  // the scene lands under the gear's base, and the open Look panel narrows the stage.
  useEffect(() => {
    /** Implements the `place` helper in the focus stage module. */
    const place = () => {
      const scene = sceneRef.current;
      const gear = gearRef.current,
        shadow = shadowRef.current,
        picture = canvasRef.current;
      if (!scene || !gear || !picture) return;
      const full = scene.clientWidth,
        H = scene.clientHeight;
      const panel = document.getElementById("look");
      const W = full - (lookOpen && panel ? panel.offsetWidth : 0);
      const G = Math.max(180, Math.min(H * 0.72, W * 0.46, 680)),
        base = Math.round(H * 0.84);
      const shape = picture.width > 1 ? picture.width / picture.height : 1;
      const box = focusGearBox(G, shape, Math.min(W * 0.56, G * 1.6));
      Object.assign(gear.style, {
        width: box.w + "px",
        height: box.h + "px",
        left: (W - box.w) / 2 + "px",
        top: base - box.h + "px",
      });
      if (picture.width > 1 && shadow) shadow.style.width = Math.min(box.w, box.h * shape) * 1.12 + "px";
      frames.forEach((frame, index) => {
        const plate = plateRefs[index]?.current;
        const img = plate?.firstElementChild as HTMLElement | null;
        if (!frame || !img || !plate) return;
        const fw = frame.w ?? 1,
          fh = frame.h ?? 1,
          zoom = frame.zoom ?? 1;
        const s = Math.max(full / fw, H / fh) * zoom * 1.03,
          w = fw * s,
          h = fh * s;
        const fx = frame.focus?.[0] ?? 0.5,
          fy = frame.focus?.[1] ?? 0.5;
        const x = Math.min(Math.max(fx * w - W / 2, 12), Math.max(12, w - full - 12));
        const y = Math.min(Math.max(fy * h - (base - G * 0.09), 8), Math.max(8, h - H - 8));
        Object.assign(img.style, { width: w + "px", height: h + "px", left: -x + "px", top: -y + "px" });
        plate.style.setProperty("--gain", String(frame.gain ?? 0));
      });
    };
    place();
    const scene = sceneRef.current;
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(place) : null;
    if (scene && observer) observer.observe(scene);
    addEventListener("resize", place);
    return () => {
      if (observer) observer.disconnect();
      removeEventListener("resize", place);
    };
  }, [sceneRef, frames, lookOpen, drawn]);

  // A new cutout arrives (the block changed or its picture loaded): replay the small arrival.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !found) return;
    canvas.classList.remove("in");
    void canvas.offsetWidth;
    canvas.classList.add("in");
  }, [drawn, found]);

  // The scene leans a little with the pointer and drifts back to rest. This is the same eased
  // requestAnimationFrame loop as the old controller, now scoped to this component's lifetime.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return undefined;
    const lean = { x: 0, y: 0, toX: 0, toY: 0, frame: 0 };
    /** Implements the `step` helper in the focus stage module. */
    const step = () => {
      const rate = lean.toX === 0 && lean.toY === 0 ? 0.018 : 0.03;
      lean.x += (lean.toX - lean.x) * rate;
      lean.y += (lean.toY - lean.y) * rate;
      const there = Math.abs(lean.toX - lean.x) < 0.002 && Math.abs(lean.toY - lean.y) < 0.002;
      if (there) {
        lean.x = lean.toX;
        lean.y = lean.toY;
      }
      scene.style.setProperty("--px", lean.x.toFixed(4));
      scene.style.setProperty("--py", lean.y.toFixed(4));
      lean.frame = there ? 0 : requestAnimationFrame(step);
    };
    /** Implements the `leanTo` helper in the focus stage module. */
    const leanTo = (x: number, y: number): void => {
      lean.toX = x;
      lean.toY = y;
      if (!lean.frame) lean.frame = requestAnimationFrame(step);
    };
    /** Implements the `move` operation. */
    const move = (event: PointerEvent): void => {
      const target = event.target as Element | null;
      if (target?.closest(".look, .picker, .floor")) {
        leanTo(0, 0);
        return;
      }
      const r = scene.getBoundingClientRect();
      leanTo(((event.clientX - r.left) / r.width) * 2 - 1, ((event.clientY - r.top) / r.height) * 2 - 1);
    };
    /** Implements the `leave` helper in the focus stage module. */
    const leave = () => leanTo(0, 0);
    scene.addEventListener("pointermove", move);
    scene.addEventListener("pointerleave", leave);
    return () => {
      scene.removeEventListener("pointermove", move);
      scene.removeEventListener("pointerleave", leave);
      if (lean.frame) cancelAnimationFrame(lean.frame);
      scene.style.removeProperty("--px");
      scene.style.removeProperty("--py");
    };
  }, [sceneRef]);

  /** Implements the `pick` operation. */
  const pick = (kind: string): void => {
    if (picking === kind) {
      store.getState().closePicker();
      return;
    }
    if (!block) return;
    store.getState().openPicker(kind, kind === "capture" || look.isNam(block) ? "NAM" : look.model(block).category);
  };

  let hintText = "Waiting for HX Edit.";
  if (state) {
    hintText = !state.blocks.length
      ? "Waiting for a preset from HX Edit."
      : state.blocks.some((item) => /^block/.test(item.id))
        ? "Select a block above, or on the Floor."
        : "This preset has no blocks yet. Pick its input or output above, or add a block in the editor.";
  }

  return (
    <>
      {[0, 1].map((index) => (
        <div key={index} className={"plate" + (plateOn === index ? " on" : "")} ref={plateRefs[index]}>
          <img
            alt=""
            src={frames[index]?.pictures?.[0] || undefined}
            onError={(event) => {
              const frame = frames[index];
              if (frame && frame.small && event.currentTarget.getAttribute("src") !== frame.small.picture) {
                setFrames((old) => {
                  const copy = [...old];
                  copy[index] = frame.small ? (frame.small as FocusScene) : null;
                  return copy;
                });
              } else {
                event.currentTarget.removeAttribute("src");
              }
            }}
          />
        </div>
      ))}
      <div className="veil" />
      <div className="gear" id="gear" ref={gearRef}>
        <div className="halo" />
        <div className="shadow" id="shadow" ref={shadowRef} />
        <canvas id="gearPicture" ref={canvasRef} style={{ opacity: found ? 1 : 0 }} />
      </div>
      <div className="hint" id="hint" hidden={!!block}>
        <b>Focus Mode</b>
        <span id="hintText">{hintText}</span>
      </div>
      <div
        className={"title" + (taken ? " named" : "")}
        style={
          {
            "--fit": taken ? Math.max(0.52, Math.min(1, 20 / (taken.name || "").length)).toFixed(3) : 1,
          } as CSSProperties
        }
      >
        <div className="cat" id="cat">
          {block ? look.kindOf(block) || "Block" : ""}
        </div>
        <button
          className="model"
          id="modelButton"
          title="Change the model"
          disabled={!block || !/^block/.test(block.id)}
          onClick={() => pick("model")}
        >
          <span id="modelName">{m ? m.name : ""}</span>
          <svg
            viewBox="0 0 14 14"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2 5l5 5 5-5" />
          </svg>
        </button>
        <button
          className="capture"
          id="captureButton"
          title="Change the capture"
          hidden={!taken}
          onClick={() => pick("capture")}
        >
          <span id="captureName">{taken ? taken.name : ""}</span>
          <svg
            viewBox="0 0 14 14"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2 5l5 5 5-5" />
          </svg>
        </button>
      </div>
    </>
  );
}
