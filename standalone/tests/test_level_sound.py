"""Which sound device Levels plays to and records from (src/nam_level_measure.py), on each system: with a stand-in for sounddevice, so that no
device of this PC is looked for or opened."""
import io
import json
import plistlib
import sys
from types import SimpleNamespace

import editor_doubles  # noqa: F401  (it finds the editor's modules)
import numpy as np
import pytest
from hxhost import floorusb
from hxhost.editor import module

sound = module('nam_level_measure')
SPEAKERS = ('Speakers', 0, 2)
RATE = sound.RATE


class PortAudioError(Exception):
    pass


class Sound:
    """A sounddevice: devices are (name, inputs, outputs) or (name, inputs, outputs, another host API). What is played on USB 7/8 comes back
    on 1/2 at half its height, and on 7."""

    def __init__(self, api, *devices, fails=None, silent=False):
        self.PortAudioError, self.api, self.devices, self.fails, self.silent = PortAudioError, api, devices, fails, silent
        self.opened, self.played = [], None

    def query_devices(self):
        return [{'name': d[0], 'max_input_channels': d[1], 'max_output_channels': d[2], 'hostapi': n} for n, d in enumerate(self.devices)]

    def query_hostapis(self, index):
        return {'name': (*self.devices[index], self.api)[3]}

    def _open(self, device):
        self.opened.append(device)
        if self.fails:
            raise self.fails

    def playrec(self, signal, samplerate, channels, device, dtype):
        assert samplerate == RATE and channels == 8 and signal.shape[1] == 8
        self._open(device)
        self.played, out = signal, np.zeros_like(signal)
        if not self.silent:
            out[:, 0] = out[:, 1] = signal[:, 6] / 2
            out[:, 6] = signal[:, 6]
        return out

    def rec(self, frames, samplerate, channels, device, dtype):
        self._open(device)
        out = np.zeros((frames, channels), dtype)
        if not self.silent:
            out[:, 6] = 0.2 * np.sin(np.arange(frames) / 40)
        return out

    def wait(self):
        pass


@pytest.fixture
def on(monkeypatch, tmp_path):
    """on(system, a Sound, usb): usb is {card: USB ID} on Linux, and [(vendor, product)] on a Mac."""
    files = {}

    def begin(system, made, usb=()):
        monkeypatch.setattr(sound, 'SYSTEM', system)
        monkeypatch.setitem(sys.modules, 'sounddevice', made)
        monkeypatch.setitem(sys.modules, 'soundfile', SimpleNamespace(      # (not every Python that runs the tests has it)
            write=lambda file, samples, rate, subtype: files.update({file: samples}), read=lambda file, dtype, always_2d: (files[file][:, None], RATE)))
        monkeypatch.setattr(sound, 'CARDS', tmp_path / 'asound')
        if system == 'linux':
            for card, id in dict(usb).items():
                (folder := tmp_path / 'asound' / f'card{card}').mkdir(parents=True, exist_ok=True)
                (folder / 'usbid').write_text(id + '\n')
        listed = plistlib.dumps([{'idVendor': v, 'idProduct': p} for v, p in usb] + [{'IOClass': 'x'}]) if system == 'darwin' else b''
        monkeypatch.setattr(sound.subprocess, 'run', lambda command, **more: SimpleNamespace(stdout=listed))
        return made
    return begin


FLOOR, LINE6 = '0e41:4248', (0x0e41, 0x4248)
LINUX = 'Helix: USB Audio (hw:2,0)'


def test_the_id_is_the_one_the_editor_links_to():
    assert (sound.VENDOR, (sound.PRODUCT,)) == (floorusb.VENDOR, floorusb.PRODUCTS)


def devices():
    return sound.find_device(sound.DEVICE_IN, 'input'), sound.find_device(sound.DEVICE_OUT, 'output')


# -- Windows
def test_windows_takes_line_6s_driver_by_name(on):
    api = 'Windows WDM-KS'
    on('win32', Sound(api, SPEAKERS, ('Speakers (Line 6 Helix)', 0, 8, 'MME'), ('Speakers (Line 6 Helix)', 0, 8),
                      ('Digital Audio Interface (Line 6 Helix)', 2, 0), ('Digital Audio Interface (Line 6 Helix)', 8, 0)))
    assert devices() == (4, 2)
    on('win32', Sound(api, SPEAKERS))
    with pytest.raises(RuntimeError, match=r'^The Floor is not available as a USB audio device \(WDM-KS, 8 channels\)\.$'):
        devices()


# -- Linux
def test_linux_takes_the_card_with_the_floors_usb_id(on):
    others = SPEAKERS, ('default', 128, 128), ('pipewire', 64, 64), ('Helix: USB Audio (hw:1,0)', 8, 8)
    on('linux', Sound('ALSA', *others, (LINUX, 8, 8), (LINUX, 8, 8, 'JACK Audio Connection Kit')), {1: '1235:8211', 2: FLOOR})
    assert devices() == (4, 4)


