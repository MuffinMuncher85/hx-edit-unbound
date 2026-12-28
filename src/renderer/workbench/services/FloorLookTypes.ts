// Local look-state shapes sent by the backend's focus/view look model.

export interface SceneInfo {
  name?: string;
  small?: { picture?: string };
  pictures?: string[];
}

export interface PictureInfo {
  name?: string;
  urls?: string[];
  group?: string;
}

export interface LookBlockState {
  scene?: string;
  picture?: string;
}

export interface PresetLookState {
  name?: string;
  scene?: string;
  blocks?: Record<string, LookBlockState>;
}

export interface LookState {
  presets?: Record<string, PresetLookState>;
  categories?: [string, string][];
  assign?: { default?: string; category?: Record<string, string> };
  factory?: { default?: string; category?: Record<string, string> };
}

