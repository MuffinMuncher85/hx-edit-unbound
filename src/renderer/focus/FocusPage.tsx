// Focus Mode page shell: wires the Focus provider and composes the header, stage, deck, chain strip, picker, and look panels.

import { useEffect, useRef } from "react";
import type { ComponentType } from "react";
import { FocusProvider, useFocus } from "./FocusContext";
import { useFocusLook } from "./hooks/useFocusLook";
import FocusHeader from "./components/FocusHeader";
import FocusStageRaw from "./components/FocusStage";
import FocusLookPanel from "./components/FocusLookPanel";
import FocusPicker from "./components/FocusPicker";
import FocusFloorPreview from "./components/FocusFloorPreview";
import FocusDeck from "./components/FocusDeck";

const FocusStage = FocusStageRaw as unknown as ComponentType<{ sceneRef: React.RefObject<HTMLElement | null> }>;

/** Implements the `FocusShell` helper in the focus page module. */
function FocusShell() {
  const { state, lookOpen, picking, visible, dispatch, ask } = useFocus();
  const view = useFocusLook();
  const block = view.current();
  const sceneRef = useRef<HTMLElement | null>(null);

  // The page's outer class names belong to its layout, not to any one panel. Set them from the
  // same state the components render, so the scene and deck follow the selected block.
  useEffect(() => {
    const app = document.getElementById("app");
    if (!app) return;
    const m = block ? view.model(block) : null;
    app.classList.toggle("empty", !block);
    app.classList.toggle("off", !!block && !block.enabled);
    app.classList.toggle("looking", lookOpen);
    app.style.setProperty("--tint", block ? (m?.tint || [152, 152, 152]).join(" ") : "152 152 152");
  }, [block, lookOpen, view]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (scene) scene.classList.toggle("picking", !!picking && !!block);
  }, [picking, block]);

  useEffect(() => {
    if (state && !block && picking) dispatch({ type: "close-picker" });
  }, [state, block, picking, dispatch]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return undefined;
    /** Implements the `down` helper in the focus page module. */
    const down = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (picking && !target?.closest(".picker")) dispatch({ type: "close-picker" });
    };
    scene.addEventListener("pointerdown", down);
    return () => scene.removeEventListener("pointerdown", down);
  }, [picking, dispatch]);

  useEffect(() => {
    /** Implements the `prevent` helper in the focus page module. */
    const prevent = (event: Event): void => event.preventDefault();
    addEventListener("dragstart", prevent);
    return () => removeEventListener("dragstart", prevent);
  }, []);

  useEffect(() => {
    /** Implements the `key` helper in the focus page module. */
    const key = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || !visible) return;
      if (picking) dispatch({ type: "close-picker" });
      else if (lookOpen) dispatch({ type: "close-look" });
      else ask("exit");
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [visible, picking, lookOpen, dispatch, ask]);

  return (
    <>
      <FocusHeader />
      <main className="scene" id="scene" ref={sceneRef}>
        <FocusStage sceneRef={sceneRef} />
        <FocusLookPanel />
        <FocusPicker />
        <FocusFloorPreview />
      </main>
      <FocusDeck />
    </>
  );
}

/** Implements the `FocusPage` helper in the focus page module. */
export default function FocusPage() {
  return (
    <FocusProvider>
      <FocusShell />
    </FocusProvider>
  );
}
