// Renders parameter and snapshot controls for the selected block.

import { positions } from "../../../shared/controls/format";
import { useParamDrag } from "../../../shared/controls/useParamDrag";
import type { Block } from "../../../../shared/types/preset";
import type { InspectorAsk, InspectorCatalog, InspectorParam, InspectorState } from "../../models";

const ARC_FROM = -225,
  ARC_TO = 45,
  RING = 38;
/** Implements the `arc` helper in the block controls module. */
const arc = (from: number, to: number): string => {
  /** Implements the `pt` helper in the block controls module. */
  const pt = (deg: number): [number, number] => [
    46 + RING * Math.cos((deg * Math.PI) / 180),
    46 + RING * Math.sin((deg * Math.PI) / 180),
  ];
  const [x0, y0] = pt(from),
    [x1, y1] = pt(to);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${RING} ${RING} 0 ${to - from > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

/** Implements the `choicesOf` helper in the block controls module. */
export function choicesOf(
  catalog: InspectorCatalog | null,
  state: InspectorState | null,
  block: Block | null,
  p: InspectorParam,
): Array<[number, string]> {
  if (p.id === "Index" && block && /^HD2_ImpulseResponse/.test(block.model || "")) {
    const list: Array<[number, string]> = (state?.irs || []).map((ir): [number, string] => [
      ir.slot,
      ir.slot + ": " + ir.name,
    ]);
    const now = block.slot;
    if (now !== undefined && Number.isInteger(now) && !list.some(([slot]) => slot === now))
      list.unshift([now, now + ": (not in the list)"]);
    return list;
  }
  const low = typeof p.min === "number" ? p.min : 0;
  return (positions(catalog, p) || []).map((name, index): [number, string] => [low + index, name]);
}
/** Checks whether the value is a list param. */
export const isListParam = (catalog: InspectorCatalog | null, block: Block | null, p: InspectorParam): boolean =>
  (p.id === "Index" && block && /^HD2_ImpulseResponse/.test(block.model || "")) ||
  (p.kind !== "switch" && !p.sync && (positions(catalog, p) || []).length > 2);

interface ControlProps {
  p: InspectorParam;
  block: Block;
  catalog: InspectorCatalog | null;
  state: InspectorState | null;
  ask: InspectorAsk;
}

/** Implements the `Dial` helper in the block controls module. */
const Dial = ({ p, block, catalog, state, ask }: ControlProps) => {
  const drag = useParamDrag({ catalog, state, ask, param: p, block });
  const value = drag.value;
  if (p.kind === "switch") {
    const up = value === true || (typeof value === "number" && value === p.max);
    return (
      <div className="sw" data-id={p.id} ref={drag.ref}>
        <button className={"lever" + (up ? " up" : "")} role="switch" aria-checked={up} aria-label={p.name} />
        <div className="val">{drag.text}</div>
        <div className="nm">{p.name}</div>
      </div>
    );
  }
  if (isListParam(catalog, block, p)) {
    const options = choicesOf(catalog, state, block, p);
    return (
      <div className="knob listc" data-id={p.id}>
        <select
          aria-label={p.name}
          value={typeof value === "number" ? String(Math.round(value)) : ""}
          onChange={(event) => drag.tools.setValue(block, p.id, Number(event.target.value), "single")}
        >
          {options.map(([number, name]) => (
            <option key={number} value={String(number)}>
              {name}
            </option>
          ))}
        </select>
        <div className="nm">{p.name}</div>
      </div>
    );
  }
  const t = Math.min(1, Math.max(0, drag.position || 0));
  const angle = ARC_FROM + 270 * t;
  /** Implements the `at` helper in the block controls module. */
  const at = (r: number): [number, number] => [
    46 + r * Math.cos((angle * Math.PI) / 180),
    46 + r * Math.sin((angle * Math.PI) / 180),
  ];
  const [px, py] = at(22),
    [qx, qy] = at(10);
  return (
    <div className="knob" data-id={p.id} ref={drag.ref}>
      <div className="dial" tabIndex={0} role="slider" aria-label={p.name} aria-valuetext={drag.text}>
        <svg viewBox="0 0 92 92">
          <path d={arc(ARC_FROM, ARC_TO)} fill="none" stroke="#2a2e38" strokeWidth="5" strokeLinecap="round" />
          <path
            className="fill"
            fill="none"
            stroke="rgb(var(--c))"
            strokeWidth="5"
            strokeLinecap="round"
            d={t > 0.004 ? arc(ARC_FROM, angle) : ""}
          />
          <circle cx="46" cy="46" r="28" fill="url(#kg)" stroke="#0a0b0d" strokeWidth="2" />
          <path
            className="hand"
            stroke="#f2f3f6"
            strokeWidth="3.2"
            strokeLinecap="round"
            d={`M${qx.toFixed(2)} ${qy.toFixed(2)}L${px.toFixed(2)} ${py.toFixed(2)}`}
          />
        </svg>
      </div>
      <div className="val num">{drag.text}</div>
      <div className="nm">{p.name}</div>
      {p.sync ? <button className={"sync" + (drag.synced ? " on" : "")}>Sync</button> : null}
    </div>
  );
};

/** Implements the `ParamSlider` helper in the block controls module. */
export function ParamSlider({
  p,
  block,
  catalog,
  state,
  ask,
  snapshot = false,
}: ControlProps & { snapshot?: boolean }) {
  const drag = useParamDrag({ catalog, state, ask, param: p, block });
  const label = (
    <label>
      {p.name}
      {snapshot ? (
        <i className="snapmark" title="Snapshots change this (Snapshot values)">
          S
        </i>
      ) : null}
    </label>
  );
  if (p.kind === "switch") {
    const up = drag.value === true || (typeof drag.value === "number" && drag.value === p.max);
    return (
      <div className="srow" data-id={p.id} ref={drag.ref}>
        {label}
        <div>
          <button className={"lever" + (up ? " up" : "")} role="switch" aria-checked={up} aria-label={p.name} />
        </div>
        <output className="val">{drag.text}</output>
      </div>
    );
  }
  if (isListParam(catalog, block, p)) {
    const options = choicesOf(catalog, state, block, p);
    return (
      <div className="srow listc" data-id={p.id}>
        {label}
        <div style={{ gridColumn: "2 / -1" }}>
          <select
            className="pick"
            aria-label={p.name}
            value={typeof drag.value === "number" ? String(Math.round(drag.value)) : ""}
            onChange={(event) => drag.tools.setValue(block, p.id, Number(event.target.value), "single")}
          >
            {options.map(([number, name]) => (
              <option key={number} value={String(number)}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>
    );
  }
  const t = Math.min(1, Math.max(0, drag.position || 0));
  return (
    <div className={"srow" + (p.sync ? " syncs" : "")} data-id={p.id} ref={drag.ref}>
      {label}
      <div className="track" tabIndex={0} role="slider" aria-label={p.name} aria-valuetext={drag.text}>
        <i style={{ width: (100 * t).toFixed(2) + "%" }} />
        <u style={{ left: (100 * t).toFixed(2) + "%" }} />
      </div>
      <div className="tail">
        {p.sync ? (
          <button
            className={"sync" + (drag.synced ? " on" : "")}
            title="Follow the tempo: the slider then sets the note"
          >
            Sync
          </button>
        ) : null}
        <output className="val num">{drag.text}</output>
      </div>
    </div>
  );
}

interface BlockControlsProps {
  params?: InspectorParam[];
  block: Block;
  catalog: InspectorCatalog | null;
  state: InspectorState | null;
  ask: InspectorAsk;
  slider?: boolean;
}

/** Implements the `BlockControls` helper in the block controls module. */
export default function BlockControls({ params = [], block, catalog, state, ask, slider = false }: BlockControlsProps) {
  return (
    <div className={slider ? "sliders" : "knobs" + (params.length > 9 ? " s" : "")}>
      {params.length ? (
        params.map((param) =>
          slider ? (
            <ParamSlider key={param.id} p={param} block={block} catalog={catalog} state={state} ask={ask} />
          ) : (
            <Dial key={param.id} p={param} block={block} catalog={catalog} state={state} ask={ask} />
          ),
        )
      ) : (
        <div className="empty" style={{ gridColumn: "1 / -1", padding: 18 }}>
          {slider ? "This block has no controls." : "This block has no controls."}
        </div>
      )}
    </div>
  );
}
