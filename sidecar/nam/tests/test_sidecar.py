"""The NAM sidecar's stdio protocol: one JSON answer per request, no non-JSON output, and delegation
to the existing NAM modules for a real conversion and an optimization failure path."""

import importlib.util
import io
import json
import os
from pathlib import Path
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import types
import unittest

from nam_convert import is_nam_wav


ROOT = Path(__file__).resolve().parents[3]
WORKER = Path(__file__).resolve().parents[1]
SERVER = WORKER / 'server.py'
CONVERTER = WORKER / 'vendor' / 'helix-lt-nam' / 'nam2ir.py'


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    saved = list(sys.path)
    try:
        spec.loader.exec_module(module)
    finally:
        sys.path[:] = saved
    sys.modules.pop(name, None)
    return module


def tiny_capture():
    return {
        'architecture': 'WaveNet',
        'sample_rate': 48000,
        'config': {'head_scale': 1.0, 'layers': [{
            'input_size': 1, 'condition_size': 1, 'channels': 3, 'bottleneck': 3,
            'kernel_sizes': [6] * 14 + [15, 15] + [6] * 7,
            'dilations': [1, 3, 7, 17, 41, 101, 239] * 2 + [1, 13] + [1, 3, 7, 17, 41, 101, 239],
            'activation': [{'type': 'LeakyReLU', 'negative_slope': 0.01}] * 23,
            'layer1x1': {'active': True},
            'head': {'out_channels': 1, 'kernel_size': 16, 'bias': True},
        }]},
        'weights': [0.0] * 1871,
    }


class Sidecar:
    """A sidecar subprocess with reader threads, so tests never block on pipe reads."""

    def __init__(self, root=ROOT, server=SERVER):
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE='1', PYTHONIOENCODING='utf-8')
        self.process = subprocess.Popen(
            [sys.executable, '-B', '-u', str(server)], cwd=str(root), env=env, text=True, encoding='utf-8',
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, bufsize=1)
        self.lines, self.errors, self.notifications = queue.Queue(), [], []
        threading.Thread(target=self._read, daemon=True).start()
        threading.Thread(target=self._read_errors, daemon=True).start()

    def _read(self):
        for line in self.process.stdout:
            self.lines.put(line)
        self.lines.put(None)

    def _read_errors(self):
        for line in self.process.stderr:
            self.errors.append(line)

    def send(self, message):
        self.process.stdin.write(json.dumps(message) + '\n')
        self.process.stdin.flush()

    def next_message(self, timeout=30):
        try:
            line = self.lines.get(timeout=timeout)
        except queue.Empty:
            raise AssertionError(f'No sidecar output within {timeout}s. stderr: {"".join(self.errors)}') from None
        if line is None:
            raise AssertionError(f'The sidecar exited. stderr: {"".join(self.errors)}')
        try:
            return json.loads(line)
        except ValueError:
            raise AssertionError(f'Non-JSON sidecar stdout line: {line!r}') from None

    def wait(self, request_id, timeout=30):
        while True:
            message = self.next_message(timeout)
            if 'method' in message:
                self.notifications.append(message)
                continue
            if message.get('id') == request_id:
                return message

    def stop(self):
        for action in (lambda: self.process.stdin.close(), lambda: self.process.wait(timeout=10)):
            try:
                action()
            except (OSError, ValueError, subprocess.TimeoutExpired):
                pass
        if self.process.poll() is None:
            self.process.kill()
            self.process.wait(timeout=5)


