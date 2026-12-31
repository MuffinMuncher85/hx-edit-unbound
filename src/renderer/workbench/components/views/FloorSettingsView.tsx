// Floor settings page: renders Floor-supplied groups and rows, changed-only filtering, read-only and unknown states,
// and one verified read-change-read control per writable row. Opening this view only reads.

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { changedOnly } from "../../../../domain/backend/firmware/settingsReading";
import type { SettingsChangeOutcome, SettingsGroup, SettingsRow } from "../../../../shared/types/floorSettings";
import { useWorkbenchRuntime } from "../../WorkbenchContext";
import { FloorSettingsService, floorSettingsView } from "../../services/FloorSettingsService";
import { FloorSettingsRecoveryHost, SettingsFileBar } from "./FloorSettingsRecoveryPanel";

/** A human word for each change outcome; an unknown result never claims that nothing was sent. */
function outcomeText(outcome: SettingsChangeOutcome): string {
  if (outcome.status === "confirmed") return "Changed. The Floor's read-back has the new value.";
  if (outcome.status === "unchanged") return "It already had that value. Nothing was sent.";
  if (outcome.status === "unknown") return outcome.reason ?? "The write may have reached the Floor. It was read again.";
  return "Nothing changed: " + (outcome.reason ?? "the Floor refused it.");
}

/** The display words for one row's value, without pretending an unknown or missing value is a default. */
function rowValue(row: SettingsRow): string {
  if (row.permission === "missing") return "— (not in the Floor's answer)";
  if (row.permission === "future") return `${String(row.rawValue)} (not a value we know)`;
  if (row.permission === "unknown") return `${String(row.rawValue)} (not a value we know)`;
  return row.displayValue;
}

/** Chooses the human label of a choice, with on/off for booleans. */
function choiceLabel(value: string | number | boolean): string {
  if (value === true) return "On";
  if (value === false) return "Off";
  return String(value);
}

/** Shows a default choice by its Floor label while keeping its raw value for comparisons. */
function defaultLabel(row: SettingsRow): string {
  const at = row.choices?.findIndex((choice) => choice === row.defaultValue) ?? -1;
  const label = at < 0 ? undefined : row.choiceLabels?.[at];
  const choice = at < 0 ? undefined : row.choices?.[at];
  if (label !== undefined) return label;
  return choice === undefined ? String(row.defaultValue) : choiceLabel(choice);
}

/** A select for a choice row; choosing sends the explicit new value with the shown old value. */
function ChoiceControl({
  row,
  service,
  pending,
}: {
  row: SettingsRow;
  service: FloorSettingsService;
  pending: boolean;
}) {
  if (!row.choices) return <span className="settings-readonly">{rowValue(row)}</span>;
  const index = row.choices.findIndex((choice) => choice === row.rawValue);
  return (
    <select
      aria-label={row.label}
      value={index < 0 ? "" : String(index)}
      disabled={pending}
      onChange={(event) => {
        const choice = row.choices?.[Number(event.target.value)];
        if (choice !== undefined) service.change(row, choice);
      }}
    >
      {index < 0 ? <option value="">Choose a value</option> : null}
      {row.choices.map((choice, at) => (
        <option key={at} value={String(at)}>
          {choiceLabel(row.choiceLabels?.[at] ?? choice)}
        </option>
      ))}
    </select>
  );
}

/** A number box for a range row; the value is sent once on blur, not for every keystroke. */
function NumberControl({
  row,
  service,
  pending,
}: {
  row: SettingsRow;
  service: FloorSettingsService;
  pending: boolean;
}) {
  return (
    <input
      key={String(row.rawValue)}
      type="number"
      aria-label={row.label}
      defaultValue={typeof row.rawValue === "number" ? String(row.rawValue) : ""}
      min={row.range?.min}
      max={row.range?.max}
      disabled={pending}
      onBlur={(event) => {
        const next = Number(event.target.value);
        if (Number.isFinite(next) && next !== row.rawValue) service.change(row, next);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
      }}
    />
  );
}

