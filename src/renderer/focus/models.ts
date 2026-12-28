// Focus mode's typed state and look view model.

import type { Catalog, CatalogModel } from '../../shared/types/catalog';
import type { Block } from '../../shared/types/preset';
import type { ParamShape } from '../shared/controls/useParamDrag';

export interface FocusModel extends CatalogModel {
  name?: string;
  category?: string;
  key?: string;
  tint?: number[];
  pictures?: string[];
  scene?: string | null;
  params?: ParamShape[];
  picture?: string | null;
  bypass?: boolean;
}

export interface FocusScene {
  name?: string;
  pictures?: string[];
  small?: { picture?: string };
  w?: number;
  h?: number;
  zoom?: number;
  focus?: [number, number];
  gain?: number | string;
}

export interface FocusCatalogFolder {
  name: string;
  models: string[];
}

export interface FocusCatalogList {
  name: string;
  tint: number[];
  folders: FocusCatalogFolder[];
}

export interface FocusPicture {
  name?: string;
  group?: string;
  urls?: string[];
}

export interface FocusCatalog extends Catalog {
  models?: Record<string, FocusModel>;
  scenes?: Record<string, FocusScene>;
  captures?: { pictures?: string[] };
  lists?: FocusCatalogList[];
  pictures?: Record<string, FocusPicture>;
}

export interface FocusDspItem {
  used?: number;
  budget?: number;
  level?: string | null;
}

export interface FocusCapture {
  slot?: number;
  name?: string;
  icon?: string;
  gear?: string;
}

export interface FocusNamKind {
  name: string;
  gears: string[];
}

export interface FocusPresetState {
  preset?: { setlist: number; number: number; name?: string } | null;
  blocks: Block[];
  selected?: { dsp: number; id: string } | null;
  captures?: FocusCapture[];
  snapshots?: string[];
  snapshot?: number;
  presets?: string[];
  undo?: unknown;
  values?: Record<string, unknown>;
  assign?: Record<string, unknown>;
  topology?: unknown[];
  [key: string]: unknown;
}

export interface FocusLookBlock {
  scene?: string;
  picture?: string;
}

export interface FocusPresetLook {
  name?: string;
  scene?: string;
  blocks?: Record<string, FocusLookBlock>;
}

export interface FocusLookState {
  presets?: Record<string, FocusPresetLook>;
  categories?: Array<[string, string]>;
  assign?: { default?: string; category?: Record<string, string> };
  factory?: { default?: string; category?: Record<string, string> };
}

export interface FocusLook {
  model(block: Block): FocusModel;
  isNam(block: Block): boolean;
  namKinds(): FocusNamKind[];
  namKind(taken: { gear?: string } | null | undefined): string;
  kindOf(block: Block): string | undefined;
  capture(block: Block): FocusCapture | null;
  ownPictures(block: Block): string[];
  presetKey(): string | null;
  keptLook(): FocusPresetLook | null;
  presetLook(): FocusPresetLook | null;
  blockKey(block: Block): string;
  ownLook(block: Block): FocusLookBlock;
  usable(name: string | null | undefined): string | null;
  defaultScene(block: Block): string | null | undefined;
  sceneOf(block: Block): { name: string | null | undefined; from: string };
  givenPicture(block: Block): string | null;
  ownPictureId(block: Block): string | null;
  pictures(block: Block): string[];
  ordered(): Block[][];
  current(): Block | null;
  controlsOf(block: Block): ParamShape[];
  sceneThumb(name: string | null | undefined): string;
  presetRef(): { setlist: number; number: number };
  presetTitle(): string;
  defaultScenes(): Array<[string, string]>;
}

export interface FocusUiState {
  catalog: FocusCatalog | null;
  state: FocusPresetState | null;
  dsp: FocusDspItem[] | null;
  look: FocusLookState | null;
  floor: Record<string, unknown> | null;
  picking: string | null;
  pickedKind: string;
  pickerQuery: string;
  lookOpen: boolean;
  lookTab: string;
  lookPart: string;
  lookKind: string | null;
  lookFind: string;
  floorPreview: boolean;
  visible: boolean;
  toast: string;
  toastId: number;
}

export interface FocusAction {
  type: string;
  [key: string]: unknown;
}
