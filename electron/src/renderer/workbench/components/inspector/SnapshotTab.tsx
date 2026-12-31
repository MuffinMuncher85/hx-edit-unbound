// Renders snapshot values, controller assignments, and snapshot editing controls.

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ownValueAt, positions, shown, turn } from "../../../shared/controls/format";
import type { Block } from "../../../../shared/types/preset";
import SnapshotAmpsPanel from "./SnapshotAmpsPanel";
import VersionChangeNotice from "../VersionChangeNotice";
import type {
  InspectorAsk,
  InspectorAssignControl,
  InspectorCatalog,
  InspectorParam,
  InspectorState,
} from "../../models";

const CONTROLLERS: Record<number, string> = {
  0: "None",
  1: "EXP Pedal 1",
  2: "EXP Pedal 2",
  3: "EXP Pedal 3",
  4: "Variax Volume",
  5: "Variax Tone",
  ...Object.fromEntries([1, 2, 3, 4, 5, 7, 8, 9, 10, 11].map((n): [number, string] => [n + 5, "Footswitch " + n])),
  18: "MIDI CC",
  19: "Snapshots",
};
/** Returns the controller name. */
const controllerName = (code: number | undefined): string =>
  (code !== undefined ? CONTROLLERS[code] : undefined) || "controller " + code;
/** Implements the `assigned` helper in the snapshot tab module. */
const assigned = (c: InspectorAssignControl): boolean => c.controller !== undefined && c.controller !== 0;
/** Returns the tree text. */
function treeText(value: unknown): string {
  if (value && typeof value === "object" && "unsupportedType" in value)
    return "(kind " + String(value.unsupportedType) + ")";
  if (typeof value === "number") return Number.isInteger(value) ? String(value) : value.toFixed(2);
  return value === undefined ? "" : String(value);
}

interface SnapshotTabProps {
  block: Block | null;
  params?: InspectorParam[];
  catalog: InspectorCatalog | null;
  state: InspectorState | null;
  ask: InspectorAsk;
}

