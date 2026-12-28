// HX Edit's catalog and the model/parameter definitions the Workbench renders.

export interface CatalogModel {
  name?: string;
  category?: string;
  stereo?: boolean;
  [key: string]: unknown;
}

export interface CatalogParameter {
  name?: string;
  label?: string;
  type?: string;
  values?: unknown[];
  [key: string]: unknown;
}

export interface Catalog {
  models?: Record<string, CatalogModel>;
  nam?: string[];
  loads?: Record<string, number>;
  loadsStereo?: Record<string, number>;
  scenes?: Record<string, unknown>;
  pictures?: Record<string, unknown>;
  inputs?: string[];
  outputs?: string[];
  ledColors?: string[];
  captureTabs?: Record<string, string[]>;
  [key: string]: unknown;
}
