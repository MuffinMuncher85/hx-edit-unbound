// Raw Helix notify frames captured on a connected Helix Floor (firmware not recorded for these captures).

import { usbMap, type UsbMap } from "../../../src/domain/backend/usb/types";

/** A verified parameter-change frame: slot 3, parameter index 0, value 0.1. */
export function parameterNotice(slot = 3, index = 0, value: boolean | number = 0.1): UsbMap {
  return usbMap([
    [0x69, 0x1e],
    [
      0x6a,
      usbMap([
        [0x52, 0],
        [0x44, 6],
        [0x79, 20],
        [
          0x6a,
          usbMap([
            [0x62, slot],
            [0x1d, true],
            [0x1a, 0],
            [0x1c, index],
            [0x77, value],
          ]),
        ],
      ]),
    ],
  ]);
}

/** A verified bypass-change frame: slot 3 enabled. */
export function bypassNotice(slot = 3, enabled = true): UsbMap {
  return usbMap([
    [0x69, 0x31],
    [
      0x6a,
      usbMap([
        [0x52, 0],
        [0x44, 5],
        [0x79, 17],
        [0x6a, usbMap([[0x62, slot], [0x3b, enabled]])],
      ]),
    ],
  ]);
}

/** A preset-loaded notification from the reference editor's observed protocol; to confirm on the Floor. */
export function presetLoadedNotice(): UsbMap {
  return usbMap([
    [0x69, 4],
    [0x6a, usbMap()],
  ]);
}

/** A request-completion notification from the reference editor's observed protocol. */
export function completionNotice(sequence = 1): UsbMap {
  return usbMap([
    [0x69, 20],
    [0x6a, usbMap([[0x66, sequence]])],
  ]);
}

/** An unrecognised notification. */
export function unknownNotice(): UsbMap {
  return usbMap([
    [0x69, 0x7f],
    [0x6a, usbMap()],
  ]);
}
