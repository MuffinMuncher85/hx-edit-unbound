// The data the Floor look's Art packs tab and chip read. The host builds it (floor_send.packs_state),
// so every field it may leave out is optional. Only type declarations live here: the runtime modules
// below are concatenated into the library page's inline script, so they carry no type-only syntax
// beyond annotations on their own declarations.

export type SlotId = string | number;

export type MadeElement = HTMLElement & { disabled?: boolean };

export interface FloorSide {
  source?: string;
  read_at?: number | string | null;
  fresh?: boolean | null;
  why?: string | null;
  names?: string | null;
  store?: unknown;
  sent_at?: string | null;
  from_floor?: boolean;
  sent_read_at?: number | string | null;
}

export interface PcPack {
  state?: string;
  count?: number;
  date?: string | null;
  size?: number;
  done?: number;
  total?: number;
  error?: string;
}

export interface FloorPack {
  state?: string;
  stale?: boolean;
  have?: number | null;
  of?: number;
  older?: boolean;
  count?: number | null;
  showing?: boolean;
  new?: number;
}

export interface SetShort {
  floor: number | null;
  of: number;
  older?: boolean;
}

export interface MineState {
  state?: string;
  count?: number;
  why?: string;
  set_short?: boolean;
  needs_send?: SlotId[];
  slots?: SlotId[];
  links?: SlotId[];
}

export interface PackRow {
  id: string;
  kind?: string;
  group?: string;
  in_use?: boolean;
  count?: number;
  pc?: PcPack;
  floor?: FloorPack;
  mine?: MineState;
}

export interface ArtState {
  running?: boolean;
  variant?: string;
  phase?: string;
  done?: number;
  total?: number;
  error?: string | null;
}

export interface OverlayState {
  id?: string;
  variant?: string;
  count?: number | null;
}

export interface SendsState {
  overlay?: OverlayState | null;
  scenes?: number;
  captures?: number;
  minutes?: number;
}

export interface ConnectionLast {
  at?: number | string | null;
  why?: string | null;
  via?: string;
}

export interface FirmwareInfo {
  artPacks?: boolean | null;
  version?: string;
  names?: string;
}

export interface ConnectionState {
  tools?: boolean;
  live?: boolean;
  hx_edit?: boolean;
  usb?: boolean;
  can_read?: boolean;
  last?: ConnectionLast | null;
  firmware?: FirmwareInfo | null;
}

export interface HeadlineState {
  key: string;
  record?: boolean;
  variant?: string;
  message?: string;
  floor?: string | number;
  now?: string;
  slots?: SlotId[];
  scenes?: number;
  set?: SetShort | null;
  older?: boolean;
  of?: number;
  links?: SlotId[];
  source?: string;
  read_at?: number | string | null;
  fresh?: boolean | null;
}

export interface ChipState {
  key?: string;
  tone?: string;
  first?: boolean;
  slots?: SlotId[];
  scenes?: number;
  why?: string;
  set?: SetShort | null;
  links?: SlotId[];
  source?: string;
  from_floor?: boolean;
}

export interface FloorState {
  choice?: string;
  rows?: PackRow[];
  floor?: FloorSide;
  headline?: HeadlineState;
  chip?: ChipState | null;
  notes?: string[];
  can_send?: boolean;
  captures_ready?: boolean;
  restart?: boolean;
  sends?: SendsState;
  connection?: ConnectionState;
  art?: ArtState | null;
}

export interface ActionModel {
  do: string;
  label?: string;
  sub?: string;
  ghost?: boolean;
  disabled?: boolean;
  choice?: string;
  variant?: string;
}

export interface RestartNote {
  text: string;
  link: ActionModel;
}

export interface CardModel {
  calm?: boolean;
  title: string;
  line?: string;
  line2?: string;
  note?: string;
  restart?: RestartNote;
  primary?: ActionModel;
  quiet?: ActionModel;
  confirm?: boolean;
}

export interface ChoiceOption {
  id: string;
  label: string;
  on: boolean;
}

export interface ChoiceView {
  options: ChoiceOption[];
  hint: string;
}

export interface ViewStatus {
  tone: string;
  text: string;
  small?: string;
  warn?: string;
  bar?: number;
  action?: ActionModel;
  note?: string;
  link?: ActionModel;
}

export interface MineWords {
  small?: string;
  warn?: string;
  note?: string;
  link?: ActionModel;
  action?: ActionModel;
}

export interface FloorCellOptions {
  canSend?: boolean;
  capReady?: boolean;
}

export interface ViewRow {
  id: string;
  group: string;
  title: string;
  blurb: string;
  thumb: string;
  tag: string;
  pc: ViewStatus;
  floor: ViewStatus;
}

export interface SheetView {
  title: string;
  items: [string, string][];
}

export interface PacksView {
  card: CardModel;
  choice: ChoiceView;
  rows: ViewRow[];
  floorHead: string;
  foot: string;
  check: ActionModel;
  sheet: SheetView | null;
  busy: boolean;
}

export interface ArtLocal {
  confirm: boolean;
  applyAsk: boolean;
  sheet: boolean;
  changed: boolean;
  choice: string | null | undefined;
}

export interface ChipLocal {
  applyAsk?: boolean;
}

export interface ChipAction {
  do: string;
  label: string;
  ghost?: boolean;
  link?: boolean;
  disabled?: boolean;
}

export interface ChipView {
  tone: string;
  lead: string;
  rest: string;
  actions?: ChipAction[];
}

export type FloorSend = (doing: string, more?: Record<string, unknown>) => void;

export interface ArtPacksOptions {
  button?: string;
}

export interface FloorChipOptions {
  openPacks?: () => void;
}

export interface ArtPacksApi {
  el: HTMLElement;
  state: FloorState | null;
  set: (state: FloorState | null) => void;
  refresh: () => void;
}

export interface FloorChipApi {
  el: HTMLElement;
  state: FloorState | null;
  set: (state: FloorState | null) => void;
}
