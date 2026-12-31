// One opened service stream: the select-service handshake and MessagePack request/reply traffic.

import { concatBytes, uint16Le, uint32Le } from "./binary";
import { decodeUsbMessagePack } from "./msgpackDecode";
import { encodeUsbMessagePack } from "./msgpackEncode";
import { FloorUsbError, ProtocolError } from "./errors";
import { F_FIN, K_CMD, K_ERR, K_PARAMS, K_RESULT, K_SEQ, K_STATUS, PENDING, type Pending } from "./constants";
import { Stream } from "./stream";
import type { Port } from "./stream";
import { isUsbMap, mapGet, usbMap, type UsbMap, type UsbTrace, type UsbValue } from "./types";

export interface RequestOptions {
  timeout?: number;
  pendingWait?: number;
  singleFloat?: boolean;
}

interface Reply {
  source: number;
  svc: number;
  body: Uint8Array;
}

/** Implements the `requestFrame` helper in the channel module. */
function requestFrame(svc: number, payloadLength: number): Uint8Array {
  return concatBytes(uint16Le(1), uint16Le(svc), uint32Le(payloadLength));
}

export class Channel {
  readonly stream: Stream;
  sequence = 0;

  /** Initializes the Channel instance and its dependencies. */
  constructor(
    private readonly port: Port,
    local: number,
    remote: number,
    readonly svc: number,
    private readonly timeout = 3.0,
    private readonly trace: UsbTrace = port.trace,
  ) {
    this.stream = this.open(local, remote);
    this.streams().push(this.stream);
    this.write(concatBytes(uint16Le(1), uint16Le(svc), uint32Le(1), new Uint8Array([svc])), this.timeout);
    const reply = this.readMessage(this.timeout);
    if (reply.body.length !== 1 || reply.body[0] !== svc) {
      throw new FloorUsbError("service " + svc + " select answered " + describeBytes(reply.body));
    }
  }

  /** Implements the `streams` helper in the channel module. */
  private streams(): Stream[] {
    return this.port.streams;
  }

  /** Implements the `open` operation. */
  private open(local: number, remote: number): Stream {
    for (let attempt = 0; attempt < 4; attempt++) {
      const stream = this.tryOpen(local, remote, attempt);
      if (stream !== null) return stream;
    }
    throw new FloorUsbError("the service stream did not open");
  }

  /** Implements the `tryOpen` helper in the channel module. */
  private tryOpen(local: number, remote: number, attempt: number): Stream | null {
    try {
      const stream = new Stream(this.port, local, remote, true);
      stream.connect(this.timeout);
      return stream;
    } catch (error) {
      if (!isRetryable(error, attempt)) throw error;
      return null;
    }
  }

  /** Implements the `write` operation. */
  write(data: Uint8Array, timeout = this.timeout): void {
    const limit = (this.stream.peerMtu || 512) - 16;
    for (let at = 0; at < data.length; at += limit) {
      this.stream.write(data.subarray(at, at + limit), timeout);
    }
  }

  /** Reads the message. */
  private readMessage(timeout: number): Reply {
    const header = this.stream.read(8, timeout);
    const source = header[0]! | (header[1]! << 8);
    const svc = header[2]! | (header[3]! << 8);
    const length = (header[4]! | (header[5]! << 8) | (header[6]! << 16) | (header[7]! << 24)) >>> 0;
    const chunks: Uint8Array[] = [];
    let got = 0;
    while (got < length) {
      const chunk = this.stream.read(Math.min(length - got, 0x400), timeout);
      chunks.push(chunk);
      got += chunk.length;
      this.stream.windowUpdate();
    }
    if (length === 0) this.stream.windowUpdate();
    return { source, svc, body: concatBytes(...chunks) };
  }