/** A verified control for a writable row; all edits carry the value shown when the page was drawn. */
function SettingControl({
  row,
  service,
  pending,
}: {
  row: SettingsRow;
  service: FloorSettingsService;
  pending: boolean;
}) {
  if (row.permission === "writable-choice" && row.choices)
    return <ChoiceControl row={row} service={service} pending={pending} />;
  if (row.permission === "writable-number") return <NumberControl row={row} service={service} pending={pending} />;
  return <span className="settings-readonly">{rowValue(row)}</span>;
}

/** Renders one row with its group, default marker, state message and control. */
function SettingRowView({
  row,
  outcome,
  service,
  pending,
}: {
  row: SettingsRow;
  outcome: SettingsChangeOutcome | null;
  service: FloorSettingsService;
  pending: boolean;
}) {
  const own = outcome?.settingId === row.identifier ? outcome : null;
  return (
    <div className={"settings-row" + (row.changed ? " changed" : "")}>
      <div className="settings-name">
        {row.changed ? <i className="settings-dot" title="Not the Floor's default" /> : null}
        <span>{row.label}</span>
        {row.defaultValue !== undefined ? <small> default: {defaultLabel(row)}</small> : null}
      </div>
      <SettingControl row={row} service={service} pending={pending} />
      {own ? <p className="settings-result">{outcomeText(own)}</p> : null}
    </div>
  );
}

/** Renders one page and its rows in the order supplied by the Floor. */
function SettingsPage({
  page,
  rows,
  outcome,
  service,
  pending,
}: {
  page: string;
  rows: readonly SettingsRow[];
  outcome: SettingsChangeOutcome | null;
  service: FloorSettingsService;
  pending: boolean;
}) {
  return (
    <div className="settings-page">
      <h6>{page}</h6>
      {rows.map((row) => (
        <SettingRowView key={row.identifier} row={row} outcome={outcome} service={service} pending={pending} />
      ))}
    </div>
  );
}

/** Renders all Floor-supplied groups and pages in their given order. */
function SettingsGroups({
  groups,
  outcome,
  service,
  pending,
}: {
  groups: readonly SettingsGroup[];
  outcome: SettingsChangeOutcome | null;
  service: FloorSettingsService;
  pending: boolean;
}) {
  return (
    <div className="settings-groups">
      {groups.map((group) => (
        <section key={group.title}>
          <h5>{group.title}</h5>
          {group.pages.map((page) => (
            <SettingsPage
              key={page}
              page={page}
              rows={group.rows.filter((row) => row.page === page)}
              outcome={outcome}
              service={service}
              pending={pending}
            />
          ))}
        </section>
      ))}
    </div>
  );
}

/** The header: read time, Changed only, Refresh and Close. */
function SettingsTitle({ reading }: { reading: ReturnType<typeof floorSettingsView.getSnapshot>["reading"] }) {
  return (
    <div>
      <h4>Floor settings</h4>
      <small>
        {reading?.status === "current"
          ? `Read from your Floor at ${reading.readAt}`
          : "No current Floor settings reading."}
      </small>
    </div>
  );
}

/** The header controls: Changed only, Refresh, and Close. */
function SettingsButtons({
  changed,
  setChanged,
  pending,
  refresh,
  onClose,
}: {
  changed: boolean;
  setChanged: (value: boolean) => void;
  pending: boolean;
  refresh: () => void;
  onClose: () => void;
}) {
  return (
    <>
      <label>
        <input type="checkbox" checked={changed} onChange={(event) => setChanged(event.target.checked)} />
        Changed only
      </label>
      <button className="btn" disabled={pending} onClick={refresh}>
        Refresh
      </button>
      <button className="btn" onClick={onClose}>
        Close
      </button>
    </>
  );
}

