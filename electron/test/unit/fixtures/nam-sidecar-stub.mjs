// A standalone stand-in for sidecar/nam/server.py: same newline-delimited JSON protocol, no Python.
import { createInterface } from 'node:readline';

const jobs = new Map();

function send(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function respond(id, result) {
  send({ id, result });
}

function fail(id, code, message) {
  send({ id, error: { code, message } });
}

function progress(jobId, percent, message) {
  send({ method: 'progress', params: { jobId, stage: 'test', percent, message } });
}

function startSlow(request) {
  const { id, params } = request;
  let percent = 10;
  const timer = setInterval(() => {
    percent = percent >= 90 ? 20 : percent + 10;
    progress(params.jobId, percent, 'working');
  }, 10);
  jobs.set(String(params.jobId), { id, timer });
  progress(params.jobId, percent, 'working');
}

function cancel(params, id) {
  const job = jobs.get(String(params.jobId));
  if (!job) {
    respond(id, { cancelled: false });
    return;
  }
  clearInterval(job.timer);
  jobs.delete(String(params.jobId));
  fail(job.id, 'cancelled', 'Cancelled.');
  respond(id, { cancelled: true, jobId: params.jobId });
}

function dispose() {
  for (const job of jobs.values()) clearInterval(job.timer);
  jobs.clear();
  setTimeout(() => process.exit(0), 5);
}

function finishMethod(request) {
  const { id, method, params } = request;
  if (params.progress) {
    progress(params.jobId, 10, 'first');
    progress(params.jobId, 50, 'second');
  }
  const delay = Number(params.delayMs ?? 0);
  setTimeout(() => respond(id, { method, echoed: params.tag ?? null, jobId: params.jobId }), delay);
}

function handle(request) {
  const { id, method, params = {} } = request;
  if (method === 'dispose') {
    dispose();
    respond(id, { disposed: true });
    return;
  }
  if (method === 'cancel') {
    cancel(params, id);
    return;
  }
  if (method === 'ping') {
    if (params.garbage) process.stdout.write('not json\n');
    respond(id, { pong: true, protocol: 1 });
    return;
  }
  if (params.garbage) process.stdout.write('not json\n');
  if (params.fail) {
    fail(id, 'operation_failed', `${method} failed${params.reason ? `: ${params.reason}` : ''}`);
    return;
  }
  if (params.crash) {
    process.stderr.write('stub crash\n');
    process.exit(3);
  }
  if (params.slow) {
    startSlow(request);
    return;
  }
  finishMethod(request);
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on('line', line => {
  if (line.trim()) handle(JSON.parse(line));
});
lines.on('close', () => {
  for (const job of jobs.values()) clearInterval(job.timer);
  process.exit(0);
});