/** Implements the `SnapshotTab` helper in the snapshot tab module. */
export default function SnapshotTab({ block, params = [], catalog, state, ask }: SnapshotTabProps) {
  const held = useRef(new Map<string, unknown>());
  const [, redraw] = useState(0);
  const blockKey = block ? block.dsp + ":" + block.id : "";
  useEffect(() => {
    held.current.clear();
    redraw((value) => value + 1);
  }, [blockKey]);
  if (!block || !state) return null;
  const a = state.assign;
  if (!a)
    return (
      <div className="tabview">
        <div className="empty">Reading what HX Edit keeps for this block…</div>
      </div>
    );
  const names = (state.snapshots || []).slice(0, 8),
    count = Math.max(1, names.length);
  /** Implements the `keyOf` helper in the snapshot tab module. */
  const keyOf = (snapshot: number, key: string): string => block.dsp + ":" + block.id + ":" + snapshot + ":" + key;
  /** Implements the `change` helper in the snapshot tab module. */
  const change = (snapshot: number, key: string, value: unknown): void => {
    held.current.set(keyOf(snapshot, key), value);
    ask("snapValue", { dsp: block.dsp, id: block.id, snapshot, key, value });
    redraw((value) => value + 1);
  };
  /** Implements the `recorded` helper in the snapshot tab module. */
  const recorded = (snapshot: number, key: string, tree: unknown): unknown => {
    if (snapshot === state.snapshot) {
      held.current.delete(keyOf(snapshot, key));
      return tree;
    }
    const mine = held.current.get(keyOf(snapshot, key));
    if (mine === undefined) return tree;
    const same = typeof mine === "number" && typeof tree === "number" ? Math.abs(mine - tree) < 1e-4 : mine === tree;
    if (same) {
      held.current.delete(keyOf(snapshot, key));
      return tree;
    }
    return mine;
  };
  /** Implements the `movedBy` helper in the snapshot tab module. */
  const movedBy = (p: InspectorParam): boolean => {
    const control: InspectorAssignControl = a.controls[p.id] || {};
    return control.controller === 19;
  };
  const changing = params.filter(movedBy),
    fixed = params.filter((p) => !movedBy(p));
  return (
    <div className="tabview">
      <VersionChangeNotice />
      <SnapshotAmpsPanel block={block} params={params} state={state} ask={ask} />
      <div className="sgrid" style={{ gridTemplateColumns: `130px repeat(${count}, minmax(0, 1fr))` }}>
        <div className="hd">This block</div>
        {Array.from({ length: count }, (_, snapshot) => (
          <div
            key={snapshot}
            className={"hd pickable" + (snapshot === state.snapshot ? " cur" : "")}
            title={
              snapshot !== state.snapshot ? "Switch to " + (names[snapshot] || "snapshot " + (snapshot + 1)) : undefined
            }
            onClick={snapshot !== state.snapshot ? () => ask("snapshot", snapshot) : undefined}
          >
            <span>Snapshot {snapshot + 1}</span>
            <b>{names[snapshot] || ""}</b>
          </div>
        ))}
        <div className="name">On / off</div>
        {Array.from({ length: count }, (_, snapshot) => {
          const tree = a.snapshots[snapshot]?.on;
          const on =
            snapshot === state.snapshot
              ? (recorded(snapshot, "@enabled", tree), block.enabled)
              : recorded(snapshot, "@enabled", tree);
          const bypass = !!(block.model && catalog?.models?.[block.model]?.bypass);
          return (
            <div key={snapshot} className={snapshot === state.snapshot ? "cur" : ""}>
              {typeof on === "boolean" && bypass ? (
                <button
                  className={"dotb" + (on ? " on" : "")}
                  title={
                    (on ? "On" : "Off") +
                    " in " +
                    (names[snapshot] || "snapshot " + (snapshot + 1)) +
                    ": click to turn it " +
                    (on ? "off" : "on")
                  }
                  onClick={() => change(snapshot, "@enabled", !on)}
                />
              ) : on === undefined ? (
                "—"
              ) : on === true ? (
                "on"
              ) : on === false ? (
                "off"
              ) : (
                treeText(on)
              )}
            </div>
          );
        })}
        {fixed.flatMap((p) => {
          const c: InspectorAssignControl = a.controls[p.id] || {};
          return [
            <div key={p.id + ":name"} className="name fixed">
              {p.name}
            </div>,
            <div key={p.id + ":line"} className="fixedline" style={{ gridColumn: `2 / span ${count}` }}>
              <span className="same">{shown(catalog, p, (state.values || {})[p.id])} in every snapshot</span>
              {assigned(c) ? (
                <span className="same">· {controllerName(c.controller)} moves it</span>
              ) : (
                <button
                  className="cellb"
                  title={"Gives " + p.name + " its own value in each snapshot (sets its controller to Snapshots)"}
                  onClick={() =>
                    ask("assign", { dsp: block.dsp, id: block.id, field: "controller", key: p.id, value: 19 })
                  }
                >
                  Let snapshots change it
                </button>
              )}
            </div>,
          ];
        })}
        {changing.flatMap((p) => {
          const namesOf = positions(catalog, p),
            low = typeof p.min === "number" ? p.min : 0;
          const row = [
            <div key={p.id + ":name"} className="name moved">
              {p.name}
            </div>,
          ];
          for (let snapshot = 0; snapshot < count; snapshot++) {
            const tree = a.snapshots[snapshot]?.values[p.id];
            const value =
              snapshot === state.snapshot
                ? (recorded(snapshot, p.id, tree), (state.values || {})[p.id])
                : recorded(snapshot, p.id, tree);
            let cell: ReactNode;
            if (typeof value === "boolean") {
              cell = (
                <button className="cellb" onClick={() => change(snapshot, p.id, !value)}>
                  {shown(catalog, p, value)}
                </button>
              );
            } else if (typeof value === "number" && namesOf) {
              cell = (
                <select
                  className="pick"
                  value={Math.round(value)}
                  onChange={(event) => change(snapshot, p.id, Number(event.target.value))}
                >
                  {namesOf.map((name, index) => (
                    <option key={index} value={low + index}>
                      {name}
                    </option>
                  ))}
                </select>
              );
            } else if (typeof value === "number") {
              cell = (
                <SnapSlider p={p} value={value} catalog={catalog} onCommit={(next) => change(snapshot, p.id, next)} />
              );
            } else
              cell =
                value === undefined
                  ? "—"
                  : typeof value === "number" || typeof value === "boolean"
                    ? shown(catalog, p, value)
                    : treeText(value);
            row.push(
              <div key={snapshot} className={"num" + (snapshot === state.snapshot ? " cur" : "")}>
                {cell}
              </div>,
            );
          }
          return row;
        })}
      </div>
      <p className="tabnote">
        {changing.length
          ? "Change a value in any snapshot without leaving the one that is on: that snapshot comes on for a moment while HX Edit takes it. Greyed controls are the same in every snapshot."
          : "No control of this block changes per snapshot yet: “Let snapshots change it” gives one its own value in each snapshot."}
      </p>
    </div>
  );
}

/** Implements the `SnapSlider` helper in the snapshot tab module. */
function SnapSlider({
  p,
  value,
  catalog,
  onCommit,
}: {
  p: InspectorParam;
  value: number;
  catalog: InspectorCatalog | null;
  onCommit: (next: number) => void;
}) {
  const [text, setText] = useState(shown(catalog, p, value));
  useEffect(() => setText(shown(catalog, p, value)), [catalog, p, value]);
  return (
    <>
      <input
        type="range"
        className="range"
        min="0"
        max="1"
        step="0.005"
        value={turn(p, value)}
        onInput={(event) => setText(shown(catalog, p, ownValueAt(p, Number(event.currentTarget.value))))}
        onChange={(event) => onCommit(ownValueAt(p, Number(event.target.value)))}
      />
      <span>{text}</span>
    </>
  );
}