/** The header row combines the read time and the three settings actions. */
function SettingsHeader({
  reading,
  changed,
  setChanged,
  pending,
  refresh,
  onClose,
}: {
  reading: ReturnType<typeof floorSettingsView.getSnapshot>["reading"];
  changed: boolean;
  setChanged: (value: boolean) => void;
  pending: boolean;
  refresh: () => void;
  onClose: () => void;
}) {
  return (
    <header className="settings-head">
      <SettingsTitle reading={reading} />
      <span className="sp" />
      <SettingsButtons
        changed={changed}
        setChanged={setChanged}
        pending={pending}
        refresh={refresh}
        onClose={onClose}
      />
    </header>
  );
}

/** The modal's content: status text plus groups only for a current reading. */
function SettingsBody({
  snapshot,
  groups,
  changed,
  setChanged,
  service,
  onClose,
}: {
  snapshot: ReturnType<typeof floorSettingsView.getSnapshot>;
  groups: readonly SettingsGroup[];
  changed: boolean;
  setChanged: (value: boolean) => void;
  service: FloorSettingsService;
  onClose: () => void;
}) {
  const { reading, outcome, pending } = snapshot;
  return (
    <>
      <SettingsHeader
        reading={reading}
        changed={changed}
        setChanged={setChanged}
        pending={pending !== null}
        refresh={() => service.load()}
        onClose={onClose}
      />
      <SettingsNotice reading={reading} changed={changed} pending={pending} />
      <SettingsFileBar reading={reading} />
      {reading?.status === "current" ? (
        <SettingsGroups groups={groups} outcome={outcome} service={service} pending={pending !== null} />
      ) : null}
    </>
  );
}

/** The modal shell around the settings content. */
function SettingsDialog(props: Parameters<typeof SettingsBody>[0]) {
  return createPortal(
    <div className="modal settings-modal" role="dialog" aria-modal="true" aria-label="Floor settings">
      <div className="guard settings-guard">
        <SettingsBody {...props} />
      </div>
    </div>,
    document.body,
  );
}

/** Explains why no rows are shown without presenting an older reading as current. */
function SettingsNotice({
  reading,
  changed,
  pending,
}: {
  reading: ReturnType<typeof floorSettingsView.getSnapshot>["reading"];
  changed: boolean;
  pending: "read" | "change" | null;
}) {
  if (pending === "read") return <p className="settings-note">Reading the Floor's settings…</p>;
  if (reading && reading.status !== "current")
    return <p className="settings-note">{reading.reason ?? "The Floor's settings could not be read."}</p>;
  if (reading?.status === "current" && reading.groups.length === 0)
    return (
      <p className="settings-note">
        {changed ? "No settings differ from their defaults." : "This reading has no rows."}
      </p>
    );
  if (reading?.status === "current")
    return (
      <p className="settings-note">
        Grey values can only be changed on the Floor. Each change is read, written once and read back.
      </p>
    );
  return null;
}

/** The settings page: a full-width modal over the Workbench with explicit refresh and close. */
export default function FloorSettingsView({ onClose }: { onClose: () => void }) {
  const { ask } = useWorkbenchRuntime();
  const service = useMemo(() => new FloorSettingsService({ ask }), [ask]);
  const snapshot = useSyncExternalStore(
    floorSettingsView.subscribe,
    floorSettingsView.getSnapshot,
    floorSettingsView.getSnapshot,
  );
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    service.load();
  }, [service]);
  const reading = snapshot.reading;
  const groups = changed && reading ? changedOnly(reading.groups) : (reading?.groups ?? []);
  return (
    <>
      <SettingsDialog
        snapshot={snapshot}
        groups={groups}
        changed={changed}
        setChanged={setChanged}
        service={service}
        onClose={onClose}
      />
      <FloorSettingsRecoveryHost reading={reading} service={service} />
    </>
  );
}
