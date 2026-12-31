// Renders the model and capture picker for choosing blocks, captures, and IRs.

import type { CSSProperties } from "react";
import { useSyncExternalStore } from "react";
import FallbackImage from "../../../shared/components/FallbackImage";
import type { WorkbenchActions } from "../../WorkbenchFacade";
import type { InspectorPickerChoice, InspectorPickerModel } from "../../models";
import { firmwareOperationView } from "../../services/FirmwareOperationService";
import { namBlockPickerRows } from "../../services/NamBlockPickerService";

const SEARCH =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>';
const JACK =
  '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16h8"/><rect x="12" y="12" width="10" height="8" rx="2"/><path d="M22 14.5h4.5M22 17.5h4.5"/><path d="M4 16c0-6 4-9 9-9"/></svg>';
const SPLIT =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="width:42px;height:42px"><path d="M2 8h4l4-4h4M6 8l4 4h4"/></svg>';
const MIX =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="width:42px;height:42px"><path d="M14 8h-4L6 4H2M10 8l-4 4H2"/></svg>';
const SWAP =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13"/></svg>';
const POWER =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v6"/><path d="M4.5 4.2a5 5 0 1 0 7 0"/></svg>';
const TRASH =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 9h6.6l.7-9M6.7 7v4.5M9.3 7v4.5"/></svg>';

export interface BlockPictureView {
  isEnd?: boolean;
  isSplit?: boolean;
  isJoin?: boolean;
  isPlace?: boolean;
  pictures?: string[];
}

/** Implements the `BlockPicture` helper in the model capture picker module. */
export function BlockPicture({ view, className = "pic" }: { view: BlockPictureView; className?: string }) {
  if (view.isEnd)
    return (
      <div className={className + " io"} style={{ color: "#9aa1ae" }} dangerouslySetInnerHTML={{ __html: JACK }} />
    );
  if (view.isSplit) return <div className={className + " io"} dangerouslySetInnerHTML={{ __html: SPLIT }} />;
  if (view.isJoin) return <div className={className + " io"} dangerouslySetInnerHTML={{ __html: MIX }} />;
  if (view.isPlace) return <div className={className + " place"}>+</div>;
  return <FallbackImage className={className} urls={view.pictures} alt="" />;
}

interface SwapChoice {
  pics?: string[];
  name: string;
  full: boolean;
  share?: string;
  why?: string;
  blockDsp: number;
}

/** Implements the `SwapBox` helper in the model capture picker module. */
function SwapBox({
  choice,
  onReplace,
  shape = "card",
}: {
  choice?: SwapChoice | null;
  onReplace: () => void;
  shape?: "card" | "line";
}) {
  if (!choice) return null;
  return (
    <>
      <div className={shape === "card" ? "swapbox" : "swapline"}>
        <FallbackImage className="swappic" urls={choice.pics} small alt="" />
        <div>
          <small>Replace with</small>
          <b>{choice.name}</b>
          <span>
            {choice.full
              ? "Not enough room on DSP " + (choice.blockDsp + 1)
              : (choice.share ? choice.share + " of DSP " : "DSP ") + "this path"}
          </span>
        </div>
        {shape !== "card" ? (
          <button
            className="btn pri swapgo"
            disabled={choice.full}
            title={choice.full ? "It does not fit: " + choice.why : "Replace this block (Enter)"}
            onClick={onReplace}
          >
            Replace
          </button>
        ) : null}
      </div>
      {shape === "card" ? (
        <button
          className="btn pri swapgo"
          disabled={choice.full}
          title={choice.full ? "It does not fit: " + choice.why : "Replace this block (Enter)"}
          onClick={onReplace}
        >
          Replace
        </button>
      ) : null}
    </>
  );
}

interface PickerProps {
  picker: InspectorPickerModel | null;
  actions: WorkbenchActions;
}

