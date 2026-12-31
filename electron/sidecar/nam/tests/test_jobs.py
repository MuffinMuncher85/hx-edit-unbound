"""Worker job orchestration: success, cancellation and terminal-event handling without training tools."""

import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import nam_optimize
import server

WORKER = Path(__file__).resolve().parents[1]


class FakeProcess:
    def __init__(self, output, *, kill_hook=None):
        self.output = output
        self.killed = False
        self.kill_hook = kill_hook

    def kill(self):
        self.killed = True
        if self.kill_hook:
            self.kill_hook()

    def communicate(self):
        return self.output, None


class RenderTests(unittest.TestCase):
    def test_render_spec_keeps_supported_options(self):
        spec = server.NamServer.render_spec(
            None,
            {
                'fitter': 'fit.py',
                'capture': 'capture.nam',
                'version': 'pedal.wav',
                'source': 'source.wav',
                'out': 'out',
                'start': 1,
                'seconds': 2,
                'peak': -3,
                'ignored': True,
            },
        )
        self.assertEqual(
            spec,
            {
                'fitter': 'fit.py',
                'capture': 'capture.nam',
                'version': 'pedal.wav',
                'source': 'source.wav',
                'out': 'out',
                'start': 1,
                'seconds': 2,
                'peak': -3,
            },
        )

    def test_render_answer_reads_the_last_json_line(self):
        self.assertEqual(server.render_answer('log\n{"ok": true, "difference": 1.2}\n'), {'ok': True, 'difference': 1.2})
        with self.assertRaisesRegex(RuntimeError, 'render failed'):
            server.render_answer('{"ok": false, "error": "the render failed"}')
        with self.assertRaisesRegex(RuntimeError, 'no json'):
            server.render_answer('no json')

    def test_render_uses_the_training_python_and_returns_the_match(self):
        answers = json.dumps({'ok': True, 'originalLufs': -18.0, 'pedalLufs': -18.0, 'difference': 0.0}) + '\n'
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            fitter, capture = root / 'nam_pedal.py', root / 'capture.nam'
            fitter.write_text('', encoding='utf-8')
            capture.write_text('{}', encoding='utf-8')
            process = FakeProcess(answers)
            instance = server.NamServer(io.StringIO(), io.StringIO())
            job = server.Job('render-1', 'render')
            with patch.object(instance, 'training_python', return_value=sys.executable), patch(
                'server.subprocess.Popen', return_value=process
            ) as popen:
                result = instance.render(
                    job,
                    {
                        'fitter': str(fitter),
                        'capture': str(capture),
                        'version': str(root / 'pedal.wav'),
                        'source': str(root / 'source.wav'),
                        'out': str(root / 'out'),
                    },
                )
        self.assertTrue(result['ok'])
        self.assertEqual(result['difference'], 0.0)
        command = popen.call_args[0][0]
        self.assertEqual(command[0], sys.executable)
        self.assertEqual(command[1:5], ['-u', '-B', '-X', 'utf8'])
        self.assertEqual(command[5], str(WORKER / 'nam_ab_render.py'))

    def test_cancelled_render_kills_its_child(self):
        process = FakeProcess('')
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            fitter, capture = root / 'nam_pedal.py', root / 'capture.nam'
            fitter.write_text('', encoding='utf-8')
            capture.write_text('{}', encoding='utf-8')
            instance = server.NamServer(io.StringIO(), io.StringIO())
            job = server.Job('render-2', 'render')
            job.cancelled = True
            with patch.object(instance, 'training_python', return_value=sys.executable), patch(
                'server.subprocess.Popen', return_value=process
            ):
                with self.assertRaises(server.Cancelled):
                    instance.render(
                        job,
                        {
                            'fitter': str(fitter),
                            'capture': str(capture),
                            'version': str(root / 'pedal.wav'),
                            'source': str(root / 'source.wav'),
                            'out': str(root / 'out'),
                        },
                    )
        self.assertTrue(process.killed)


class OptimizeTests(unittest.TestCase):
    def test_optimize_reports_the_job_state_and_its_converter_id(self):
        seen = []

        class FakeJob:
            def __init__(self, refine, capture, output, layers, steps, on_event):
                seen.append((refine, capture, output))
                on_event({'step': 1, 'steps': 2, 'best': 0.1})
                on_event({'done': True, 'esr': 0.02})

            def cancel(self):
                pass

        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            fitter, capture = root / 'nam_pedal.py', root / 'capture.nam'
            fitter.write_text('fit', encoding='utf-8')
            capture.write_text('{}', encoding='utf-8')
            instance = server.NamServer(io.StringIO(), io.StringIO())
            job = server.Job('opt-1', 'optimize')
            with patch.object(nam_optimize, 'OptimizeJob', FakeJob):
                result = instance.optimize(
                    job,
                    {
                        'capture': str(capture),
                        'output': str(root / 'out.wav'),
                        'fitter': str(fitter),
                        'version': 'pedal',
                    },
                )
        self.assertTrue(result['done'])
        self.assertEqual(result['esr'], 0.02)
        self.assertEqual(result['path'], str(Path(folder) / 'out.wav'))
        self.assertTrue(result['converter'].startswith('nam_pedal '))
        self.assertEqual(seen[0][0], fitter)


if __name__ == '__main__':
    unittest.main()
