// The link, the device or the editor service said no.

export class FloorUsbError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FloorUsbError";
  }
}

export class ProtocolError extends FloorUsbError {
  constructor(message: string) {
    super(message);
    this.name = "ProtocolError";
  }
}

export class UsbArgumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsbArgumentError";
  }
}
