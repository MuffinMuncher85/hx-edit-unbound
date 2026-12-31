// Generates small, deterministic NAM and IR drop fixtures without reading player data.
// Run with: node test/fixtures/drop-imports/build-fixtures.mjs [output-folder]

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const folder = process.argv[2] ?? path.dirname(fileURLToPath(import.meta.url));

/** Writes one UTF-8 fixture and returns its bytes. */
async function text(name, value) {
  await writeFile(path.join(folder, name), value, "utf8");
  return Buffer.from(value);
}

/** Writes a valid mono 32-bit float WAV containing a short decay. */
function wav() {
  const samples = 64;
  const bytes = Buffer.alloc(44 + samples * 4);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(36 + samples * 4, 4);
  bytes.write("WAVE", 8);
  bytes.write("fmt ", 12);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(3, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(48000, 24);
  bytes.writeUInt32LE(48000 * 4, 28);
  bytes.writeUInt16LE(4, 32);
  bytes.writeUInt16LE(32, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(samples * 4, 40);
  for (let index = 0; index < samples; index += 1) {
    bytes.writeFloatLE(Math.sin(index / 5) * Math.exp(-index / 24), 44 + index * 4);
  }
  return bytes;
}

await mkdir(folder, { recursive: true });
const nam = JSON.stringify({
  version: "0.5.4",
  architecture: "WaveNet",
  config: { layers: 1 },
  weights: [1.0],
  metadata: { gear_type: "amp", name: "Fixture Amp" },
});
const capture = await text("valid-capture.nam", nam);
await writeFile(path.join(folder, "duplicate-capture.nam"), capture);
await text("malformed-capture.nam", "{ not a NAM model }");
await text("wrong-extension.txt", nam);
await writeFile(path.join(folder, "valid-ir.wav"), wav());
await text("malformed-ir.wav", "RIFF-not-a-wave");
await text(
  "manifest.json",
  JSON.stringify(
    {
      cases: [
        { files: ["valid-capture.nam"], drawer: "captures", expected: "confirmed-or-refused-with-reason" },
        { files: ["duplicate-capture.nam", "valid-capture.nam"], drawer: "captures", expected: "duplicate-without-rewrite" },
        { files: ["malformed-capture.nam", "wrong-extension.txt"], drawer: "captures", expected: "separate-refusals" },
        { files: ["valid-ir.wav", "malformed-ir.wav"], drawer: "irs", expected: "one-confirmed-one-refused" },
        { files: [], drawer: "captures", expected: "visible-unresolved-refusal" },
      ],
    },
    null,
    2,
  ) + "\n",
);
await readFile(path.join(folder, "valid-capture.nam"));
