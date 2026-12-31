"""A backup that takes the presets the Floor says are as they were from this PC: the same file as from a whole reading."""
import threading
import time
from types import SimpleNamespace

import editor_doubles  # noqa: F401, I001  (first: it keeps the editor's modules away from the user's folder)
import pytest
from editor_doubles import no_local_captures, no_real_links, no_user_settings  # noqa: F401  (guards)
from fakefloor.floor import StoredPreset
from hxhost import floorbackup, hxbackup, iruse
from hxhost.area_library import ASKING, PRESETS, LibraryArea
from hxhost.notices import Notice, PresetStored
from hxhost.presetkeep import FILES, PresetKeep, sums_of
from hxhost.protocol import K, Lib, N
from hxhost.session import Hooks
from test_area_files import Rig, tuned
from test_preset_keep import Tool


class Known(Rig):
    """The files' rig, with the parts of the library that know the presets."""

    def __init__(self, folder):
        self.tool, self.asked, self.sums = Tool(), 0, lambda: None
        super().__init__(folder)
        self.until(lambda: self.files.session.view.connected and self.files.session.view.preset)
        self.keep, self.gone = PresetKeep(folder / 'presets.bin'), threading.Event()
        self.use = iruse.IrUse(self.jobs, self.files._catalog, lambda model: False, lambda: (), lambda: None, self._sums, self.keep)
        self.files.session.hooks.stored.append(self.use.stored)
        shelf = object.__new__(LibraryArea)             # (how it hears of what is stored)
        shelf._use = self.use
        self.files.session.hooks.heard.append(shelf._heard_first)
        self.files.session.hooks.notice.append(shelf._heard)
        self.files._known = self._known

    def _sums(self, client, gone):
        self.asked += 1
        if not self.tool.there:
            return None
        said = sums_of(self.tool.says(self.fake))
        self.tool.then()
        return None if gone.is_set() else said

    def _known(self, stop, told):
        told(ASKING)
        return self.use.known(self.files.session.client, stop)

    def come(self):
        """A connection: afterwards the copies are on this PC."""
        self.use.arrive(self.files.session.client, self.gone)
        self.until(lambda: self.use.complete)
        self.until(lambda: len(self.keep.read()) == sum(blob is not None for blob in self.use._found.values()))
        self.asked = 0
        return self

    def reads(self):
        return [(p[K.SETLIST], p[K.PRESET]) for _, cmd, p in list(self.fake.requests) if cmd == Lib.READ_PRESET]

    def backup(self, name):
        """(the file, the places read for it, what was said)"""
        path, before = self.folder / name, len(self.reads())
        said = self.pick('backup', path)
        self.until(lambda: not self.files._running.locked())
        return path.read_bytes() if path.exists() else None, self.reads()[before:], said

    def same_as_whole(self, data):
        self.tool.there = False
        whole, reads, _ = self.backup('whole.hxb')
        assert len(set(reads)) == 128 * len(self.fake.setlists) and whole == data
        self.tool.there = True


@pytest.fixture
def rig(tmp_path, monkeypatch):
    monkeypatch.setattr(iruse, 'QUIET', 0.0)
    monkeypatch.setattr(floorbackup, 'time', SimpleNamespace(time=lambda: 1.8e9))
    made = Known(tmp_path)
    yield made
    made.gone.set()
    made.use.leave()
    made.end()


def tell(rig, *spot):
    seen = rig.use._writes
    rig.fake._tell(N.PRESET_STORED, {K.ORIGIN: 1, K.GROUP: 1, K.SUBKIND: 3, K.DATA: {K.SETLIST: spot[0], K.PRESET: spot[1], 0x74: 0}})
    rig.until(lambda: rig.use._writes > seen)


def test_nothing_changed(rig):
    data, reads, said = rig.come().backup('a.hxb')
    assert reads == [] and rig.asked == 1 and said[0] == ASKING and 'Backup made: 6 presets' in said[-1]
    rig.same_as_whole(data)


def test_nothing_kept(rig):
    rig.come()
    rig.keep._file.unlink()
    data, reads, _ = rig.backup('a.hxb')
    assert sorted(reads) == sorted(rig.fake.presets)
    rig.same_as_whole(data)


def test_what_changed_since_the_connection_is_read(rig):
    """The sums are asked anew: nobody told of it."""
    rig.come()
    rig.fake.presets[0, 1] = StoredPreset('Foot', tuned(0.77))
    rig.fake.presets[1, 9] = StoredPreset('New one', tuned(0.66))
    del rig.fake.presets[1, 2]
    data, reads, _ = rig.backup('a.hxb')
    assert sorted(reads) == [(0, 1), (1, 9)]
    rig.same_as_whole(data)


@pytest.mark.parametrize('when', ['during the sums', 'during the reading'])
def test_one_saved_at_the_unit_meanwhile_is_read_again(rig, monkeypatch, when):
    rig.come()

    def save():
        rig.tool.then = lambda: None
        rig.fake.presets[0, 1] = StoredPreset('Foot', tuned(0.77))
        rig.fake.presets[0, 100] = StoredPreset('Filled', tuned(0.55))
        tell(rig, 0, 1)
        tell(rig, 0, 100)
    if when == 'during the sums':
        rig.tool.then = save
    else:
        real, lists = rig.files._store.listed, []

        def listed(setlist):
            lists.append(setlist)
            if lists == [0, 1]:                         # (setlist 0 is over)
                save()
            return real(setlist)
        monkeypatch.setattr(rig.files._store, 'listed', listed)
    data, reads, _ = rig.backup('a.hxb')
    assert {(0, 1), (0, 100)} == set(reads)
    monkeypatch.undo()
    monkeypatch.setattr(floorbackup, 'time', SimpleNamespace(time=lambda: 1.8e9))
    rig.same_as_whole(data)


