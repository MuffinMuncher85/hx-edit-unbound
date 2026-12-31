// One renderer-wide sequence for typed firmware requests. The worker queue keeps every completed operation id, so
// independently numbered services could collide and make a later request fail before it is sent.

let nextFirmwareRequestId = 1;

/** Returns the next id no other firmware request in this page has used. */
export function takeFirmwareRequestId(): number {
  return nextFirmwareRequestId++;
}
