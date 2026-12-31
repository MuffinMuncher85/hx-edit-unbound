// The transport I/O boundary: a link moves whole USB transfers, the port routes their messages.

import type { Stream } from "./stream";

export interface UsbLinkLike {
  readonly mtu: number;
  read(timeoutMs?: number): Uint8Array;
  write(data: Uint8Array): void;
  purge?(seconds?: number): void;
  close?(): void;
  readonly product?: number;
}

export interface StreamPort {
  readonly mtu: number;
  write(data: Uint8Array): void;
  poll(timeoutMs?: number, forStream?: Stream): boolean;
}
