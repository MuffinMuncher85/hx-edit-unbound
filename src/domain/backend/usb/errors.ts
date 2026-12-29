// The link, the device or the editor service said no.

export class FloorUsbError extends Error {
  /** Initializes the FloorUsbError instance and its dependencies. */
  constructor(message: string) {
    super(message);
    this.name = "FloorUsbError";
  }
}

export class ProtocolError extends FloorUsbError {
  /** Initializes the ProtocolError instance and its dependencies. */
  constructor(message: string) {
    super(message);
    this.name = "ProtocolError";
  }
}

export class UsbArgumentError extends Error {
  /** Initializes the UsbArgumentError instance and its dependencies. */
  constructor(message: string) {
    super(message);
    this.name = "UsbArgumentError";
  }
}
