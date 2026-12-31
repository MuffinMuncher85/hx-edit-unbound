// Host-side audio for Helix impulse responses: WAV in, 48 kHz mono float samples out.
//
// The device's IR store has no sample-rate field: it expects 48 kHz mono samples and holds at most 2048 of them.
// samplesFromWav reads ordinary RIFF/WAVE files (8/16/24/32-bit PCM or 32-bit float), mixes channels by averaging
// them and resamples with a Lanczos-windowed sinc (the same 32-source-sample kernel as TonePush's ir.rs).
// wavFromSamples writes the canonical form the rest of the app inspects: 48 kHz, mono, 32-bit float.

export const SAMPLE_RATE = 48000;
export const MAX_SAMPLES = 2048;
const MAX_RATE = 768000;
const MAX_CHANNELS = 32;
const LANCZOS_RADIUS = 32;

export class WavError extends Error {
  /** Initializes the WavError instance and its dependencies. */
  constructor(message: string) {
    super(message);
    this.name = "WavError";
  }
}

/** Implements the `sinc` helper in the IR wav module. */
function sinc(value: number): number {
  if (Math.abs(value) < 1e-12) return 1.0;
  const angle = Math.PI * value;
  return Math.sin(angle) / angle;
}

/** Implements the `finite` helper in the IR wav module. */
function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Implements the `ascii` helper in the IR wav module. */
function ascii(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
}

/** Implements the `haveNum` helper in the IR wav module. */
function haveNum(value: unknown): value is number {
  return typeof value === "number";
}

/** Reads the wav. */
function readWav(raw: unknown): { rate: number; samples: number[] } {
  if (!(raw instanceof Uint8Array)) throw new WavError("a WAV is binary data");
  const data = raw;
  if (data.length < 12 || ascii(data.subarray(0, 4)) !== "RIFF" || ascii(data.subarray(8, 12)) !== "WAVE") {
    throw new WavError("not a RIFF/WAVE file");
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const declared = view.getUint32(4, true);
  const end = 8 + declared;
  if (end < 12 || end > data.length) throw new WavError("the WAV RIFF size does not fit the data");

  let format: { encoding: number; channels: number; rate: number; align: number; bits: number } | null = null;
  let sampleBytes: Uint8Array | null = null;
  let position = 12;
  while (position < end) {
    if (position + 8 > end) throw new WavError("the WAV ends partway through a chunk header");
    const name = ascii(data.subarray(position, position + 4));
    const size = view.getUint32(position + 4, true);
    const start = position + 8;
    const stop = start + size;
    if (stop > end) throw new WavError("the WAV '" + name + "' chunk is truncated");
    const body = data.subarray(start, stop);
    if (name === "fmt ") format = firstFormat(format, body);
    else if (name === "data") sampleBytes = firstSamples(sampleBytes, body);
    position = Math.min(stop + (size & 1), end);
  }
  if (!format) throw new WavError("the WAV has no fmt chunk");
  if (!sampleBytes) throw new WavError("the WAV has no data chunk");
  if (!sampleBytes.length || sampleBytes.length % format.align !== 0) {
    throw new WavError("the WAV data chunk has no complete sample frames");
  }

  const unscaled = decodeSamples(sampleBytes, format);
  const mixed = mixChannels(unscaled, format.channels);
  if (!mixed.length || !mixed.every(Number.isFinite)) throw new WavError("the WAV contains no finite samples");
  return { rate: format.rate, samples: mixed };
}

/** Implements the `firstFormat` helper in the IR wav module. */
function firstFormat(
  current: { encoding: number; channels: number; rate: number; align: number; bits: number } | null,
  body: Uint8Array,
) {
  if (current) throw new WavError("the WAV has more than one fmt chunk");
  return readFormat(body);
}

/** Implements the `firstSamples` helper in the IR wav module. */
function firstSamples(current: Uint8Array | null, body: Uint8Array): Uint8Array {
  if (current) throw new WavError("the WAV has more than one data chunk");
  return body;
}

/** Implements the `signed24` helper in the IR wav module. */
function signed24(bytes: Uint8Array, at: number): number {
  const value = bytes[at]! | (bytes[at + 1]! << 8) | (bytes[at + 2]! << 16);
  return value & 0x800000 ? value - 0x1000000 : value;
}

/** Reads the format. */
function readFormat(body: Uint8Array): {
  encoding: number;
  channels: number;
  rate: number;
  align: number;
  bits: number;
} {
  if (body.length < 16) throw new WavError("the WAV fmt chunk is truncated");
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  let encoding = view.getUint16(0, true);
  const channels = view.getUint16(2, true);
  const rate = view.getUint32(4, true);
  const align = view.getUint16(12, true);
  const bits = view.getUint16(14, true);
  if (encoding === 0xfffe) {
    if (body.length < 26) throw new WavError("the WAV extensible fmt chunk is truncated");
    encoding = view.getUint16(24, true);
  }
  if (encoding !== 1 && encoding !== 3) {
    throw new WavError("unsupported WAV encoding " + encoding + " (use PCM or 32-bit float)");
  }
  if (channels < 1 || channels > MAX_CHANNELS) throw new WavError("unsupported WAV channel count " + channels);
  if (rate < 1 || rate > MAX_RATE) throw new WavError("unsupported WAV sample rate " + rate);
  if (![8, 16, 24, 32].includes(bits) || (encoding === 3 && bits !== 32)) {
    throw new WavError("unsupported WAV sample width: " + bits + "-bit " + (encoding === 3 ? "float" : "PCM"));
  }
  if (align !== (channels * bits) / 8) throw new WavError("the WAV block alignment does not match its format");
  return { encoding, channels, rate, align, bits };
}

/** Decodes the samples. */
function decodeSamples(bytes: Uint8Array, format: { encoding: number; bits: number }): number[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (format.encoding === 3) {
    const values: number[] = [];
    for (let at = 0; at < bytes.length; at += 4) values.push(view.getFloat32(at, true));
    if (!values.every(Number.isFinite)) throw new WavError("the WAV contains a non-finite sample");
    return values;
  }
  if (format.bits === 8) return Array.from(bytes, (byte) => (byte - 128) / 128.0);
  if (format.bits === 16) {
    const values: number[] = [];
    for (let at = 0; at < bytes.length; at += 2) values.push(view.getInt16(at, true) / 32768.0);
    return values;
  }
  if (format.bits === 24) {
    const values: number[] = [];
    for (let at = 0; at < bytes.length; at += 3) values.push(signed24(bytes, at) / 8388608.0);
    return values;
  }
  const values: number[] = [];
  for (let at = 0; at < bytes.length; at += 4) values.push(view.getInt32(at, true) / 2147483648.0);
  return values;
}

/** Implements the `mixChannels` helper in the IR wav module. */
function mixChannels(unscaled: number[], channels: number): number[] {
  if (channels === 1) return unscaled;
  const frames = Math.floor(unscaled.length / channels);
  const mixed: number[] = [];
  for (let frame = 0; frame < frames; frame++) {
    let total = 0;
    for (let channel = 0; channel < channels; channel++) total += unscaled[frame * channels + channel]!;
    mixed.push(total / channels);
  }
  return mixed;
}

/** Implements the `resample` helper in the IR wav module. */
function resample(samples: number[], sourceRate: number): number[] {
  if (sourceRate === SAMPLE_RATE) return samples.slice(0, MAX_SAMPLES);
  const wanted = Math.min(Math.floor((samples.length * SAMPLE_RATE + sourceRate - 1) / sourceRate), MAX_SAMPLES);
  const ratio = sourceRate / SAMPLE_RATE;
  const cutoff = Math.min(1.0, SAMPLE_RATE / sourceRate);
  const radius = LANCZOS_RADIUS;
  const out: number[] = [];
  for (let output = 0; output < wanted; output++) {
    const source = output * ratio;
    const centre = Math.floor(source);
    const first = Math.max(0, centre - (radius - 1));
    const last = Math.min(samples.length - 1, centre + radius);
    let total = 0.0;
    for (let index = first; index <= last; index++) {
      const distance = index - source;
      total += samples[index]! * cutoff * sinc(cutoff * distance) * sinc(distance / radius);
    }
    out.push(total);
  }
  if (!out.length || !out.every(Number.isFinite)) throw new WavError("resampling the WAV produced no finite samples");
  return out;
}

/** Implements the `samplesFromWav` helper in the IR wav module. */
export function samplesFromWav(raw: unknown): number[] {
  const { rate, samples } = readWav(raw);
  if (!samples.length) throw new WavError("the WAV contains no audio frames");
  if (!samples.every(Number.isFinite)) throw new WavError("the WAV contains a non-finite sample");
  return resample(samples, rate);
}

/** Returns the 48 kHz mono float words a capture store takes from a converted WAV. */
export function captureStorePayload(raw: Uint8Array): Uint8Array {
  if (raw.length < 4 || ascii(raw.subarray(0, 4)) !== "RIFF") return raw;
  const samples = samplesFromWav(raw);
  const bytes = new Uint8Array(samples.length * 4);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < samples.length; index += 1) view.setFloat32(index * 4, samples[index]!, true);
  return bytes;
}

