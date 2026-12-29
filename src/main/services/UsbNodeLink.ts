// The Node `usb` (libusb) transport for a live Helix session. The async transfers run in their own worker;
// the session worker reaches them through a synchronous SharedArrayBuffer bridge.

import { PRODUCTS, VID_LINE6 } from "../../domain/backend/usb/constants";

export interface UsbNodeLink {
  readonly mtu: number;
  readonly product: number;
  read(length: number, timeoutMs: number): Promise<Uint8Array | null>;
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

interface UsbError {
  errno?: number;
  message?: string;
}

interface EndpointDescriptor {
  wMaxPacketSize?: number;
  bmAttributes?: number;
}

interface NodeInEndpoint {
  direction: "in";
  timeout: number;
  descriptor?: EndpointDescriptor;
  transfer(length: number, callback: (error: UsbError | undefined, data?: Buffer) => void): unknown;
}

interface NodeOutEndpoint {
  direction: "out";
  timeout: number;
  descriptor?: EndpointDescriptor;
  transfer(buffer: Buffer, callback?: (error: UsbError | undefined, actual?: number) => void): unknown;
}

interface NodeInterface {
  descriptor?: { bInterfaceClass?: number; bNumEndpoints?: number };
  endpoints: (NodeInEndpoint | NodeOutEndpoint)[];
  claim(): void;
  release(callback?: (error?: UsbError) => void): void;
  isKernelDriverActive(): boolean;
  detachKernelDriver(): void;
  attachKernelDriver(): void;
}

interface NodeDevice {
  deviceDescriptor?: { idVendor?: number; idProduct?: number };
  open(): void;
  close(): void;
  interface(address: number): NodeInterface;
  setAutoDetachKernelDriver?(enable: boolean): void;
}

interface NodeUsbApi {
  getDeviceList(): NodeDevice[];
}

const WRITE_TIMEOUT_MS = 5000;
const BULK_TRANSFER_TYPE = 2;

/** Checks whether the value is a record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Implements the `asNodeUsbApi` helper in the USB node link module. */
function asNodeUsbApi(value: unknown): NodeUsbApi | null {
  if (!isRecord(value) || typeof value.getDeviceList !== "function") return null;
  return value as unknown as NodeUsbApi;
}

/** Implements the `unwrapModule` helper in the USB node link module. */
function unwrapModule(loaded: unknown): unknown {
  if (!isRecord(loaded)) return loaded;
  return "getDeviceList" in loaded ? loaded : loaded.default;
}

/** Loads the node USB. */
async function loadNodeUsb(): Promise<NodeUsbApi | null> {
  try {
    return asNodeUsbApi(unwrapModule(await import("usb")));
  } catch {
    return null;
  }
}

/** Checks whether the value is a supported. */
function isSupported(product: number): boolean {
  return Object.prototype.hasOwnProperty.call(PRODUCTS, product);
}

/** Selects the device. */
function selectDevice(devices: readonly NodeDevice[], product?: number): NodeDevice {
  const found = devices.filter((device) => {
    const descriptor = device.deviceDescriptor;
    if (descriptor?.idVendor !== VID_LINE6 || typeof descriptor.idProduct !== "number") return false;
    if (!isSupported(descriptor.idProduct)) return false;
    return product === undefined || descriptor.idProduct === product;
  });
  if (found.length === 0) throw new Error("No Helix Floor or Helix LT is connected.");
  if (found.length > 1) throw new Error("More than one Helix is connected: keep one on USB.");
  return found[0]!;
}

/** Implements the `endpointIsBulk` helper in the USB node link module. */
function endpointIsBulk(endpoint: NodeInEndpoint | NodeOutEndpoint): boolean {
  const attributes = endpoint.descriptor?.bmAttributes ?? 0;
  return (attributes & 0x03) === BULK_TRANSFER_TYPE;
}

/** Splits the endpoints. */
function splitEndpoints(iface: NodeInterface): { input: NodeInEndpoint; output: NodeOutEndpoint } {
  const input = iface.endpoints.find((endpoint): endpoint is NodeInEndpoint => endpoint.direction === "in");
  const output = iface.endpoints.find((endpoint): endpoint is NodeOutEndpoint => endpoint.direction === "out");
  if (iface.descriptor?.bInterfaceClass !== 0xff || iface.endpoints.length !== 2 || !input || !output) {
    throw new Error("The Helix editor interface has unexpected USB endpoints.");
  }
  if (!endpointIsBulk(input) || !endpointIsBulk(output)) {
    throw new Error("The Helix editor interface has unexpected USB endpoints.");
  }
  return { input, output };
}

/** Implements the `detachKernelDriver` helper in the USB node link module. */
function detachKernelDriver(iface: NodeInterface): boolean {
  try {
    if (!iface.isKernelDriverActive()) return false;
    iface.detachKernelDriver();
    return true;
  } catch {
    return false;
  }
}

/** Returns the error text. */
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Checks whether the value is a timeout. */
function isTimeout(error: UsbError): boolean {
  if (error.errno === 2) return true;
  return /timed? ?out|timeout/i.test(error.message ?? "");
}

/** Opens the interface. */
function openInterface(device: NodeDevice): { iface: NodeInterface; detached: boolean } {
  device.open();
  try {
    device.setAutoDetachKernelDriver?.(true);
  } catch {
    // Older libusb builds may not support auto-detach; the explicit detach below covers them.
  }
  const iface = device.interface(0);
  const detached = detachKernelDriver(iface);
  try {
    iface.claim();
  } catch (error) {
    restoreDriver(iface, detached);
    closeDevice(device);
    throw new Error(
      "HX Edit (or another program) is using the Helix on USB. Close HX Edit, then try again. (" +
        errorText(error) +
        ")",
    );
  }
  return { iface, detached };
}

/** Restores the driver. */
function restoreDriver(iface: NodeInterface, detached: boolean): void {
  if (!detached) return;
  try {
    iface.attachKernelDriver();
  } catch {
    // The driver may already be gone with the device.
  }
}

/** Closes the device. */
function closeDevice(device: NodeDevice): void {
  try {
    device.close();
  } catch {
    // Closing a device that failed to open is best effort.
  }
}

/** Reads the endpoint. */
function readEndpoint(input: NodeInEndpoint, length: number, timeoutMs: number): Promise<Uint8Array | null> {
  input.timeout = timeoutMs;
  return new Promise((resolve, reject) => {
    input.transfer(length, (error, data) => {
      if (error) {
        if (isTimeout(error)) resolve(null);
        else reject(new Error(errorText(error)));
        return;
      }
      resolve(data ? new Uint8Array(data) : new Uint8Array(0));
    });
  });
}

/** Writes the endpoint. */
function writeEndpoint(output: NodeOutEndpoint, data: Uint8Array): Promise<void> {
  output.timeout = WRITE_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    output.transfer(Buffer.from(data), (error, actual) => {
      if (error) {
        reject(new Error(errorText(error)));
        return;
      }
      if (typeof actual === "number" && actual !== data.length) {
        reject(new Error(`short USB write (${actual} of ${data.length} bytes)`));
        return;
      }
      resolve();
    });
  });
}

