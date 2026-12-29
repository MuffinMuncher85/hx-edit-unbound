// The Levels view's shared controls: segmented pickers, offset steppers, the axis, progress and row tracks.

import { useEffect, useState } from "react";
import type { WorkbenchActions } from "../../WorkbenchFacade";
import type { LevelsOption, LevelsRow, LevelsViewModel } from "../../view-models";

/** Implements the `LevelsSeg` helper in the levels controls module. */
export function LevelsSeg({
  options,
  value,
  onChange,
  disabled,
  title,
}: {
  options: LevelsOption[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <div className="seg2" title={title}>
      {options.map((option) => (
        <button
          key={option.value}
          className={option.value === value ? "on" : ""}
          disabled={disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Implements the `LevelsOffsetStepper` helper in the levels controls module. */
export function LevelsOffsetStepper({ row, act }: { row: LevelsRow; act: Partial<WorkbenchActions> }) {
  const [text, setText] = useState(row.offsetText);
  useEffect(() => setText(row.offsetText), [row.offsetText]);
  return (
    <span
      className={"stepper" + (row.offset ? " set" : "")}
      title="Offset: louder or quieter than the target on purpose (a lead: +3). Remembered for the next scans of this preset; Undo does not change it."
    >
      <button disabled={row.offsetDisabled} onClick={() => act.levelOffsetStep?.(row.key, -0.5)}>
        −
      </button>
      <input
        value={text}
        placeholder="0"
        maxLength={5}
        aria-label="Offset in dB"
        disabled={row.offsetDisabled}
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          const value = parseFloat(String(text).replace(",", ".").replace("−", "-"));
          act.levelOffset?.(row.key, Number.isFinite(value) ? value : 0);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
      <button disabled={row.offsetDisabled} onClick={() => act.levelOffsetStep?.(row.key, 0.5)}>
        +
      </button>
    </span>
  );
}

/** Implements the `LevelsProgress` helper in the levels controls module. */
export function LevelsProgress({ progress }: { progress: LevelsViewModel["progress"] }) {
  return (
    <span className="lvprog">
      <span className={progress.hint ? "note2" : ""}>{progress.text}</span>
      {progress.fraction !== null && progress.fraction !== undefined ? (
        <u>
          <i style={{ width: progress.fraction + "%" }} />
        </u>
      ) : null}
    </span>
  );
}

/** Implements the `LevelsAxis` helper in the levels controls module. */
export function LevelsAxis({ axis, half }: { axis: LevelsViewModel["axis"]; half: boolean }) {
  return (
    <div className="lax">
      <span>{axis.title}</span>
      <div className="tr">
        {axis.ticks.map((tick, index) => (
          <span key={index} className={(tick.target ? "tgt " : "") + "num"} style={{ left: tick.left + "%" }}>
            {tick.text}
          </span>
        ))}
      </div>
      <span style={{ textAlign: "right" }}>Measured</span>
      <span>Change → output Level</span>
      {!half ? <span>Offset</span> : null}
    </div>
  );
}

/** Implements the `LevelsRowTrack` helper in the levels controls module. */
export function LevelsRowTrack({ row, axis }: { row: LevelsRow; axis: LevelsViewModel["axis"] }) {
  return (
    <div className="tr" title={row.trackTitle || undefined}>
      {[0, 25, 50, 75, 100].map((left) => (
        <i key={left} className="gl" style={{ left: left + "%" }} />
      ))}
      {axis.targetLeft !== null ? <i className="tl" style={{ left: axis.targetLeft + "%" }} /> : null}
      {row.bar ? <i className="bar3" style={{ left: row.bar.left + "%", width: row.bar.width + "%" }} /> : null}
      {row.nowLeft !== null ? <i className="d0" style={{ left: row.nowLeft + "%" }} /> : null}
      {row.afterLeft !== null ? <i className="d1" style={{ left: row.afterLeft + "%" }} /> : null}
    </div>
  );
}
