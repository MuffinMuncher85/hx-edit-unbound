import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";

import { MAX_SAMPLES, SAMPLE_RATE, WavError, samplesFromWav, wavFromSamples } from "../../src/domain/backend/ir";

function toHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

function pcm16(samples: number[], rate = SAMPLE_RATE, channels = 1): Uint8Array {
  const data = new Uint8Array(samples.length * 2);
  const view = new DataView(data.buffer);
  samples.forEach((sample, index) => view.setInt16(index * 2, Math.round(sample * 32768), true));
  const output = new Uint8Array(44 + data.length);
  const out = new DataView(output.buffer);
  const ascii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i++) output[offset + i] = text.charCodeAt(i);
  };
  ascii(0, "RIFF");
  out.setUint32(4, 36 + data.length, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, channels, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2 * channels, true);
  out.setUint16(32, 2 * channels, true);
  out.setUint16(34, 16, true);
  ascii(36, "data");
  out.setUint32(40, data.length, true);
  output.set(data, 44);
  return output;
}

function errorOf(fn: () => unknown): string {
  try {
    fn();
    return "";
  } catch (error) {
    return (error as Error).message;
  }
}

describe("IR WAV conversion", () => {
  it("writes the canonical mono float WAV byte-for-byte", () => {
    const bytes = wavFromSamples([0.25, -0.5, 1.0]);
    expect(toHex(bytes)).toBe(
      "524946463000000057415645666d7420100000000300010080bb000000ee020004002000646174610c0000000000803e000000bf0000803f",
    );
    expect(Array.from(samplesFromWav(bytes)).map((value) => Math.fround(value))).toEqual([0.25, -0.5, 1.0]);
  });

  it("reads PCM 16-bit mono and mixes channels", () => {
    expect(samplesFromWav(pcm16([0, 0.5, -0.5]))).toEqual([0, 0.5, -0.5]);
    expect(samplesFromWav(pcm16([0.5, -0.5, 0.25, 0.75], SAMPLE_RATE, 2))).toEqual([0, 0.5]);
  });

  it("resamples to 48 kHz with the Lanczos kernel", () => {
    const resampled = samplesFromWav(pcm16([0, 0.25, 0.5, 0.75, 0.25], 24000));
    const expected = [
      0, 0.125616287291, 0.25, 0.350205151533, 0.5, 0.689734958819, 0.75, 0.562156294363, 0.25, 0.041243808916,
    ];
    expect(resampled).toHaveLength(expected.length);
    resampled.forEach((value, index) => expect(value).toBeCloseTo(expected[index]!, 10));
  });

  it("reports the same errors as the Python reference", () => {
    expect(errorOf(() => samplesFromWav("nope"))).toBe("a WAV is binary data");
    expect(errorOf(() => samplesFromWav(new Uint8Array([1, 2, 3])))).toBe("not a RIFF/WAVE file");
    const header = new Uint8Array(12);
    header.set([0x52, 0x49, 0x46, 0x46], 0);
    new DataView(header.buffer).setUint32(4, 4, true);
    header.set([0x57, 0x41, 0x56, 0x45], 8);
    expect(errorOf(() => samplesFromWav(header))).toBe("the WAV has no fmt chunk");
    expect(errorOf(() => wavFromSamples([NaN]))).toBe("a device IR WAV needs finite samples");
    expect(errorOf(() => wavFromSamples([]))).toBe("a device IR WAV needs 1 to " + MAX_SAMPLES + " samples");
    expect(errorOf(() => wavFromSamples([0.1], 0))).toBe("the WAV sample rate is out of range");
    expect(new WavError("x")).toBeInstanceOf(Error);
  });

  // Optional parity check against the Python reference when the local environment is available.
  it("matches the Python reference for the canonical bytes", () => {
    const python = resolve(".venv/bin/python");
    try {
      readFileSync(python);
    } catch {
      return;
    }
    const script =
      'import sys; sys.path.insert(0,"lib/legacy/src"); import ir_wav; print(ir_wav.wav_from_samples([0.25,-0.5,1.0]).hex())';
    const output = execFileSync(python, ["-c", script], { cwd: resolve("."), encoding: "utf8" }).trim();
    expect(toHex(wavFromSamples([0.25, -0.5, 1.0]))).toBe(output);
  });
});