/** Implements the `releaseInterface` helper in the USB node link module. */
function releaseInterface(iface: NodeInterface, detached: boolean, device: NodeDevice): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    /** Implements the `finish` helper in the USB node link module. */
    const finish = (): void => {
      if (settled) return;
      settled = true;
      restoreDriver(iface, detached);
      closeDevice(device);
      resolve();
    };
    try {
      iface.release(() => finish());
    } catch {
      finish();
    }
  });
}

/** Implements the `linkFrom` helper in the USB node link module. */
function linkFrom(device: NodeDevice, iface: NodeInterface, detached: boolean): UsbNodeLink {
  const endpoints = splitEndpoints(iface);
  const mtu = endpoints.input.descriptor?.wMaxPacketSize ?? 512;
  const product = device.deviceDescriptor?.idProduct ?? 0;
  return {
    mtu,
    product,
    /** Implements the `read` operation. */
    read: (length, timeoutMs) => readEndpoint(endpoints.input, length, timeoutMs),
    /** Implements the `write` operation. */
    write: (data) => writeEndpoint(endpoints.output, data),
    /** Implements the `close` operation. */
    close: () => releaseInterface(iface, detached, device),
  };
}

/** Opens the USB node link. */
export async function openUsbNodeLink(product?: number): Promise<UsbNodeLink | null> {
  const api = await loadNodeUsb();
  if (api === null) return null;
  const device = selectDevice(api.getDeviceList(), product);
  const opened = openInterface(device);
  return linkFrom(device, opened.iface, opened.detached);
}