/** Implements the `wavFromSamples` helper in the IR wav module. */
export function wavFromSamples(samples: Iterable<number>, sampleRate: number = SAMPLE_RATE): Uint8Array {
  const values = Array.from(samples);
  if (!values.length || values.length > MAX_SAMPLES) {
    throw new WavError("a device IR WAV needs 1 to " + MAX_SAMPLES + " samples");
  }
  if (!values.every(finite) || !values.every(haveNum)) throw new WavError("a device IR WAV needs finite samples");
  if (!Number.isInteger(sampleRate) || sampleRate < 1 || sampleRate > MAX_RATE) {
    throw new WavError("the WAV sample rate is out of range");
  }
  const blob = new Uint8Array(values.length * 4);
  const blobView = new DataView(blob.buffer);
  for (let index = 0; index < values.length; index++) {
    const value = Math.fround(values[index]!);
    if (!Number.isFinite(value)) throw new WavError("a sample does not fit in a finite f32");
    blobView.setFloat32(index * 4, value, true);
  }
  const output = new Uint8Array(44 + blob.length);
  const view = new DataView(output.buffer);
  writeAscii(output, 0, "RIFF");
  view.setUint32(4, 36 + blob.length, true);
  writeAscii(output, 8, "WAVE");
  writeAscii(output, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 3, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 32, true);
  writeAscii(output, 36, "data");
  view.setUint32(40, blob.length, true);
  output.set(blob, 44);
  return output;
}

/** Writes the ascii. */
function writeAscii(target: Uint8Array, offset: number, text: string): void {
  for (let index = 0; index < text.length; index++) target[offset + index] = text.charCodeAt(index);
}
