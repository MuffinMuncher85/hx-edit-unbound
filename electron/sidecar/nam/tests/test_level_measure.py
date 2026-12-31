"""Measurement helpers stay testable without a Floor: loudness, excerpts and the serve protocol."""

import io
import json
import unittest
from unittest.mock import patch

import numpy as np

import nam_level_measure


class LoudnessTests(unittest.TestCase):
    def test_the_standard_reference_tones(self):
        t = np.arange(48000 * 5) / 48000
        self.assertAlmostEqual(nam_level_measure.loudness(np.sin(2 * np.pi * 1000 * t)), -3.01, delta=0.05)
        self.assertAlmostEqual(nam_level_measure.loudness(0.1 * np.sin(2 * np.pi * 1000 * t)), -23.01, delta=0.05)
        stereo = np.stack([0.1 * np.sin(2 * np.pi * 1000 * t)] * 2, axis=1)
        self.assertAlmostEqual(nam_level_measure.loudness(stereo), -20.0, delta=0.05)

    def test_silence_and_gating(self):
        self.assertEqual(nam_level_measure.loudness(np.zeros(48000 * 2)), float('-inf'))
        self.assertEqual(nam_level_measure.loudness(np.zeros(1000)), float('-inf'))
        t = np.arange(48000 * 4) / 48000
        tone = 0.1 * np.sin(2 * np.pi * 1000 * t)
        padded = np.concatenate([tone, np.zeros(48000 * 4)])
        self.assertAlmostEqual(nam_level_measure.loudness(padded), nam_level_measure.loudness(tone), delta=0.3)


class MeasurerTests(unittest.TestCase):
    def test_serve_answers_one_line_per_request(self):
        good = {'ok': True, 'lufs': -12.0, 'peak': -6.0, 'rms': -15.0, 'returned': -6.0, 'seconds': 2.0}
        silent = dict(good, lufs=float('-inf'), peak=-90.0)
        nothing = dict(silent, returned=-90.0)
        answers = [good, silent, nothing]
        out = io.StringIO()
        with patch('nam_level_measure.measure', lambda *args: answers.pop(0)):
            nam_level_measure.serve(
                io.StringIO('{"di": "x.wav"}\n\n{"di": "x.wav"}\n{"di": "x.wav"}\nnot json\n'), out
            )
        lines = [json.loads(line) for line in out.getvalue().splitlines()]
        self.assertEqual(lines[0]['lufs'], -12.0)
        self.assertTrue(lines[1]['silent'])
        self.assertTrue(lines[2]['setup'])
        self.assertFalse(lines[3]['ok'])
        self.assertEqual(len(lines), 4)

    def test_the_kept_take_is_steady_playing_at_its_middle_loudness(self):
        rate = 1000
        quiet, loud, silence = np.full(3000, 0.05), np.full(3000, 0.5), np.zeros(3000)
        middle = np.full(3000, 0.2)
        take = nam_level_measure.typical_take(np.concatenate([silence, quiet, middle, loud, silence]), 2.0, rate)
        self.assertEqual(len(take), 2000)
        self.assertTrue(np.all(take > 0))
        self.assertAlmostEqual(float(np.median(take)), 0.2)

    def test_serve_measures_the_guitar_level_on_request(self):
        out = io.StringIO()

        def recording(seconds, keep=None, started=None):
            started()
            return {'ok': True, 'peak': -21.0, 'seconds': seconds}

        with patch('nam_level_measure.guitar_level', recording):
            nam_level_measure.serve(io.StringIO('{"mode": "guitar", "seconds": 10}\n'), out)
        lines = [json.loads(line) for line in out.getvalue().splitlines()]
        self.assertEqual(lines[0], {'recording': True})
        self.assertEqual(lines[1]['peak'], -21.0)

    def test_ready_checks_audio_imports_and_the_device(self):
        out = io.StringIO()
        with patch('nam_level_measure.find_device', lambda *args: 0):
            nam_level_measure.serve(io.StringIO('{"mode": "ready"}\n'), out)
        self.assertEqual(json.loads(out.getvalue()), {'ok': True})


if __name__ == '__main__':
    unittest.main()