/** Implements the `PickerCategories` helper in the model capture picker module. */
export function PickerCategories({
  picker,
  actions,
  className = "",
}: PickerProps & { className?: string; categoriesClass?: string }) {
  if (!picker) return null;
  const rows = (
    <>
      {picker.categories.map((category) => (
        <button
          key={category.name}
          className={className + (category.on ? " on" : "")}
          style={{ "--c": category.tint } as CSSProperties}
          onClick={() => actions.inspectorPickFilter({ category: category.name })}
        >
          <span className="led" />
          <span>{category.name}</span>
        </button>
      ))}
      <hr />
      <button
        className={className + (picker.captured ? " on" : "")}
        style={{ "--c": "176 112 224" } as CSSProperties}
        title="The NAM captures on the Floor"
        onClick={() => actions.inspectorPickFilter({ captures: true })}
      >
        <span className="led" />
        <span>NAM captures</span>
        <b className="num">{picker.captureCount}</b>
      </button>
      {picker.canRemove ? (
        <>
          <hr />
          <button
            className={className + " remove"}
            style={{ "--c": "90 96 108" } as CSSProperties}
            title="Remove this block. Undo puts it back."
            onClick={() => actions.inspectorRemove(picker.block && picker.block.block)}
          >
            <span className="led" />
            <span>Remove block</span>
          </button>
        </>
      ) : null}
    </>
  );
  if (className) return rows;
  return (
    <div className="pcats">
      <div>{rows}</div>
    </div>
  );
}

/** Implements the `PickerHead` helper in the model capture picker module. */
export function PickerHead({ picker, actions }: PickerProps) {
  if (!picker) return null;
  return (
    <>
      <div className="seg2">
        {picker.tabs.map((tab) => (
          <button
            key={tab.value || "all"}
            className={tab.on ? "on" : ""}
            onClick={() =>
              actions.inspectorPickFilter(
                tab.value === "" ? { kind: "" } : picker.captured ? { kind: tab.value } : { tab: tab.value },
              )
            }
          >
            <span>{tab.label}</span>
            <b className="num">{tab.count}</b>
          </button>
        ))}
      </div>
      <label className="search">
        <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: SEARCH }} />
        <input
          type="search"
          autoFocus
          placeholder={"Search " + picker.searchPlaceholder}
          spellCheck={false}
          autoComplete="off"
          value={picker.query}
          onChange={(event) => actions.inspectorPickFilter({ query: event.target.value })}
        />
      </label>
      <span
        className="room"
        title="What this block may cost: the DSP’s free room plus what this block costs now (the Floor’s own figures)."
      >
        Room on DSP {picker.block.block.dsp + 1}
        {!picker.block.isPlace ? " for this block" : ""}{" "}
        <b className="num">
          {picker.space ? Math.max(0, Math.round((100 * picker.space.left) / picker.space.budget)) + "%" : "—"}
        </b>
      </span>
      <NamBlockSummary />
    </>
  );
}

/** Lists the live NAM blocks and costs the current identify reply reported, or nothing before that reply. */
function NamBlockSummary() {
  const state = useSyncExternalStore(
    firmwareOperationView.subscribe,
    firmwareOperationView.capabilitySnapshot,
    firmwareOperationView.capabilitySnapshot,
  );
  const rows = namBlockPickerRows(state);
  if (rows.length === 0) return null;
  return (
    <span className="nam-blocks" title="NAM blocks reported by this Floor, with their DSP cost">
      {rows.map((row) => (
        <small key={row.symbol}>
          {row.name} · {row.load}
        </small>
      ))}
    </span>
  );
}

