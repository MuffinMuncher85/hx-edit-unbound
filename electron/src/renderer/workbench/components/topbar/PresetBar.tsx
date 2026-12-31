// Renders the preset bar with preset name, save state, and rename controls.

import { traceRender } from "../../../shared/dev/renderTrace";
import { useEffect, useRef, useState } from "react";
import { workbenchNameTyped } from "../../../../domain/workbench/index";
import { useWorkbenchRuntime, useWorkbenchStore } from "../../WorkbenchContext";
import { useRename } from "../../hooks/useRename";

/** Implements the `PresetBar` helper in the preset bar module. */
export default function PresetBar() {
  traceRender("PresetBar");
  const { actions } = useWorkbenchRuntime();
  const data = useWorkbenchStore((state) => state.presetBar);
  const rename = useWorkbenchStore((state) => state.presetRename);
  const presetListOpen = useWorkbenchStore((state) => state.presetListOpen);
  const [value, setValue] = useState(rename ? rename.value : "");
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (!rename) return;
    setValue(rename.value);
    requestAnimationFrame(() => {
      if (!inputRef.current) return;
      inputRef.current.focus();
      inputRef.current.select();
    });
  }, [rename && rename.preset]);
  const renameFlow = useRename();
  const act = actions;
  /** Implements the `cancel` operation. */
  const cancel = () => renameFlow.cancelPreset();
  /** Implements the `finish` helper in the preset bar module. */
  const finish = () => renameFlow.finishPreset(value);
  const bar = data || {
    hasPreset: false,
    listed: false,
    number: "",
    name: "Waiting for HX Edit",
    setlist: "\u00a0",
    nameTitle: "",
    edited: false,
  };

  return (
    <div className="now">
      <button
        className="step"
        id="presetPrev"
        title="Previous preset"
        aria-label="Previous preset"
        disabled={!bar.hasPreset}
        onClick={() => !rename && act.presetPrev()}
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
        className={"preset" + (rename ? " naming" : "")}
        id="presetButton"
        title={bar.listed && !presetListOpen ? "Choose a preset" : ""}
        disabled={!bar.listed}
        aria-expanded={!!presetListOpen}
        onClick={() => {
          if (!rename) act.togglePresetList();
        }}
        onDoubleClick={() => {
          if (!rename) renameFlow.beginPreset();
        }}
      >
        <small id="setlist">{bar.setlist || "\u00a0"}</small>
        <strong>
          <b className="num" id="presetNum">
            {bar.number}
          </b>
          {rename ? (
            <span className="namebox" style={{ maxWidth: "none", overflow: "visible" }}>
              <input
                ref={inputRef}
                value={value}
                maxLength={rename.limit}
                spellCheck={false}
                aria-label="Preset name"
                onChange={(event) => setValue(workbenchNameTyped(event.target.value, rename.limit))}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Enter") {
                    event.preventDefault();
                    finish();
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    cancel();
                  }
                }}
                onBlur={cancel}
                onClick={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
              />
              <em>
                {[...value].length}/{rename.limit}
              </em>
            </span>
          ) : (
            <span id="presetName" title={bar.nameTitle || ""}>
              {bar.name}
            </span>
          )}
          <i id="edited" title="Changed since it was loaded" hidden={!bar.edited} />
        </strong>
      </button>
      <button
        className="pencil"
        id="presetRename"
        title="Rename the preset (F2, or double-click its name)"
        aria-label="Rename the preset"
        disabled={!bar.hasPreset || !!rename}
        onClick={() => !rename && renameFlow.beginPreset()}
      >
        <svg
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10.5 2.5l3 3-8 8H2.5v-3z" />
          <path d="M9 4l3 3" />
        </svg>
      </button>
      <button
        className="step"
        id="presetNext"
        title="Next preset"
        aria-label="Next preset"
        disabled={!bar.hasPreset}
        onClick={() => !rename && act.presetNext()}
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
  );
}