  /** Implements the `request` helper in the channel module. */
  request(command: number, params: UsbValue = null, options: RequestOptions = {}): UsbValue | Pending {
    const timeout = options.timeout ?? this.timeout;
    this.sequence = (this.sequence + 1) & 0xffff;
    const payload = encodeUsbMessagePack(
      usbMap([
        [K_SEQ, this.sequence],
        [K_CMD, command],
        [K_PARAMS, params],
      ]),
      { singleFloat: options.singleFloat === true },
    );
    this.write(concatBytes(requestFrame(this.svc, payload.length), payload), timeout);
    let reply = this.reply(this.readMessage(timeout), command);
    if (mapGet(reply, K_STATUS) === 1) {
      const deferred = this.waitForReply(timeout, options.pendingWait ?? 1.5);
      if (deferred === null) return PENDING;
      reply = this.reply(deferred, command);
    }
    const status = mapGet(reply, K_STATUS);
    if (status !== 0) throw this.refusal(command, reply);
    return mapGet(reply, K_RESULT) ?? null;
  }

  /** Implements the `reply` helper in the channel module. */
  private reply(reply: Reply, command: number): UsbMap {
    const decoded = decodeUsbMessagePack(reply.body);
    if (!isUsbMap(decoded)) throw new ProtocolError(commandHex(command) + ": reply is not a map");
    return decoded;
  }

  /** Waits the for reply. */
  private waitForReply(timeout: number, pendingWait: number): Reply | null {
    const end = Date.now() / 1000 + pendingWait;
    while (Date.now() / 1000 < end && this.stream.rx.length < 8) {
      this.port.poll(50, this.stream);
    }
    if (this.stream.rx.length < 8) return null;
    return this.readMessage(timeout);
  }

  /** Implements the `refusal` helper in the channel module. */
  private refusal(command: number, reply: UsbMap): FloorUsbError {
    const result = mapGet(reply, K_RESULT);
    const error = isUsbMap(result) ? mapGet(result, K_ERR) : null;
    const status = mapGet(reply, K_STATUS);
    return new FloorUsbError(commandHex(command) + " refused: status " + String(status) + ", error " + String(error));
  }

  /** Takes every complete message already buffered on this stream without waiting for more. */
  takeAvailable(): UsbValue[] {
    const got: UsbValue[] = [];
    while (this.completeMessage()) {
      const reply = this.readMessage(this.timeout);
      try {
        got.push(decodeUsbMessagePack(reply.body));
      } catch {
        got.push(reply.body);
      }
    }
    return got;
  }

  /** Checks whether the receive buffer holds one complete message. */
  private completeMessage(): boolean {
    const rx = this.stream.rx;
    if (rx.length < 8) return false;
    const view = new DataView(rx.buffer, rx.byteOffset, 8);
    return rx.length >= 8 + view.getUint32(4, true);
  }

  /** Implements the `drain` helper in the channel module. */
  drain(seconds: number): UsbValue[] {
    const got: UsbValue[] = [];
    const end = Date.now() / 1000 + seconds;
    while (Date.now() / 1000 < end) {
      if (this.stream.rx.length < 8) {
        this.port.poll(50, this.stream);
        continue;
      }
      const reply = this.readMessage(this.timeout);
      try {
        got.push(decodeUsbMessagePack(reply.body));
      } catch {
        got.push(reply.body);
      }
    }
    return got;
  }

  /** Implements the `idle` helper in the channel module. */
  idle(seconds: number): void {
    this.stream.sleep(seconds);
  }

  /** Implements the `close` operation. */
  close(): void {
    const index = this.port.streams.indexOf(this.stream);
    if (index >= 0) this.port.streams.splice(index, 1);
    try {
      this.stream.send(F_FIN);
      this.stream.sleep(0.2);
    } catch (error) {
      this.trace("floor usb: could not close the stream (" + String(error) + ")");
    }
  }
}

/** Implements the `commandHex` helper in the channel module. */
function commandHex(command: number): string {
  return "command 0x" + command.toString(16).padStart(2, "0");
}

/** Describes the bytes. */
function describeBytes(bytes: Uint8Array): string {
  return "0x" + Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Checks whether the value is a retryable. */
function isRetryable(error: unknown, attempt: number): boolean {
  return error instanceof ProtocolError && attempt < 3;
}