/** Implements the `ChoiceCard` helper in the model capture picker module. */
function ChoiceCard({ choice, actions }: { choice: InspectorPickerChoice; actions: WorkbenchActions }) {
  return (
    <button
      className={
        "mc" +
        (choice.inUse ? " on" : "") +
        (choice.full ? " full" : "") +
        (choice.unavailable ? " unavailable" : "") +
        (choice.selected ? " sel" : "")
      }
      style={{ "--c": choice.tintOf.join(" ") } as CSSProperties}
      title={choice.words}
      disabled={choice.unavailable}
      onClick={() => actions.inspectorPick(choice.item, "click")}
      onDoubleClick={() => actions.inspectorPick(choice.item, "double")}
    >
      <FallbackImage className="pic" urls={choice.pics} small loading="lazy" alt="" />
      <i className="num">{choice.mark}</i>
      <span>{choice.name}</span>
    </button>
  );
}

/** Implements the `PickerCards` helper in the model capture picker module. */
function PickerCards({ picker, actions }: PickerProps) {
  if (!picker) return null;
  return (
    <div className="cards">
      {picker.items.map((entry, index) =>
        "heading" in entry ? (
          <h6 key={"h" + index}>{entry.heading}</h6>
        ) : "note" in entry ? (
          <p key={"p" + index}>{entry.note}</p>
        ) : (
          <ChoiceCard key={entry.choice.key} choice={entry.choice} actions={actions} />
        ),
      )}
    </div>
  );
}

/** Implements the `PickerRows` helper in the model capture picker module. */
export function PickerRows({ picker, actions }: PickerProps) {
  if (!picker) return null;
  return (
    <>
      {picker.items.map((entry, index) =>
        "heading" in entry ? (
          <h6 key={"h" + index}>{entry.heading}</h6>
        ) : "note" in entry ? (
          <p key={"p" + index}>{entry.note}</p>
        ) : (
          <button
            key={entry.choice.key}
            className={
              "mrow" +
              (entry.choice.inUse ? " on" : "") +
              (entry.choice.full ? " full" : "") +
              (entry.choice.unavailable ? " unavailable" : "") +
              (entry.choice.selected ? " sel" : "")
            }
            disabled={entry.choice.unavailable}
            style={{ "--c": entry.choice.tintOf.join(" ") } as CSSProperties}
            title={entry.choice.words}
            onClick={() => actions.inspectorPick(entry.choice.item, "click")}
            onDoubleClick={() => actions.inspectorPick(entry.choice.item, "double")}
          >
            <FallbackImage urls={entry.choice.pics} small loading="lazy" alt="" />
            <span>{entry.choice.name}</span>
            <i className="num">{entry.choice.mark}</i>
          </button>
        ),
      )}
    </>
  );
}

/** Implements the `ModelCapturePicker` helper in the model capture picker module. */
export default function ModelCapturePicker({ picker, actions }: PickerProps) {
  if (!picker) return null;
  const block = picker.block;
  const lined = picker.lined;
  return (
    <>
      <div className="card">
        <BlockPicture view={block} />
        <div>
          <h4 style={{ margin: 0 }} title={block.name}>
            {block.name}
          </h4>
          <p>
            <span className={"led" + (block.enabled ? "" : " off")} />
            <span>{block.status}</span>
          </p>
        </div>
        {lined ? (
          <SwapBox
            choice={{ ...lined, blockDsp: block.block.dsp }}
            onReplace={() => actions.inspectorPick(lined.item, "double")}
          />
        ) : null}
        {!lined && picker.replaced ? (
          <div className="swapnote">
            <b>Replaced {picker.replaced.was}.</b>
            <span>Undo in the top bar puts it back.</span>
          </div>
        ) : null}
        <span className="hint">
          {lined
            ? "Click another model to line it up or replace it."
            : "Click a model to line it up here. Double-click it, or press Enter, to replace at once."}
        </span>
        <div className="btnrow">
          <button className="btn" title="Close the picker (Esc)" onClick={() => actions.inspectorClose()}>
            Close
          </button>
        </div>
      </div>
      <PickerCategories picker={picker} actions={actions} />
      <div className="pgrid">
        <div className="phead">
          <PickerHead picker={picker} actions={actions} />
        </div>
        <PickerCards picker={picker} actions={actions} />
      </div>
    </>
  );
}

export { JACK, SWAP, POWER, TRASH };
