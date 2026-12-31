// A stand-in for the USB session worker used by the client unit test.

import { parentPort } from 'node:worker_threads';

let inFlight = 0;
let maxInFlight = 0;
let nextOpenId = 1;
const openUrlWaiting = new Map();

function requestOpenUrl(url) {
  return new Promise(resolve => {
    const id = nextOpenId++;
    openUrlWaiting.set(id, resolve);
    parentPort.postMessage({ id, method: 'open-url', url });
  });
}

async function answer(request) {
  inFlight += 1;
  maxInFlight = Math.max(maxInFlight, inFlight);
  await new Promise(resolve => setTimeout(resolve, 10));
  const common = { id: request.id, ok: true, method: request.method };
  if (request.method === 'open') {
    parentPort.postMessage({ ...common, payload: {
      folders: { models: '/models' },
      boot: [{ type: 'catalog' }],
    } });
  } else if (request.method === 'boot') {
    parentPort.postMessage({ ...common, payload: [{ type: 'notice', text: 'fresh boot' }] });
  } else if (request.method === 'ask' && request.request?.name === 'emitEvent') {
    parentPort.postMessage({ method: 'live-event', messages: [{ type: 'notice', text: 'unit changed' }] });
    parentPort.postMessage({ ...common, payload: [] });
  } else if (request.method === 'ask' && request.request?.name === 'emitReload') {
    parentPort.postMessage({ method: 'live-event', messages: [
      { type: 'state', state: { blocks: [{ id: 'fresh' }], epoch: 'live-2', revision: 1 } },
      { type: 'state', state: { blocks: [{ id: 'stale' }], epoch: 'live-2', revision: 0 } },
    ] });
    parentPort.postMessage({ ...common, payload: [] });
  } else if (request.method === 'ask' && request.request?.name === 'fail') {
    parentPort.postMessage({
      id: request.id,
      ok: false,
      method: request.method,
      error: { code: 'LIVE_ERROR', message: 'the unit answered badly' },
    });
  } else if (request.method === 'ask') {
    const value = request.request?.value ?? null;
    if (request.request?.name === 'openUrl') {
      const opened = await requestOpenUrl(value?.url ?? 'https://www.tone3000.com/');
      parentPort.postMessage({ ...common, payload: [{ type: 'notice', text: JSON.stringify({ opened }) }] });
      inFlight -= 1;
      return;
    }
    parentPort.postMessage({ ...common, payload: [{
      type: 'notice',
      text: JSON.stringify({ value, max: maxInFlight }),
    }] });
  } else if (request.method === 'preset') {
    parentPort.postMessage({ ...common, payload: { format: 'live-test' } });
  } else if (request.method === 'import-document') {
    parentPort.postMessage({ ...common, payload: [{ type: 'notice', text: 'document imported' }] });
  } else if (request.method === 'import-native') {
    parentPort.postMessage({ ...common, payload: [{ type: 'notice', text: 'native imported' }] });
  } else if (request.method === 'import-nam') {
    parentPort.postMessage({ ...common, payload: [{ type: 'notice', text: 'nam imported' }] });
  } else if (request.method === 'import-capture') {
    parentPort.postMessage({ ...common, payload: [{ type: 'notice', text: 'capture imported' }] });
  } else if (request.method === 'import-ir') {
    parentPort.postMessage({ ...common, payload: [{ type: 'notice', text: 'ir imported' }] });
  } else if (request.method === 'import-picture') {
    parentPort.postMessage({ ...common, payload: [{ type: 'notice', text: 'picture imported' }] });
  } else if (request.method === 'export-native') {
    parentPort.postMessage({ ...common, payload: ['Preset.hlx', new Uint8Array([9, 8])] });
  } else if (request.method === 'export-nam') {
    parentPort.postMessage({ ...common, payload: ['Capture.nam', new Uint8Array([5, 6])] });
  } else if (request.method === 'library-view') {
    parentPort.postMessage({ ...common, payload: { rows: [] } });
  } else if (request.method === 'status') {
    parentPort.postMessage({ ...common, payload: { live: true, model: 'Helix Floor', changed: false } });
  } else if (request.method === 'firmware') {
    parentPort.postMessage({ ...common, payload: {
      id: request.request.id,
      ok: true,
      result: 'confirmed',
      value: { status: 'unavailable', reason: 'stub' },
    } });
  } else {
    parentPort.postMessage({ ...common, payload: null });
  }
  inFlight -= 1;
}

parentPort.on('message', request => {
  if (request?.method === 'open-url' && typeof request.id === 'number') {
    const resolve = openUrlWaiting.get(request.id);
    openUrlWaiting.delete(request.id);
    if (resolve) resolve(request.payload === true);
    return;
  }
  void answer(request);
});
