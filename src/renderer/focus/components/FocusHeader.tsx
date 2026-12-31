// Renders the Focus Mode header with preset information, transport controls, and layout actions.

import { traceRender } from "../../shared/dev/renderTrace";
import { useEffect, useRef, useState } from "react";
import Toast from "../../shared/components/Toast";
import { useFocusRuntime, useFocusStore } from "../FocusContext";
import { useFocusLook } from "../hooks/useFocusLook";
import FocusChainStrip from "./FocusChainStrip";
import MetronomeTile from "./MetronomeTile";

/** Implements the `FocusHeader` helper in the focus header module. */
export default function FocusHeader() {
  traceRender("FocusHeader");
  const { store, ask } = useFocusRuntime();
  const state = useFocusStore((s) => s.state);
  const dsp = useFocusStore((s) => s.dsp);
  const look = useFocusStore((s) => s.look);
  const lookOpen = useFocusStore((s) => s.lookOpen);
  const floorPreview = useFocusStore((s) => s.floorPreview);
  const toast = useFocusStore((s) => s.toast);
  const view = useFocusLook();
  const block = view.current();
  const [presetOpen, setPresetOpen] = useState(false);
  const [snapOpen, setSnapOpen] = useState(false);
  const [presetLeft, setPresetLeft] = useState(0);
  const [snapLeft, setSnapLeft] = useState(0);
  const presetRef = useRef<HTMLButtonElement | null>(null);
  const snapRef = useRef<HTMLButtonElement | null>(null);
  const presetListRef = useRef<HTMLDivElement | null>(null);
  const preset = state && state.preset;
  const names = (state && state.snapshots) || [];
  const on = state ? state.snapshot : undefined;
  const onIndex = typeof on === "number" && Number.isInteger(on) ? on : -1;
  const listed = !!preset && Array.isArray(state?.presets) && (state?.presets?.length ?? 0) > 0;
  const hasSnap = onIndex >= 0 && onIndex < names.length;

  useEffect(() => {
    if (!listed) setPresetOpen(false);
  }, [listed]);
  useEffect(() => {
    if (!hasSnap) setSnapOpen(false);
  }, [hasSnap]);
  useEffect(() => {
    if (!presetOpen) return;
    const row = presetListRef.current?.querySelector<HTMLElement>(".cur");
    if (row) row.scrollIntoView({ block: "center" });
  }, [presetOpen]);
  useEffect(() => {
    if (!presetOpen && !snapOpen) return undefined;
    /** Implements the `down` helper in the focus header module. */
    const down = (event: PointerEvent): void => {
      const target = event.target as Element | null;
      if (snapOpen && !target?.closest("#snapList, #snapButton")) setSnapOpen(false);
      if (presetOpen && !target?.closest("#presetList, #presetButton, #preset")) setPresetOpen(false);
    };
    addEventListener("pointerdown", down);
    return () => removeEventListener("pointerdown", down);
  }, [presetOpen, snapOpen]);
  useEffect(() => {
    if (!presetOpen && !snapOpen) return undefined;
    /** Implements the `key` helper in the focus header module. */
    const key = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setPresetOpen(false);
      setSnapOpen(false);
    };
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, [presetOpen, snapOpen]);

  /** Opens the presets. */
  const openPresets = () => {
    setSnapOpen(false);
    setPresetLeft(presetRef.current ? presetRef.current.offsetLeft : 0);
    setPresetOpen(true);
  };
  /** Closes the presets. */
  const closePresets = () => setPresetOpen(false);
  /** Opens the snapshots. */
  const openSnapshots = () => {
    setPresetOpen(false);
    setSnapLeft(snapRef.current ? snapRef.current.offsetLeft : 0);
    setSnapOpen(true);
  };
  const listPresets = state ? state.presets || [] : [];
  const at = preset ? preset.number : -1;

  return (
    <header className="bar">
      <div className="row1">
        <div className="bar-left">
          <div className="switch" id="preset" hidden={!preset}>
            <button
              className="step"
              id="presetPrev"
              title="Previous preset"
              aria-label="Previous preset"
              onClick={() => {
                closePresets();
                ask("preset", "previous");
              }}
            >
              <svg
                viewBox="0 0 14 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 2 4 7l5 5" />
              </svg>
            </button>
            <button
              ref={presetRef}
              className="name"
              id="presetButton"
              title={listed && !presetOpen ? "Choose a preset" : ""}
              aria-expanded={presetOpen}
              disabled={!listed}
              onClick={() => (presetOpen ? closePresets() : openPresets())}
            >
              <span className="num" id="presetNum">
                {preset ? String(preset.number).padStart(3, "0") : ""}
              </span>
              <span id="presetName">{preset ? preset.name || "" : ""}</span>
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
              className="step"
              id="presetNext"
              title="Next preset"
              aria-label="Next preset"
              onClick={() => {
                closePresets();
                ask("preset", "next");
              }}
            >
              <svg
                viewBox="0 0 14 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 2l5 5-5 5" />
              </svg>
            </button>
          </div>
          <button
            ref={snapRef}
            className="snap"
            id="snapButton"
            title={snapOpen ? "" : "Choose a snapshot"}
            aria-expanded={snapOpen}
            hidden={!hasSnap}
            onClick={() => (snapOpen ? setSnapOpen(false) : openSnapshots())}
          >
            <i id="snapNum">{hasSnap ? onIndex + 1 : ""}</i>
            <span id="snapName">{hasSnap ? names[onIndex] || "Snapshot " + (onIndex + 1) : ""}</span>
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
        <div className="bar-right">
          <div className="pair">
            <button
              className="icon"
              id="undo"
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              disabled={!!state && state.undo === false}
              onClick={() => ask("undo")}
            >
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 3 2 6l3 3" />
                <path d="M2 6h7a4 4 0 0 1 0 8H6" />
              </svg>
            </button>
            <button
              className="icon"
              id="redo"
              title="Redo (Ctrl+Shift+Z)"
              aria-label="Redo"
              onClick={() => ask("redo")}
            >
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M11 3l3 3-3 3" />
                <path d="M14 6H7a4 4 0 0 0 0 8h3" />
              </svg>
            </button>
          </div>
          <MetronomeTile />
          <div className="dsp" id="dsp" aria-label="DSP load">
            {(dsp || []).map((item, index) =>
              !item || typeof item.used !== "number" ? (
                <div key={index} hidden />
              ) : (
                <div key={index} className={item.level || ""}>
                  <span>DSP {index + 1}</span>
                  <i>
                    <b style={{ width: Math.min(100, (100 * item.used) / (item.budget || 1)) + "%" }} />
                  </i>
                  <span>{item.used + "/" + (item.budget ?? 0)}</span>
                </div>
              ),
            )}
          </div>
          <div className="views">
            <button
              className="pill"
              id="lookButton"
              aria-pressed={lookOpen}
              aria-expanded={lookOpen}
              title="Backgrounds and pictures, for this preset or for all"
              hidden={!look}
              onClick={() =>
                lookOpen ? store.getState().closeLook() : store.getState().openLook(block ? "block" : "preset")
              }
            >
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
                <path d="M1.5 10.5l3.5-3.5 3 3 2.5-2.5 4 4" />
                <circle cx="10.6" cy="5.8" r="1.1" fill="currentColor" stroke="none" />
              </svg>
              Change look
            </button>
            <button
              className="pill"
              id="floorToggle"
              aria-pressed={floorPreview}
              onClick={() => store.getState().setFloorPreview(!floorPreview)}
            >
              Floor preview
            </button>
          </div>
        </div>
      </div>

      <div className="viewsw" role="group" aria-label="View">
        <button id="back" aria-pressed="false" title="Back to the editor (Esc)" onClick={() => ask("exit")}>
          Editor
        </button>
        <button className="on" aria-pressed="true" tabIndex={-1}>
          Focus
        </button>
      </div>
      <FocusChainStrip />
      <div
        ref={presetListRef}
        className="drop presets"
        id="presetList"
        hidden={!presetOpen}
        style={{ left: presetLeft }}
      >
        {listPresets.map((name, index) => (
          <button
            key={index}
            className={index === at ? "cur" : ""}
            onClick={() => {
              if (index !== at) ask("preset", index);
              closePresets();
            }}
          >
            <span>{String(index).padStart(3, "0")}</span>
            <span>{name}</span>
          </button>
        ))}
      </div>
      <div className="drop" id="snapList" hidden={!snapOpen} style={{ left: snapLeft }}>
        {names.map((name, index) => (
          <button
            key={index}
            className={index === onIndex ? "cur" : ""}
            onClick={() => {
              ask("snapshot", index);
              setSnapOpen(false);
            }}
          >
            <span>{index + 1}</span>
            <span>{name || "Snapshot " + (index + 1)}</span>
          </button>
        ))}
      </div>
      <Toast text={toast} onDismiss={() => store.getState().clearToast()} />
    </header>
  );
}