def test_one_saved_at_the_unit_while_the_worker_is_busy_is_read_again(rig):
    """The backup may be over before the worker comes to the Floor's word."""
    rig.come()
    busy, free = threading.Event(), threading.Event()

    def save():
        rig.tool.then = lambda: None
        rig.files.session.ask(lambda: (busy.set(), free.wait(20)))
        assert busy.wait(5)
        rig.fake.presets[0, 1] = StoredPreset('Foot', tuned(0.77))
        tell(rig, 0, 1)
    rig.tool.then = save
    try:
        data, reads, _ = rig.backup('a.hxb')
    finally:
        free.set()
    assert reads == [(0, 1)]
    rig.same_as_whole(data)


def test_what_the_floor_says_of_stored_presets():
    said, area = [], object.__new__(LibraryArea)
    area._use, area._jobs = SimpleNamespace(told=lambda *spots: said.append(spots), stored=None), SimpleNamespace()
    area.session = SimpleNamespace(hooks=Hooks())
    area.attached()
    hear, = area.session.hooks.heard
    hear(PresetStored(N.PRESET_STORED, {}, 3, 4))
    hear(Notice(N.PRESET_STORED, {K.GROUP: PRESETS}))
    hear(Notice(N.PRESET_STORED, {K.GROUP: PRESETS + 1}))
    assert said == [((3, 4),), ()]


def test_another_connection_meanwhile_makes_all_of_it_read(rig):
    rig.come()

    def anew():
        rig.tool.then = lambda: None
        rig.gone.set()
    known = rig.use.known(rig.files.session.client, threading.Event())
    assert known.written() == set()
    anew()
    assert len(known.written()) == FILES
    rig.gone = threading.Event()
    rig.use.arrive(rig.files.session.client, rig.gone)
    assert len(known.written()) == FILES
    rig.until(lambda: rig.use.complete)
    assert known.written() == set()


def test_a_reordered_setlist(rig):
    rig.come()
    fake = rig.fake
    numbers = {place: fake.file_number(0, place) for place in (0, 1, 2)}
    fake.presets[0, 0], fake.presets[0, 1], fake.presets[0, 2] = fake.presets[0, 2], fake.presets[0, 0], fake.presets[0, 1]
    fake.order.update({(0, 0): numbers[2], (0, 1): numbers[0], (0, 2): numbers[1]})
    data, reads, _ = rig.backup('a.hxb')
    assert reads == []
    assert [preset.name for preset in hxbackup.read(data).setlists[0].presets[:3]] == ['Made 0-2', 'Made 0-0', 'Made 0-1']
    rig.same_as_whole(data)


def test_a_tool_that_fails_or_breaks(rig, monkeypatch):
    rig.come()
    rig.tool.there = False
    whole, reads, _ = rig.backup('a.hxb')
    assert len(set(reads)) == 128 * len(rig.fake.setlists)
    rig.tool.there = True
    monkeypatch.setattr(rig.use, '_ask_sums', lambda client, gone: 1 / 0)
    assert rig.backup('b.hxb')[0] == whole


def test_a_stop_during_the_sums(rig):
    rig.come()
    asked = threading.Event()

    def slow(client, gone):
        asked.set()
        end = time.monotonic() + 20
        while not gone.is_set() and time.monotonic() < end:
            time.sleep(0.01)
    rig.use._ask_sums = slow
    before = len(rig.reads())
    rig.ask('chosen', {'kind': 'backup', 'id': None, 'paths': [str(rig.folder / 'a.hxb')]})
    assert asked.wait(10)
    begun = time.monotonic()
    rig.stop()
    rig.until(lambda: not rig.files._running.locked())
    assert time.monotonic() - begun < 5 and len(rig.reads()) == before and not (rig.folder / 'a.hxb').exists()
    rig.until(lambda: any('Stopped' in post['text'] for post in rig.posts('notice')))


def test_the_bytes_of_a_damaged_preset_stay(rig):
    broken = tuned(0.4)[:4000]
    rig.fake.presets[1, 5] = StoredPreset('Broken', broken)
    rig.use.arrive(rig.files.session.client, rig.gone)
    rig.until(lambda: rig.use.complete)
    data, reads, _ = rig.backup('a.hxb')
    assert reads == [(1, 5)]
    assert hxbackup.read(data).setlists[1].damaged == {5: ('Broken', broken)}
    rig.same_as_whole(data)


def test_a_restore_compares_with_it_and_writes_after_a_look_at_the_floor(rig):
    rig.come()
    path = rig.folder / 'a.hxb'
    rig.backup('a.hxb')
    was = rig.fake.presets[0, 1].blob
    rig.fake.presets[0, 1] = StoredPreset('Foot', tuned(0.77))
    before = len(rig.reads())
    rig.pick('restoreBackup', path, buttons=[1, 0, 0])
    rig.until(lambda: not rig.files._running.locked())
    assert rig.held(0, 1)[0] == 'Made 0-1' and rig.fake.presets[0, 1].blob is not was
    reads = rig.reads()[before:]
    assert set(reads) == {(0, 1)} and len(reads) >= 3   # (for the own backup, before the write and after it)


def test_the_library_says_what_is_known():
    told, area = [], object.__new__(LibraryArea)
    area._reads, area._store, area._looks = True, SimpleNamespace(firmware=object()), SimpleNamespace(says_sums=lambda: False)
    area._use, area.session = SimpleNamespace(known=lambda client, stop: (client, stop)), SimpleNamespace(client='client')
    assert area.presets_known('stop', told.append) is None and told == []
    area._looks.says_sums = lambda: True
    assert area.presets_known('stop', told.append) == ('client', 'stop') and told == [ASKING]
