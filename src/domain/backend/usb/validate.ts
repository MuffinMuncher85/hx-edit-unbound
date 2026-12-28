// Argument checks for the editor service mirrors of Python's ValueError guards.

import { UsbArgumentError } from './errors';

export function assertBlock(block: unknown): number {
  if (typeof block !== 'number' || !Number.isInteger(block) || block < 0) {
    throw new UsbArgumentError('a block is a zero-based non-negative slot');
  }
  return block;
}

export function assertParamIndex(index: unknown): number {
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
    throw new UsbArgumentError('a parameter index is a non-negative integer');
  }
  return index;
}

export function assertModelNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new UsbArgumentError('a model edit needs non-negative integer numbers');
  }
  return value;
}

export function assertParamValue(value: unknown): boolean | number {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new UsbArgumentError('a parameter value is a finite number or a switch');
  }
  return value;
}
