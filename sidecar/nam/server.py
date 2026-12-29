"""Line-delimited JSON-RPC over stdio for the NAM operations that still need Python.

The worker owns its dependency closure beside this file: convert and measure run in this process,
optimize and render find the training Python exactly as those modules do. Only protocol messages
go to stdout; everything else (including library print output) goes to stderr.
"""

import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading

SIDECAR = Path(__file__).resolve().parent
ROOT = SIDECAR.parents[1]


# The converter stays in lib/nam in a checkout and is staged in lib/nam beside the worker in a bundle.
DEFAULT_CONVERTER = ROOT / 'lib' / 'nam' / 'nam2ir.py'
RENDERER = SIDECAR / 'nam_ab_render.py'
PROTOCOL_VERSION = 1
JOB_METHODS = ('convert', 'optimize', 'render', 'measure', 'tools_download', 'level_ready', 'level_record')


class RpcError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code, self.message = code, message


class Cancelled(Exception):
    pass


def text(value, name):
    if not isinstance(value, str) or not value:
        raise RpcError('invalid_params', f'params.{name} must be a non-empty string.')
    return value


def number(params, name, default):
    value = params.get(name, default)
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise RpcError('invalid_params', f'params.{name} must be a number or null.')
    return float(value)


def path_list(params, name):
    value = params.get(name)
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        raise RpcError('invalid_params', f'params.{name} must be an array of paths.')
    return value


def progress_event(job, event):
    payload = {'jobId': job.job_id, 'stage': job.stage}
    payload.update(event)
    steps, step = event.get('steps'), event.get('step')
    if isinstance(steps, int) and steps > 0 and isinstance(step, int):
        payload['percent'] = round(100 * step / steps)
    return payload


class Job:
    """One running operation. cancel() is cooperative: modules that spawn tools are interrupted,
    convert and measure are allowed to finish and are then reported as cancelled."""

    def __init__(self, job_id, stage):
        self.job_id, self.stage = job_id, stage
        self.handle = None
        self.cancelled = False

    def cancel(self):
        self.cancelled = True
        if self.handle is not None:
            self.handle.cancel()