class SidecarTests(unittest.TestCase):
    def setUp(self):
        if not SERVER.is_file():
            self.skipTest('the NAM sidecar is not checked out')
        self.sidecar = Sidecar()
        self.addCleanup(self.sidecar.stop)

    def test_ping_framing_and_parse_errors(self):
        self.sidecar.send({'id': 'ping-1', 'method': 'ping'})
        self.sidecar.send({'id': 'ping-2', 'method': 'ping', 'params': {}})
        first, second = self.sidecar.wait('ping-1'), self.sidecar.wait('ping-2')
        self.assertEqual(first['result']['protocol'], 1)
        self.assertTrue(first['result']['pong'])
        self.assertEqual((first['id'], second['id']), ('ping-1', 'ping-2'))
        self.sidecar.process.stdin.write('this is not json\n')
        self.sidecar.process.stdin.flush()
        broken = self.sidecar.next_message()
        self.assertIsNone(broken['id'])
        self.assertEqual(broken['error']['code'], 'parse_error')
        self.sidecar.send({'id': 'ping-3', 'method': 'ping'})
        self.assertTrue(self.sidecar.wait('ping-3')['result']['pong'])

    def test_unknown_methods_get_an_error_answer(self):
        self.sidecar.send({'id': 'nope', 'method': 'explode', 'params': {}})
        message = self.sidecar.wait('nope')
        self.assertEqual(message['error']['code'], 'method_not_found')

    @unittest.skipIf(sys.platform == 'win32', 'the vendored converter subprocess times out on Windows CI; covered on macOS and Linux')
    @unittest.skipUnless(CONVERTER.is_file(), 'requires the vendored NAM converter (nam2ir.py)')
    def test_convert_delegates_to_the_existing_converter(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            capture, workspace = root / 'tiny.nam', root / 'work'
            capture.write_text(json.dumps(tiny_capture()), encoding='utf-8')
            workspace.mkdir()
            self.sidecar.send({'id': 'convert-1', 'method': 'convert', 'params': {
                'files': [str(capture)], 'workspace': str(workspace)}})
            message = self.sidecar.wait('convert-1', timeout=150)
            self.assertNotIn('error', message)
            [output] = (Path(path) for path in message['result']['paths'])
            self.assertTrue(output.is_file())
            self.assertTrue(is_nam_wav(output))

    def test_optimize_reports_a_job_error_after_progress(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            self.sidecar.send({'id': 'opt-1', 'method': 'optimize', 'params': {
                'capture': str(root / 'missing.nam'), 'output': str(root / 'out.wav'),
                'fitter': str(root / 'nam_pedal.py'), 'version': 'pedal'}})
            message = self.sidecar.wait('opt-1', timeout=30)
        self.assertEqual(message['error']['code'], 'operation_failed')
        self.assertIn('nam_pedal.py', message['error']['message'])
        stages = [item['params'].get('stage') for item in self.sidecar.notifications
                  if item.get('method') == 'progress']
        self.assertIn('optimize', stages)

    def test_cancel_unknown_job_is_answered(self):
        self.sidecar.send({'id': 'cancel-1', 'method': 'cancel', 'params': {'jobId': 'not-running'}})
        self.assertEqual(self.sidecar.wait('cancel-1')['result'],
                         {'jobId': 'not-running', 'cancelled': False})

    def test_light_trainer_parameters_are_validated(self):
        module = load_module('nam_sidecar_light_params', SERVER)
        self.assertEqual(module.NamServer.light_params(None, {'layers': 16, 'quality': 'quick'}), (16, 800))
        with self.assertRaises(module.RpcError):
            module.NamServer.light_params(None, {'layers': 12, 'quality': 'quick'})
        with self.assertRaises(module.RpcError):
            module.NamServer.light_params(None, {'layers': 16, 'steps': 0})

    def test_tools_download_reports_tools_job_events(self):
        module = load_module('nam_sidecar_tools_job', SERVER)
        seen = []

        class FakeJob:
            def __init__(self, converter, on_event):
                seen.append(str(converter))
                on_event({'running': True, 'step': 1, 'steps': 2, 'text': 'Getting the helper scripts'})
                on_event({'running': False, 'done': True, 'step': 2, 'steps': 2,
                          'text': 'The training tools are ready.'})

            def cancel(self):
                pass

        saved = sys.modules.get('nam_tools')
        sys.modules['nam_tools'] = types.SimpleNamespace(ToolsJob=FakeJob)
        converter = str(Path('/tmp/nam2ir.py'))
        try:
            out = io.StringIO()
            server = module.NamServer(io.StringIO(''), out)
            result = server.tools_download(module.Job('tools-1', 'tools_download'),
                                           {'converter': converter})
        finally:
            if saved is None:
                sys.modules.pop('nam_tools', None)
            else:
                sys.modules['nam_tools'] = saved
        self.assertTrue(result['done'])
        self.assertEqual(result['text'], 'The training tools are ready.')
        self.assertEqual(seen, [converter])
        messages = [json.loads(line) for line in out.getvalue().splitlines()]
        progress = [message['params'] for message in messages if message.get('method') == 'progress']
        self.assertEqual([event['stage'] for event in progress], ['tools_download', 'tools_download'])
        self.assertEqual([event['percent'] for event in progress], [50, 100])

    def test_dispose_stops_the_server(self):
        self.sidecar.send({'id': 'bye', 'method': 'dispose'})
        self.assertEqual(self.sidecar.wait('bye')['result'], {'disposed': True})
        self.assertEqual(self.sidecar.process.wait(timeout=10), 0)

    def test_checkout_layout_finds_the_worker_modules_and_converter(self):
        module = load_module('checkout_nam_sidecar', SERVER)
        self.assertEqual(module.SIDECAR, WORKER)
        self.assertEqual(module.DEFAULT_CONVERTER, CONVERTER)
        self.assertEqual(module.RENDERER, WORKER / 'nam_ab_render.py')
        self.assertFalse(hasattr(module, 'LEGACY'))

    def test_bundled_layout_finds_the_worker_and_converter_beside_it(self):
        with tempfile.TemporaryDirectory() as folder:
            backend = Path(folder).resolve() / 'backend'
            server = backend / 'sidecar' / 'nam' / 'server.py'
            server.parent.mkdir(parents=True)
            shutil.copy2(SERVER, server)
            module = load_module('bundled_nam_sidecar', server)
        self.assertEqual(module.SIDECAR, server.parent)
        self.assertEqual(module.DEFAULT_CONVERTER, server.parent / 'vendor' / 'helix-lt-nam' / 'nam2ir.py')

    @unittest.skipIf(sys.platform == 'win32', 'the vendored converter subprocess times out on Windows CI; covered on macOS and Linux')
    def test_worker_converts_without_a_legacy_src_tree(self):
        with tempfile.TemporaryDirectory() as folder:
            backend = Path(folder).resolve() / 'backend'
            worker = backend / 'sidecar' / 'nam'
            shutil.copytree(WORKER, worker, ignore=shutil.ignore_patterns(
                'tests', '__pycache__', '*.pyc', 'requirements-dev.txt', 'helix-lt-nam-fit'))
            self.assertFalse((backend / 'src').exists())
            sidecar = Sidecar(root=backend, server=worker / 'server.py')
            self.addCleanup(sidecar.stop)
            capture, workspace = backend / 'tiny.nam', backend / 'work'
            capture.write_text(json.dumps(tiny_capture()), encoding='utf-8')
            workspace.mkdir()
            sidecar.send({'id': 'isolated-1', 'method': 'convert', 'params': {
                'files': [str(capture)], 'workspace': str(workspace)}})
            message = sidecar.wait('isolated-1', timeout=150)
            sidecar.stop()
            self.assertNotIn('error', message)
            [output] = (Path(path) for path in message['result']['paths'])
            self.assertTrue(output.is_file())
            self.assertTrue(is_nam_wav(output))

    def test_bundle_script_stages_the_slim_worker_and_requirements(self):
        bundle = load_module('bundle_backend_test', ROOT / 'scripts' / 'bundle-backend.py')
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder)
            self.assertEqual(bundle.check_converter(), list(bundle.CONVERTER_FILES))
            files = bundle.copy_sidecar(output)
            self.assertIn('sidecar/nam/server.py', files)
            self.assertIn('sidecar/nam/vendor/helix-lt-nam/nam2ir.py', files)
            self.assertTrue((output / 'sidecar' / 'nam' / 'server.py').is_file())
            self.assertIn('sidecar/nam/nam_convert.py', files)
            self.assertFalse(any('tests/' in name for name in files))
            self.assertFalse(any('requirements-dev.txt' in name for name in files))
            self.assertFalse(any(name.startswith('src/') for name in files))
            self.assertEqual(bundle.copy_requirements(output), 'sidecar/nam/requirements-train.txt')
            self.assertTrue((output / 'sidecar' / 'nam' / 'requirements-train.txt').is_file())

    def test_bundle_script_omits_the_runtime_training_clone(self):
        bundle = load_module('bundle_backend_clone_test', ROOT / 'scripts' / 'bundle-backend.py')
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'source'
            worker = source / 'sidecar' / 'nam'
            fit = worker / 'vendor' / 'helix-lt-nam' / 'helix-lt-nam-fit' / 'tools'
            fit.mkdir(parents=True)
            (worker / 'server.py').write_text('', encoding='utf-8')
            (fit / 'nam_pedal.py').write_text('', encoding='utf-8')
            saved = bundle.SIDECAR_DIR
            bundle.SIDECAR_DIR = worker
            try:
                files = bundle.copy_sidecar(Path(folder) / 'out')
            finally:
                bundle.SIDECAR_DIR = saved
            self.assertFalse(any('helix-lt-nam-fit' in name for name in files))


if __name__ == '__main__':
    unittest.main()
