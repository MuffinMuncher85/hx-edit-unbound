// React hook that selects an audio input and extracts live tuner readings for the Workbench tuner.

import { useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { findPitch, rmsOf } from "../tuner-audio";
import type { Pitch } from "../tuner-audio";

export interface TunerReading {
  note: string;
  detail: string;
  cents: number | null;
}

export interface TunerInput {
  id: string;
  label: string;
}

export interface TunerAudioHook {
  device: string;
  inputs: TunerInput[];
  reading: TunerReading;
  setDevice: Dispatch<SetStateAction<string>>;
}

const EMPTY_READING: TunerReading = { note: "—", detail: "", cents: null };
const AUDIO_OPTIONS: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: { ideal: 8 },
};

/** Returns the audio options. */
function audioOptions(deviceId: string): MediaTrackConstraints {
  return deviceId ? { ...AUDIO_OPTIONS, deviceId: { exact: deviceId } } : AUDIO_OPTIONS;
}

/** Implements the `stopped` helper in the use tuner audio module. */
function stopped(stream: MediaStream | null, context: AudioContext | null, frame: number): void {
  cancelAnimationFrame(frame);
  if (stream) stream.getTracks().forEach((track) => track.stop());
  if (context) void context.close();
}

/** Implements the `inputList` helper in the use tuner audio module. */
function inputList(devices: MediaDeviceInfo[]): TunerInput[] {
  return devices
    .filter((device) => device.kind === "audioinput")
    .map((device) => ({ id: device.deviceId, label: device.label || "Audio input" }));
}

/** Implements the `readingFor` helper in the use tuner audio module. */
function readingFor(found: Pitch | null, level: number, where: string): TunerReading {
  if (found) {
    return {
      note: found.name + found.octave,
      cents: found.cents,
      detail: found.hz.toFixed(1) + " Hz\n" + (found.cents > 0 ? "+" : "") + found.cents + " cents" + where,
    };
  }
  return {
    note: "—",
    cents: null,
    detail:
      level < 0.0003
        ? "No signal on this input" + where
        : "Level " + Math.round(20 * Math.log10(level)) + " dB, play one note" + where,
  };
}

/** Implements the `analysersFor` helper in the use tuner audio module. */
function analysersFor(
  context: AudioContext,
  stream: MediaStream,
): { analysers: AnalyserNode[]; channels: number; buffers: Float32Array[] } {
  const source = context.createMediaStreamSource(stream);
  const firstTrack = stream.getAudioTracks()[0];
  const channels = Math.max(1, Math.min(16, source.channelCount || firstTrack?.getSettings().channelCount || 1));
  const sourceSplitter = context.createChannelSplitter(channels);
  source.connect(sourceSplitter);
  const analysers = Array.from({ length: channels }, (_, index) => {
    const analyser = context.createAnalyser();
    analyser.fftSize = 4096;
    sourceSplitter.connect(analyser, index);
    return analyser;
  });
  return { analysers, channels, buffers: analysers.map(() => new Float32Array(4096)) };
}

/** Implements the `loudestChannel` helper in the use tuner audio module. */
function loudestChannel(analysers: AnalyserNode[], buffers: Float32Array[]): { channel: number; level: number } {
  let channel = 0;
  let level = 0;
  analysers.forEach((analyser, index) => {
    const buffer = (buffers[index] || new Float32Array(4096)) as Float32Array<ArrayBuffer>;
    analyser.getFloatTimeDomainData(buffer);
    const rms = rmsOf(buffer);
    if (rms > level) {
      level = rms;
      channel = index;
    }
  });
  return { channel, level };
}

/** Provides the React hook state and behavior for tuner audio. */
export function useTunerAudio(open: boolean): TunerAudioHook {
  const [device, setDevice] = useState("");
  const [inputs, setInputs] = useState<TunerInput[]>([]);
  const [reading, setReading] = useState<TunerReading>(EMPTY_READING);
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    let frame = 0;
    /** Implements the `fail` helper in the use tuner audio module. */
    const fail = (detail: string): void => setReading({ ...EMPTY_READING, detail });
    /** Implements the `listen` helper in the use tuner audio module. */
    async function listen(): Promise<void> {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        fail("No audio input available here");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioOptions(device) });
      } catch (error) {
        if (!cancelled)
          fail("Input refused or unavailable (" + ((error as DOMException | null)?.name || "error") + ")");
        return;
      }
      if (cancelled) {
        stopped(stream, context, frame);
        return;
      }
      const devices = inputList(await navigator.mediaDevices.enumerateDevices());
      if (cancelled) return;
      setInputs(devices);
      const current = stream.getAudioTracks()[0]?.getSettings().deviceId;
      const helix = devices.find((input) => /helix|line 6/i.test(input.label));
      if (!device && helix && helix.id !== current) {
        setDevice(helix.id);
        return;
      }
      const chosen = device || current || (devices[0] && devices[0].id) || "";
      if (!device && chosen) setDevice(chosen);
      context = new AudioContext();
      await context.resume();
      if (cancelled) {
        stopped(stream, context, frame);
        return;
      }
      const { analysers, channels, buffers } = analysersFor(context, stream);
      /** Implements the `tick` helper in the use tuner audio module. */
      const tick = (): void => {
        const { channel, level } = loudestChannel(analysers, buffers);
        const found =
          level >= 0.003 ? findPitch(buffers[channel] || new Float32Array(4096), context!.sampleRate) : null;
        const where = channels > 1 ? "\nch " + (channel + 1) + "/" + channels : "";
        setReading(readingFor(found, level, where));
        frame = requestAnimationFrame(tick);
      };
      tick();
    }
    void listen();
    return () => {
      cancelled = true;
      stopped(stream, context, frame);
    };
  }, [open, device]);
  return { device, inputs, reading, setDevice };
}