class NamServer:
    def __init__(self, source, out):
        self.source, self.out = source, out
        self.lock = threading.Lock()
        self.jobs = {}
        self.threads = []
        self.stopping = False
        self.counter = 0

    def serve(self):
        for line in self.source:
            if not line.strip():
                continue
            try:
                request = json.loads(line)
            except ValueError as error:
                self.respond(None, error=RpcError('parse_error', f'Invalid JSON: {error}'))
                continue
            if not isinstance(request, dict):
                self.respond(None, error=RpcError('invalid_request', 'A request must be a JSON object.'))
                continue
            self.handle_request(request)
            if self.stopping:
                break
        if not self.stopping:
            self.wait_for_jobs()

    def wait_for_jobs(self):
        """A closed stdin ends the read loop, not operations already accepted."""
        while True:
            with self.lock:
                threads = [thread for thread in self.threads if thread.is_alive()]
            if not threads:
                return
            for thread in threads:
                thread.join(timeout=0.1)

    def handle_request(self, request):
        request_id, method, params = request.get('id'), request.get('method'), request.get('params')
        if not isinstance(method, str):
            self.respond(request_id, error=RpcError('invalid_request', 'The request has no method.'))
            return
        if params is None:
            params = {}
        if not isinstance(params, dict):
            self.respond(request_id, error=RpcError('invalid_params', 'params must be a JSON object.'))
            return
        if method in JOB_METHODS:
            self.start_job(request_id, method, params)
        elif method == 'ping':
            self.respond(request_id, result={'pong': True, 'protocol': PROTOCOL_VERSION,
                                              'name': 'hx-edit-unbound-nam-sidecar'})
        elif method == 'cancel':
            self.cancel_job(request_id, params)
        elif method == 'dispose':
            self.dispose(request_id)
        else:
            self.respond(request_id, error=RpcError('method_not_found', f'Unknown method: {method}'))

    def start_job(self, request_id, method, params):
        with self.lock:
            self.counter += 1
            fallback = request_id if request_id is not None else f'job-{self.counter}'
            job = Job(str(params.get('jobId') or fallback), method)
            self.jobs[job.job_id] = job
        thread = threading.Thread(target=self.run_job, args=(request_id, params, job), daemon=True)
        with self.lock:
            self.threads.append(thread)
        thread.start()

    def run_job(self, request_id, params, job):
        try:
            self.emit(job, {'percent': 0, 'message': 'Starting'})
            result = self.dispatch(job, params)
            if job.cancelled:
                raise Cancelled('Cancelled.')
            self.emit(job, {'done': True, 'percent': 100})
            self.respond(request_id, result=result)
        except Cancelled as error:
            self.respond(request_id, error=RpcError('cancelled', str(error) or 'Cancelled.'))
        except RpcError as error:
            self.respond(request_id, error=error)
        except Exception as error:                 # one error answer per request, never a traceback on stdout
            self.respond(request_id, error=RpcError('operation_failed', f'{type(error).__name__}: {error}'))
        finally:
            with self.lock:
                self.jobs.pop(job.job_id, None)
                thread = threading.current_thread()
                if thread in self.threads:
                    self.threads.remove(thread)

    def dispatch(self, job, params):
        if job.stage == 'convert':
            return self.convert(params)
        if job.stage == 'measure':
            return self.measure(params)
        if job.stage == 'level_ready':
            return self.level_ready(params)
        if job.stage == 'level_record':
            return self.level_record(job, params)
        if job.stage == 'optimize':
            return self.optimize(job, params)
        if job.stage == 'tools_download':
            return self.tools_download(job, params)
        return self.render(job, params)

    def convert(self, params):
        files, workspace = path_list(params, 'files'), text(params.get('workspace'), 'workspace')
        converter = Path(text(params.get('converter') or str(DEFAULT_CONVERTER), 'converter'))
        from nam_convert import convert_batch
        paths = convert_batch(files, workspace, converter)
        return {'paths': paths, 'entries': [{'path': path} for path in paths]}

    def measure(self, params):
        di_path = text(params.get('diPath'), 'diPath')
        start, seconds = number(params, 'start', 20.0), number(params, 'seconds', 2.0)
        peak = number(params, 'peak', -6.0)
        from nam_level_measure import checked, measure
        return checked(measure(di_path, start, seconds, peak))

    def level_ready(self, params):
        from nam_level_measure import ready
        return ready()

    def level_record(self, job, params):
        seconds = number(params, 'seconds', 10.0)
        if seconds is None or not 1.0 <= seconds <= 30.0:
            raise RpcError('invalid_params', 'params.seconds must be between 1 and 30.')
        keep = params.get('keepPath')
        if keep is not None and (not isinstance(keep, str) or not keep or not Path(keep).is_absolute()):
            raise RpcError('invalid_params', 'params.keepPath must be an absolute path.')
        from nam_level_measure import guitar_level

        def started():
            self.emit(job, {'recording': True})

        result = guitar_level(seconds, keep, started, lambda: job.cancelled)
        if keep and Path(keep).exists():
            if job.cancelled or result.get('error') == 'Cancelled.':
                Path(keep).unlink(missing_ok=True)
        if job.cancelled or result.get('error') == 'Cancelled.':
            raise Cancelled('Cancelled.')
        if keep and result.get('ok'):
            result['path'] = str(Path(keep))
        return result

    def render(self, job, params):
        fitter = text(params.get('fitter'), 'fitter')
        for name in ('capture', 'version', 'source', 'out'):
            text(params.get(name), name)
        python = self.training_python(Path(fitter))
        if python is None:
            import nam_light
            raise RuntimeError(nam_light.MISSING.replace('Training a lighter capture', 'Listening to a version'))
        with tempfile.TemporaryDirectory(prefix='nam-render-') as folder:
            spec = Path(folder, 'spec.json')
            spec.write_text(json.dumps(self.render_spec(params)), encoding='utf-8')
            return self.run_render(job, python, spec)

    def render_spec(self, params):
        keys = ('fitter', 'capture', 'version', 'source', 'out', 'start', 'seconds', 'peak')
        return {key: params[key] for key in keys if key in params}

    def run_render(self, job, python, spec):
        import nam_light
        command = [python, '-u', '-B', '-X', 'utf8', str(RENDERER), str(spec)]
        process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding='utf-8',
                                   errors='replace', creationflags=nam_light.NO_WINDOW)
        job.handle = process
        if job.cancelled:
            process.kill()
        try:
            output, _ = process.communicate()
        finally:
            job.handle = None
        if job.cancelled:
            raise Cancelled('Cancelled.')
        return render_answer(output)

    def optimize(self, job, params):
        capture, output = text(params.get('capture'), 'capture'), text(params.get('output'), 'output')
        converter = Path(text(params.get('converter') or str(DEFAULT_CONVERTER), 'converter'))
        version = str(params.get('version') or 'pedal')
        handle, finished, state, converter_id = self.optimize_job(
            job, params, converter, capture, output, version)
        job.handle = handle
        if job.cancelled:
            handle.cancel()
        finished.wait()
        return self.optimize_result(job, output, state, converter_id)

    def optimize_job(self, job, params, converter, capture, output, version):
        import nam_optimize
        finished, state = threading.Event(), {}

        def on_event(event):
            state.update(event)
            self.emit(job, dict(event))
            if event.get('done') or event.get('error'):
                finished.set()

        refine, handle = self.optimize_handle(params, converter, capture, output, version, on_event)
        return handle, finished, state, nam_optimize.converter_id(refine)

    def optimize_handle(self, params, converter, capture, output, version, on_event):
        import nam_light
        import nam_optimize
        if params.get('layers') is not None:
            layers, steps = self.light_params(params)
            refine = nam_optimize.light_trainer(converter)
            return refine, nam_light.LightJob(refine, capture, output, layers, steps, on_event)
        if version in ('light16', 'light14'):
            layers = nam_optimize.LAYER_VERSIONS[version][0]
            refine = nam_optimize.light_trainer(converter)
            handle = nam_light.LightJob(refine, capture, output, layers, nam_light.STEPS['standard'], on_event)
            return refine, handle
        if version == 'pedal':
            refine = Path(params['fitter']) if params.get('fitter') else nam_optimize.fitter_path(converter)
            # OptimizeJob reads its step count from nam_pedal's output; LightJob's constructor still
            # wants the unused layer/step arguments in this tree.
            return refine, nam_optimize.OptimizeJob(refine, capture, output, 0, 0, on_event)
        raise RpcError('invalid_params', "params.version must be 'pedal', 'light16' or 'light14'.")

    def light_params(self, params):
        import nam_light
        layers = params.get('layers')
        if isinstance(layers, bool) or not isinstance(layers, int) or layers not in nam_light.LAYERS:
            raise RpcError('invalid_params', 'params.layers must be 23, 20, 16 or 14.')
        steps = params.get('steps')
        if steps is None:
            steps = nam_light.STEPS.get(str(params.get('quality') or 'standard'))
        if isinstance(steps, bool) or not isinstance(steps, int) or steps <= 0:
            raise RpcError('invalid_params', 'params.steps must be a positive whole number.')
        return layers, steps

    def optimize_result(self, job, output, state, converter_id):
        if state.get('error'):
            if job.cancelled or state.get('cancelled'):
                raise Cancelled(str(state['error']))
            raise RuntimeError(str(state['error']))
        result = dict(state)
        result['path'] = str(output)
        result['converter'] = converter_id
        return result

    def tools_download(self, job, params):
        import nam_tools
        converter = Path(text(params.get('converter') or str(DEFAULT_CONVERTER), 'converter'))
        finished, state = threading.Event(), {}

        def on_event(event):
            state.update(event)
            self.emit(job, dict(event))
            if not event.get('running'):
                finished.set()

        handle = nam_tools.ToolsJob(converter, on_event)
        job.handle = handle
        if job.cancelled:
            handle.cancel()
        finished.wait()
        if state.get('error'):
            if job.cancelled or state.get('cancelled'):
                raise Cancelled(str(state['error']))
            raise RuntimeError(str(state['error']))
        return dict(state)

    def training_python(self, fitter):
        import nam_light
        return nam_light.training_python(fitter)

    def cancel_job(self, request_id, params):
        job_id = params.get('jobId')
        if not isinstance(job_id, str) or not job_id:
            self.respond(request_id, error=RpcError('invalid_params', 'params.jobId must be a non-empty string.'))
            return
        with self.lock:
            job = self.jobs.get(job_id)
        if job is not None:
            job.cancel()
        self.respond(request_id, result={'jobId': job_id, 'cancelled': job is not None})

    def dispose(self, request_id):
        with self.lock:
            jobs = list(self.jobs.values())
        for job in jobs:
            job.cancel()
        self.respond(request_id, result={'disposed': True})
        self.stopping = True

    def emit(self, job, event):
        self.write({'method': 'progress', 'params': progress_event(job, event)})

    def respond(self, request_id, result=None, error=None):
        message = {'id': request_id}
        if error is None:
            message['result'] = result
        else:
            message['error'] = {'code': error.code, 'message': error.message}
        try:
            self.write(message)
        except (TypeError, ValueError) as error:
            self.write({'id': request_id, 'error': {'code': 'operation_failed',
                                                    'message': f'Could not encode the result: {error}'}})

    def write(self, message):
        line = json.dumps(message, ensure_ascii=False, separators=(',', ':')) + '\n'
        with self.lock:
            self.out.write(line)
            self.out.flush()


def render_answer(output):
    answer = None
    for line in reversed(output.splitlines()):
        try:
            answer = json.loads(line)
        except ValueError:
            continue
        break
    if not isinstance(answer, dict):
        last = next((line.strip() for line in reversed(output.splitlines()) if line.strip()), '')
        raise RuntimeError(last or 'The render failed.')
    if not answer.get('ok'):
        raise RuntimeError(str(answer.get('error') or 'The render failed.'))
    return answer


def main():
    protocol_out = sys.stdout
    for stream in (protocol_out, sys.stderr):
        if hasattr(stream, 'reconfigure'):
            stream.reconfigure(encoding='utf-8', errors='replace')
    if hasattr(protocol_out, 'reconfigure'):
        protocol_out.reconfigure(newline='\n')
    sys.stdout = sys.stderr
    NamServer(sys.stdin, protocol_out).serve()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
