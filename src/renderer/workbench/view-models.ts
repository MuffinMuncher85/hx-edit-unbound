// View models published by the Workbench facade for the large work-area views.


export interface PresetGridTab {
  index: number;
  label: string;
  title?: string;
  on?: boolean;
  loaded?: boolean;
}

export interface PresetGridStrip {
  lookedAtName: string;
  loadedName: string;
  loadedSetlistName: string;
  backLabel: string;
  backIndex: number;
}

export interface PresetGridCard {
  number: number;
  number3: string;
  name: string;
  blank?: boolean;
  on?: boolean;
  hit?: boolean;
  dim?: boolean;
  title?: string;
  pinned?: boolean;
  pinTitle?: string;
}

export interface PresetGridBlock {
  id: string;
  dsp: number;
  off?: boolean;
  on?: boolean;
  target?: boolean;
  tint: number[];
  title: string;
  images: string[];
}

export interface PresetGridPath {
  dsp: number;
  blocks: PresetGridBlock[];
}

export interface PresetGridMeter {
  share: number | null;
  width: number;
}

export interface PresetGridSnapshot {
  index: number;
  name: string;
  on?: boolean;
}

export interface PresetGridPreset {
  setlistName?: string;
  number: string | number;
  name: string;
  changed?: boolean;
  paths: PresetGridPath[];
  meters: PresetGridMeter[];
  snapshots: PresetGridSnapshot[];
  pinned?: boolean;
  pinIcon: string;
}

export interface PresetGridModel {
  mainClass: string;
  tabsHidden: boolean;
  tabs: PresetGridTab[];
  setnameHidden: boolean;
  setname: string;
  query: string;
  hideBlank: boolean;
  countText: string;
  strip: PresetGridStrip | null;
  banks: PresetGridCard[][];
  starIcon: string;
  preset: PresetGridPreset | null;
}

export interface ToneStatus {
  running?: boolean;
  done?: boolean;
  error?: string;
  text?: string;
  identity?: string;
  model_name?: string;
  tone_name?: string;
  model_id?: number | string;
  [key: string]: unknown;
}

export interface ToneProfile {
  id: number;
  name: string;
}

export interface ToneListItem {
  name: string;
  sub?: string;
  state?: string;
  tag?: string;
  iconUrls?: string[];
}

export interface ToneGroup {
  title: string;
  items: ToneListItem[];
}

export interface ToneChoice {
  dsp: number;
  id: string;
  on?: boolean;
  enabled?: boolean;
  pedal?: boolean;
  title?: string;
  pictures?: string[];
  name: string;
  path?: string;
}

export interface TonePlaying {
  iconUrls?: string[];
  name: string;
  where?: string;
  kept?: boolean;
}

export interface ToneTrayModel {
  tone?: { profiles: ToneProfile[]; profile?: number | null; title?: string } | null;
  playing?: TonePlaying | null;
  noChoiceNote?: string;
  ask?: boolean;
  choices: ToneChoice[];
  target?: unknown;
  trial?: unknown;
  freeSlots: number[];
  freeFirst?: number | string;
  said?: string;
  busy?: boolean;
  replace: Array<[number, string]>;
  canRetry?: boolean;
  offerPreview?: boolean;
  offerPage?: boolean;
  groups: ToneGroup[];
  emptyText?: string;
  text?: string;
  floorFree: number;
}

export interface LookOp {
  kind: string;
  [key: string]: unknown;
  scope?: string;
  name?: string | null;
  category?: string;
  id?: string | null;
  key?: string;
}

export interface LookToken {
  b?: string;
  t?: string;
}

export interface LookAction {
  label: string;
  primary?: boolean;
  title?: string;
  op: LookOp;
}

export interface LookKindItem {
  key: string;
  on?: boolean;
  title?: string;
  label: string;
  changed?: boolean;
}

export interface LookPartItem {
  id: string;
  changed?: boolean;
  background?: string;
  urls?: string[];
  words: string;
  now: string;
}

export interface LookSceneCell {
  name: string | null;
  current?: boolean;
  title?: string;
  thumb?: string;
  label: string;
  marked?: boolean;
  mark?: string;
}

export interface LookPictureCell {
  id: string;
  on?: boolean;
  name?: string;
  urls: string[];
}

export interface LookGridScenes {
  type: 'scenes';
  scope: string;
  key?: string;
  category?: string;
  cells: LookSceneCell[];
}

export interface LookGridPictures {
  type: 'pictures';
  query: string;
  cells: LookPictureCell[];
  empty?: boolean;
}

export type LookWhat =
  | { type: 'kinds'; items: LookKindItem[] }
  | { type: 'preset'; whole?: boolean; background?: string; label: string }
  | { type: 'parts'; items: LookPartItem[] };

export interface LookViewModel {
  scope: string;
  scopes: string[];
  packsDot?: boolean;
  topActions: LookAction[];
  floor: unknown;
  say: LookToken[];
  adoptName?: string | null;
  what: LookWhat | null;
  part: string;
  grid: LookGridScenes | LookGridPictures | null;
  foot: { text: string; action?: { op: LookOp; label: string } };
  stage: { background: string; pictureUrls: string[]; title: string; sub: string };
  capturePictures: { count: number; items: Array<{ slot: number; urls: string[]; name: string }> };
}

export interface LevelsOption {
  value: string;
  label: string;
}

export interface LevelsGuitar {
  id: string;
  name: string;
}

export interface LevelsAxisTick {
  target?: boolean;
  left: number;
  text: string;
}

export interface LevelsBar {
  left: number;
  width: number;
}

export interface LevelsRow {
  key: string;
  offsetText: string;
  offset?: unknown;
  offsetDisabled?: boolean;
  kind: string;
  off?: boolean;
  labelTitle?: string;
  labelMain: string;
  labelSmall?: string;
  trackTitle?: string;
  bar?: LevelsBar | null;
  nowLeft: number | null;
  afterLeft: number | null;
  measured: string;
  changeTitle?: string;
  changeText?: string;
  changeSmall?: string;
}

export interface LevelsGroup {
  number: number;
  skipped?: boolean;
  numText: string;
  name: string;
  current?: boolean;
  lastLeveledText?: string;
  snapshotCount: number;
  canSkip?: boolean;
  skipLabel: string;
  rows: LevelsRow[];
  notScanned?: string;
}

export interface LevelsViewModel {
  full: boolean;
  waiting?: string;
  scope: string;
  rangeHidden: boolean;
  rangeFrom: string | number;
  rangeTo: string | number;
  setlistLabel: string;
  snapshots: string;
  running: boolean;
  signal: string;
  guitars: LevelsGuitar[];
  namAvailable: boolean;
  recordPrimary?: boolean;
  recordHidden?: boolean;
  recordDisabled?: boolean;
  recordLabel: string;
  removeVisible?: boolean;
  removeDisabled?: boolean;
  targetValue: string;
  targetOptions: LevelsOption[];
  customVisible: boolean;
  custom: string | number | null;
  metric: string;
  groups: LevelsGroup[];
  scanDisabled?: boolean;
  scanTitle?: string;
  scanLabel: string;
  cancelVisible?: boolean;
  progress: { hint?: boolean; text: string; fraction: number | null };
  axis: { title: string; ticks: LevelsAxisTick[]; targetLeft: number | null };
  empty?: boolean;
  emptyTitle?: string;
  levelsWhat?: string;
  emptyText?: string;
  message: string;
  undoDisabled?: boolean;
  undoLabel: string;
  applyDisabled?: boolean;
  applyTitle?: string;
  applyLabel: string;
}
