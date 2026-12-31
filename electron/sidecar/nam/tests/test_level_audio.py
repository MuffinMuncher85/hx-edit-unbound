"""Level audio RPCs: readiness, streaming capture, cancellation and partial-file cleanup without hardware."""

import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

import nam_level_measure
import server


class FakeStream:
    def __init__(self, **kwargs):
        self.kwargs = kwargs
        self.reads = 0

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def read(self, frames):
        self.reads += 1
        return np.full((frames, 8), 0.1, dtype='float32'), False


class ReadyTests(unittest.TestCase):
    def test_ready_checks_the_audio_device(self):
        with patch('nam_level_measure.find_device', return_value=0):
            self.assertEqual(nam_level_measure.ready(), {'ok': True})

    def test_ready_reports_a_missing_floor(self):
        with patch('nam_level_measure.find_device', side_effect=RuntimeError('The Floor is not a USB audio device.')):
            result = nam_level_measure.ready()
        self.assertFalse(result['ok'])
        self.assertIn('USB audio device', result['error'])

    def test_ready_does_not_raise_for_missing_packages(self):
        with patch('nam_level_measure.find_device', return_value=0), patch.dict(
            'sys.modules', {'soundfile': None}
        ):
            result = nam_level_measure.ready()
        self.assertFalse(result['ok'])


class RecordTests(unittest.TestCase):
    def record(self, seconds=4.0, keep=None, cancelled=None, started=None):
        with patch('nam_level_measure.find_device', return_value=0), patch('sounddevice.InputStream', FakeStream):
            return nam_level_measure.guitar_level(seconds, keep, started, cancelled)

    def test_streams_the_guitar_and_keeps_a_two_second_excerpt(self):
        with tempfile.TemporaryDirectory() as folder:
            keep = Path(folder, 'take.wav')
            started = []
            result = self.record(4.0, keep, started=lambda: started.append(True))
            self.assertTrue(result['ok'])
            self.assertTrue(result['kept'])
            self.assertEqual(started, [True])
            self.assertTrue(keep.is_file())
            self.assertLessEqual(abs(result['peak'] - (-20.0)), 0.2)

    def test_cancellation_returns_no_kept_take(self):
        with tempfile.TemporaryDirectory() as folder:
            keep = Path(folder, 'take.wav')
            calls = []

            def cancelled():
                calls.append(True)
                return len(calls) > 1

            result = self.record(4.0, keep, cancelled=cancelled)
            self.assertFalse(result['ok'])
            self.assertEqual(result['error'], 'Cancelled.')
            self.assertFalse(keep.exists())

    def test_a_short_silent_recording_is_reported(self):
        with tempfile.TemporaryDirectory() as folder:
            keep = Path(folder, 'take.wav')
            with patch('nam_level_measure.find_device', return_value=0), patch(
                'sounddevice.InputStream', FakeStream
            ), patch('numpy.full', lambda shape, value, **kwargs: np.zeros(shape, dtype='float32')):
                result = nam_level_measure.guitar_level(1.0, keep)
            self.assertFalse(result['ok'])
            self.assertIn('Not enough playing', result['error'])
            self.assertFalse(keep.exists())


class LevelRpcTests(unittest.TestCase):
    def test_record_params_are_validated(self):
        instance = server.NamServer(io.StringIO(''), io.StringIO(''))
        with self.assertRaises(server.RpcError):
            instance.level_record(server.Job('r1', 'level_record'), {'seconds': 0.5})
        with self.assertRaises(server.RpcError):
            instance.level_record(server.Job('r2', 'level_record'), {'seconds': 5, 'keepPath': 'relative.wav'})

    def test_cancelled_record_removes_the_partial_take(self):
        with tempfile.TemporaryDirectory() as folder:
            keep = Path(folder, 'take.wav')
            instance = server.NamServer(io.StringIO(''), io.StringIO(''))
            job = server.Job('record-1', 'level_record')

            def fake_record(seconds, keep, started, cancelled):
                started()
                Path(keep).write_bytes(b'partial')
                return {'ok': False, 'error': 'Cancelled.'}

            with patch('nam_level_measure.guitar_level', fake_record):
                with self.assertRaises(server.Cancelled):
                    instance.level_record(job, {'seconds': 5, 'keepPath': str(keep)})
            self.assertFalse(keep.exists())

    def test_ready_rpc_returns_the_failure_object(self):
        instance = server.NamServer(io.StringIO(''), io.StringIO(''))
        with patch('nam_level_measure.ready', return_value={'ok': False, 'error': 'No Floor audio.'}):
            self.assertEqual(instance.level_ready({}), {'ok': False, 'error': 'No Floor audio.'})


if __name__ == '__main__':
    unittest.main()
