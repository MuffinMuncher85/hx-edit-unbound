"use strict";

// Synthetic HX Edit 3.82-shaped reference data for the Node-level catalog tests. Every byte is generated here.

const { encode } = require("@msgpack/msgpack");
const fs = require("node:fs");
const path = require("node:path");

const CORE_MEMBERS = ["HelixModelDefs.bin", "HX_ModelCatalog.bin", "HelixControls.json"];
const MODEL_FILES = [
  "amp.models",
  "cab.models",
  "cabmicirs.models",
  "cabmicirswithpan.models",
  "compressor.models",
  "delay.models",
  "distortion.models",
  "eq.models",
  "filter.models",
  "fixed.models",
  "gate.models",
  "io.models",
  "modulation.models",
  "pitch-synth.models",
  "preamp.models",
  "reverb.models",
  "sendreturn.models",
  "volumepan.models",
  "wah.models",
];
const HLX_MEMBERS = ["HX_ModelCatalog.json", ...MODEL_FILES];
const SOURCE_MEMBERS = [...CORE_MEMBERS, "Helix.sym", ...HLX_MEMBERS];

const SYNTHETIC_DEFINITIONS = [{ symbolicID: "HD2_AmpTest", name: "Synthetic Amp", category: 1, params: [] }];
const SYNTHETIC_MODEL_CATALOG = {
  categories: [
    {
      name: "Amp",
      color: "0xFF0000",
      image: "amp.png",
      models: [{ id: "HD2_AmpTest", name: "Synthetic Amp", image: "amp.png", params: [] }],
    },
  ],
};
const SYNTHETIC_CONTROLS = {
  input_type: { format: ["Multi", "USB"] },
  output_type: { format: ["Multi", "XLR"] },
  footswitchLED: { format: ["Red", "Blue"] },
};

function syntheticMemberBytes(name) {
  if (name === "HelixModelDefs.bin") return Buffer.from(encode(SYNTHETIC_DEFINITIONS));
  if (name === "HX_ModelCatalog.bin") return Buffer.from(encode(SYNTHETIC_MODEL_CATALOG));
  if (name === "HelixControls.json") return Buffer.from(JSON.stringify(SYNTHETIC_CONTROLS));
  if (name === "Helix.sym") return Buffer.from(JSON.stringify([{ symbol: "HD2_AmpTest" }]));
  if (name === "HX_ModelCatalog.json") return Buffer.from(JSON.stringify(SYNTHETIC_MODEL_CATALOG));
  return Buffer.from("[]");
}

function writeSyntheticRenderer(rendererRoot) {
  const iconsRoot = path.join(rendererRoot, "static", "img", "helix_model_icons");
  fs.mkdirSync(path.join(iconsRoot, "hxedit"), { recursive: true });
  fs.writeFileSync(
    path.join(iconsRoot, "icons.json"),
    JSON.stringify({ icons: { "amp.png": { render: "amp_render", full: "full/amp_render.png" } } }),
  );
  fs.writeFileSync(path.join(iconsRoot, "hxedit", "amp.png"), Buffer.from("synthetic owned picture"));
}

function writeSyntheticSource(sourceDirectory, options = {}) {
  const omit = new Set(options.omit || []);
  const corrupt = new Set(options.corrupt || []);
  fs.mkdirSync(sourceDirectory, { recursive: true });
  for (const name of SOURCE_MEMBERS) {
    if (omit.has(name)) continue;
    const bytes = corrupt.has(name) ? Buffer.from("this is not a valid catalog file") : syntheticMemberBytes(name);
    fs.writeFileSync(path.join(sourceDirectory, name), bytes);
  }
  for (const [name, text] of Object.entries(options.extraFiles || {})) {
    fs.writeFileSync(path.join(sourceDirectory, name), text);
  }
  return sourceDirectory;
}

function syntheticCatalog(root, options = {}) {
  const source = writeSyntheticSource(path.join(root, "source with space é"), options);
  const renderer = path.join(root, "renderer");
  writeSyntheticRenderer(renderer);
  return { source, renderer };
}

/** Minimal scripted native-dialog replacement. */
class FakeDialog {
  constructor() {
    this.messages = [];
    this.opens = [];
    this.messageResponses = [];
    this.openResponses = [];
  }

  async showMessageBox(options) {
    this.messages.push(options);
    return { response: this.messageResponses.shift() ?? 0 };
  }

  async showOpenDialog(options) {
    this.opens.push(options);
    return this.openResponses.shift() ?? { canceled: true, filePaths: [] };
  }
}

/** Simple in-memory config store matching IConfigStore. */
class MemoryConfig {
  constructor(value = {}) {
    this.value = { ...value };
    this.saved = [];
  }

  load() {
    return { ...this.value };
  }

  save(value) {
    this.value = { ...value };
    this.saved.push({ ...value });
  }
}

function tempRoot(prefix = "hx-catalog-test-") {
  return fs.mkdtempSync(path.join(require("node:os").tmpdir(), prefix));
}

module.exports = {
  CORE_MEMBERS,
  MODEL_FILES,
  HLX_MEMBERS,
  SOURCE_MEMBERS,
  SYNTHETIC_MODEL_CATALOG,
  SYNTHETIC_CONTROLS,
  syntheticMemberBytes,
  writeSyntheticRenderer,
  writeSyntheticSource,
  syntheticCatalog,
  FakeDialog,
  MemoryConfig,
  tempRoot,
};
