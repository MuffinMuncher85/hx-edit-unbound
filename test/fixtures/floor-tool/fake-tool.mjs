// Test double for the pinned Floor tool: same JSON event lines and record file as floor_look.py.
import { existsSync, writeFileSync } from "node:fs";

const action = process.argv[2];
const arg = (name) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
};
const input = arg("--input");
const recordPath = arg("--record");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function say(event, message, more = {}) {
  process.stdout.write(JSON.stringify({ event, message, ...more }) + "\n");
}

function writeRecord() {
  if (!recordPath) return;
  const record = {
    format: 1,
    cutout: true,
    written: new Date().toISOString(),
    pictures: 1,
    scenes: ["studio"],
    packs: {
      gear: { base: "3d", overlay: null },
      captures: { count: 0, slots: {}, set: null },
      scenes: { count: 1, ids: ["studio"], ids_sha: "scenes" },
      names: "helix",
      by: "floor-fake",
    },
  };
  writeFileSync(recordPath, JSON.stringify(record));
}

const manifest = {
  packs: {
    gear: { base: "3d", overlay: null },
    captures: { count: 0, slots: {}, set: null },
    scenes: { count: 1, ids: ["studio"], ids_sha: "scenes" },
    names: "helix",
    by: "floor-fake",
  },
};

if (process.env.FLOOR_FAKE_ERROR === "1") {
  say("error", "The Floor test failure.");
  process.exit(1);
}
if (process.env.FLOOR_FAKE_UNSUPPORTED === "1") {
  say("status", "Unsupported firmware", {
    via: "identify",
    firmware: { artPacks: false, names: null, version: 1 },
  });
  process.exit(0);
}

if (action === "status") {
  say("progress", "Reading the Floor.");
  say("status", "The Floor has the pictures.", {
    via: "identify",
    args: process.argv.slice(2),
    store: true,
    pictures: 1,
    backgrounds: 1,
    matches_record: false,
    manifest,
    manifest_state: "ok",
    verified: true,
    firmware: { artPacks: true, names: "helix", version: 1 },
  });
  process.exit(0);
}
if (action === "plan") {
  say("plan", "The plan is empty.", { size: 0, pictures: 0, backgrounds: 0 });
  process.exit(0);
}

say("progress", `${action} started`, { done: 0, total: 1, input, args: process.argv.slice(2) });
if (action === "send" && process.env.FLOOR_FAKE_CANCEL === "1") {
  const cancel = recordPath + ".cancel";
  const start = Date.now();
  while (!existsSync(cancel) && Date.now() - start < 5000) await sleep(20);
  say("cancelled", "The Floor transfer was cancelled.", { code: 2 });
  process.exit(2);
}
if (action === "send") {
  writeRecord();
  say("done", "Sent to the Floor.", { pictures: 1, size: 1, look_a: true, icons: false, seconds: 1, manifest });
  process.exit(0);
}
writeRecord();
say("look", "The look is on the Floor.", { ram: "live", emmc: ["header"], mode: 0, manifest, missing_captures: [] });
process.exit(0);