@pytest.mark.parametrize('usb, made, said', [
    ({}, [('Helix: USB Audio (hw:2,0)', 8, 8), ('default', 128, 128)], 'NO_FLOOR'),
    ({2: '0e41:4249'}, [(LINUX, 8, 8)], 'NO_FLOOR'),
    ({2: FLOOR}, [('default', 128, 128), ('sysdefault', 128, 128)], 'IN_USE'),                # (PortAudio leaves out a device in use)
    ({2: FLOOR}, [(LINUX, 0, 8)], 'IN_USE'),
    ({2: FLOOR}, [('Other: USB Audio (hw:22,0)', 8, 8), ('Helix hw:2,0', 8, 8)], 'IN_USE'),
    ({2: FLOOR, 3: FLOOR}, [(LINUX, 8, 8), ('Helix: USB Audio (hw:3,0)', 8, 8)], 'SEVERAL')])
def test_linux_takes_no_other(on, usb, made, said):
    on('linux', Sound('ALSA', *made), usb)
    with pytest.raises(RuntimeError) as refused:
        devices()
    assert str(refused.value) == getattr(sound, said)


@pytest.mark.parametrize('system, there, lacks', [('linux', None, True), ('linux', 'libportaudio.so.2', False), ('darwin', None, False), ('win32', None, False)])
def test_what_a_system_lacks(monkeypatch, system, there, lacks):
    monkeypatch.setattr(sound, 'SYSTEM', system)
    monkeypatch.setattr(sound, 'find_library', lambda name: there)
    assert sound.lacking() == (sound.NO_PORTAUDIO if lacks else '')


# -- a Mac
def test_a_mac_takes_the_device_called_helix(on):
    on('darwin', Sound('Core Audio', SPEAKERS, ('BlackHole 16ch', 16, 16), ('HELIX', 8, 8)), [LINE6, (0x05ac, 1)])
    assert devices() == (2, 2)


@pytest.mark.parametrize('usb, made, said', [
    ([], [('Helix', 8, 8)], 'NO_FLOOR'),
    ([(0x0e41, 0x4249)], [('Helix', 8, 8)], 'NO_FLOOR'),
    ([LINE6, (0x0e41, 0x4249)], [('Helix', 8, 8)], 'OTHERS'),
    ([LINE6], [('Helix', 8, 8), ('Helix and speakers', 10, 10)], 'SEVERAL'),
    ([LINE6], [SPEAKERS, ('BlackHole 16ch', 16, 16)], 'IN_USE')])
def test_a_mac_takes_no_other(on, usb, made, said):
    on('darwin', Sound('Core Audio', *made), usb)
    with pytest.raises(RuntimeError) as refused:
        devices()
    assert str(refused.value) == getattr(sound, said)


def test_a_mac_whose_usb_cannot_be_listed_has_no_floor(on, monkeypatch):
    on('darwin', Sound('Core Audio', ('Helix', 8, 8)))
    for listed in (b'', b'<?xml version="1.0"?><plist><arr', plistlib.dumps({'a': 1})):
        monkeypatch.setattr(sound.subprocess, 'run', lambda command, **more: SimpleNamespace(stdout=listed))
        with pytest.raises(RuntimeError, match='was not found'):
            devices()


# -- all of a measurement
SYSTEMS = {'linux': ('ALSA', LINUX, {2: FLOOR}), 'darwin': ('Core Audio', 'Helix', [LINE6]), 'win32': ('Windows WDM-KS', sound.DEVICE_IN, ())}


def answers(*requests):
    out = io.StringIO()
    sound.serve(io.StringIO(''.join(json.dumps(request) + '\n' for request in requests)), out)
    return [json.loads(line) for line in out.getvalue().splitlines()]


@pytest.mark.parametrize('system', SYSTEMS)
def test_a_guitar_is_recorded_and_played_back_on_usb_7_and_8_only(on, tmp_path, system):
    api, name, usb = SYSTEMS[system]
    made = on(system, Sound(api, SPEAKERS, (name, 8, 8)), usb)
    take = str(tmp_path / 'take.wav')
    ready, begun, guitar, found = answers({'mode': 'ready'}, {'mode': 'guitar', 'seconds': 4, 'keep': take}, {'di': take, 'start': 0, 'seconds': 2, 'peak': None})
    assert ready == {'ok': True} and begun == {'recording': True} and guitar['ok'] and guitar['kept'] and guitar['peak'] == pytest.approx(-14, abs=0.1)
    assert found['ok'] and found['returned'] == pytest.approx(-14, abs=0.1) and found['peak'] == pytest.approx(-20, abs=0.1)
    assert made.opened == [1, (1, 1)] and not made.played[:, :6].any() and made.played[:, 6:].any()


@pytest.mark.parametrize('system', ['linux', 'darwin'])
def test_a_floor_that_does_not_open_and_one_that_is_not_heard(on, system):
    api, name, usb = SYSTEMS[system]
    on(system, Sound(api, (name, 8, 8), fails=PortAudioError('Error opening Stream: Device unavailable [PaErrorCode -9985]')), usb)
    assert answers({'mode': 'guitar', 'seconds': 4})[-1] == {'ok': False, 'error': sound.IN_USE}
    on(system, Sound(api, (name, 8, 8), silent=True), usb)
    said = answers({'mode': 'guitar', 'seconds': 4})[-1]
    assert not said['ok'] and (said['error'] == sound.NOT_HEARD) == (system == 'darwin')


def test_portaudio_that_is_missing_after_all_is_named(monkeypatch):
    monkeypatch.setattr(sound, 'SYSTEM', 'linux')
    assert sound.in_words(OSError('PortAudio library not found')) == sound.NO_PORTAUDIO and sound.in_words(OSError('x')) == 'x'
