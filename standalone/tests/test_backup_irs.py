"""A backup that takes the IRs from this PC that the Floor's list still names: the same file as from a whole reading."""
import logging
from types import SimpleNamespace

import editor_doubles  # noqa: F401, I001  (first: it keeps the editor's modules away from the user's folder)
import pytest
from editor_doubles import no_local_captures, no_real_links, no_user_settings  # noqa: F401  (guards)
from hxhost import floorbackup, hxbackup, irfile, irkeep, main
from hxhost.area_files import FilesArea
from hxhost.choices import Choices
from hxhost.floorfacts import FloorFacts
from hxhost.floorjobs import FloorJobs
from hxhost.irkeep import FIRST, LIMIT, IrKeep
from hxhost.protocol import K, Lib
from test_area_files import HALL, ROOM, Rig


def made(number):
    return number.to_bytes(4, 'little') * irfile.SAMPLES


class Kept(Rig):
    def __init__(self, folder):
        super().__init__(folder)
        self.until(lambda: self.files.session.view.connected and self.files.session.view.preset)
        self.keep = self.files._irs_kept = IrKeep(folder / 'pc' / 'floor-irs.bin')

    def put(self, slot, name, samples):
        self.fake.irs[slot], self.fake.ir_samples[slot] = (name, irfile.digest(samples)), samples

    def reads(self):
        return [p[K.IR_SLOT] for _, cmd, p in list(self.fake.requests) if cmd == Lib.IR_SAMPLES]

    def backup(self, name):
        """(the file, the slots read for it, what was said last)"""
        path, before = self.folder / name, len(self.reads())
        said = self.pick('backup', path)
        return path.read_bytes() if path.exists() else None, self.reads()[before:], said[-1]

    def same_as_whole(self, data):
        self.files._irs_kept = None
        whole, reads, _ = self.backup('whole.hxb')
        self.files._irs_kept = self.keep
        assert reads == sorted(self.fake.irs) and whole == data


@pytest.fixture
def rig(tmp_path, monkeypatch):
    monkeypatch.setattr(floorbackup, 'time', SimpleNamespace(time=lambda: 1.8e9))
    rig = Kept(tmp_path)
    yield rig
    rig.end()


def test_the_second_backup_reads_no_ir(rig):
    first, reads, _ = rig.backup('a.hxb')
    assert reads == [0, 4]
    second, reads, said = rig.backup('b.hxb')
    assert reads == [] and second == first and '2 IRs' in said and 'could not be read' not in said
    rig.same_as_whole(second)


def test_replaced_moved_doubled_cleared_and_renamed(rig):
    for slot in (7, 8, 9):
        rig.put(slot, f'Made {slot}', made(slot))
    rig.backup('a.hxb')
    rig.put(0, 'Room', made(100))                       # replaced, under its old name
    del rig.fake.irs[4], rig.fake.ir_samples[4]         # moved
    rig.put(20, 'Hall', HALL)
    rig.put(21, 'Hall again', HALL)                     # doubled
    del rig.fake.irs[7], rig.fake.ir_samples[7]         # cleared
    rig.put(8, 'Another name', made(8))
    data, reads, _ = rig.backup('b.hxb')
    assert reads == [0]
    assert hxbackup.read(data).irs == {0: ('Room', made(100)), 8: ('Another name', made(8)), 9: ('Made 9', made(9)),
                                       20: ('Hall', HALL), 21: ('Hall again', HALL)}
    rig.same_as_whole(data)


@pytest.mark.parametrize('harm, read', [
    (lambda data: data[:len(FIRST) + 100] + b'\xff' + data[len(FIRST) + 101:], [0]),
    (lambda data: data[:-1], [4]),
    (lambda data: b'HX Unbound IRs 0\n' + data[len(FIRST):], [0, 4]),
    (lambda data: b'', [0, 4]),
], ids=['a copy', 'cut short', 'another version', 'empty'])
def test_a_damaged_file_only_means_more_reading(rig, harm, read):
    whole = rig.backup('a.hxb')[0]
    rig.keep._file.write_bytes(harm(rig.keep._file.read_bytes()))
    data, reads, said = rig.backup('b.hxb')
    assert reads == read and data == whole and 'could not be read' not in said
    assert rig.backup('c.hxb')[1] == []


def test_a_pc_that_keeps_nothing(rig):
    whole = rig.backup('a.hxb')[0]
    rig.keep._file.unlink()
    rig.keep._file.mkdir()                              # (neither read nor written)
    data, reads, said = rig.backup('b.hxb')
    assert reads == [0, 4] and data == whole and 'Backup made' in said


def test_a_full_file_of_another_floor(rig):
    others = {irfile.digest(made(n)): made(n) for n in range(1000, 1000 + LIMIT)}
    rig.keep.write(others, others)
    data, reads, _ = rig.backup('a.hxb')
    assert reads == [0, 4]
    kept = list(rig.keep.read().values())
    assert kept == [ROOM, HALL, *list(others.values())[:LIMIT - 2]]
    assert rig.backup('b.hxb')[1] == []
    rig.same_as_whole(data)


def test_two_full_floors_in_turn(tmp_path):
    keep = IrKeep(tmp_path / 'floor-irs.bin')
    one, other = ({irfile.digest(made(n)): made(n) for n in range(first, first + 128)} for first in (1, 500))
    keep.write(one, one)
    keep.write({**keep.read(), **other}, other)
    assert {**one, **other} == keep.read()
    third = {irfile.digest(made(n)): made(n) for n in range(900, 910)}
    keep.write({**keep.read(), **third}, third)         # (what was named longest ago goes)
    assert list(keep.read()) == [*third, *other, *list(one)[:118]]


def test_nothing_new_writes_nothing(rig, monkeypatch):
    rig.backup('a.hxb')
    monkeypatch.setattr(irkeep, 'put_in_place', lambda part, target: 1 / 0)
    assert 'Backup made' in rig.backup('b.hxb')[2]


def test_after_a_stop_what_was_read_is_kept(rig, monkeypatch):
    client = rig.files.session.client
    read = client.read_ir

    def then_stop(slot):
        samples = read(slot)
        rig.files._stop.set()
        return samples
    monkeypatch.setattr(client, 'read_ir', then_stop)
    data, reads, said = rig.backup('a.hxb')
    assert data is None and reads == [0] and 'Stopped' in said
    monkeypatch.undo()
    monkeypatch.setattr(floorbackup, 'time', SimpleNamespace(time=lambda: 1.8e9))
    data, reads, _ = rig.backup('b.hxb')
    assert reads == [4]
    rig.same_as_whole(data)


def test_a_slot_that_does_not_match_its_list_is_told_and_not_kept(rig):
    rig.fake.ir_samples[4] = made(5)
    for name in ('a.hxb', 'b.hxb'):
        data, reads, said = rig.backup(name)
        assert 4 in reads and 'IR slots that could not be read: 5.' in said and list(hxbackup.read(data).irs) == [0]
    assert list(rig.keep.read().values()) == [ROOM]


def test_a_slot_that_went_bad_under_an_unchanged_list_is_not_seen(rig):
    """The price of it: the backup holds the right samples, and nothing is told of the slot."""
    whole = rig.backup('a.hxb')[0]
    rig.fake.ir_samples[4] = made(5)
    data, reads, said = rig.backup('b.hxb')
    assert reads == [] and data == whole and 'could not be read' not in said


@pytest.mark.parametrize('mark', [{K.ENTRY_7B: True}, {K.ENTRY_7C: True, K.ENTRY_7D: 12}])
def test_a_slot_with_a_mark_in_the_list_is_read(rig, monkeypatch, mark):
    rig.backup('a.hxb')
    rig.fake.ir_samples[4] = made(5)
    client = rig.files.session.client
    real = client.irs

    def irs():
        entries = real()
        entries[1].raw.update(mark)
        return entries
    monkeypatch.setattr(client, 'irs', irs)
    _, reads, said = rig.backup('b.hxb')
    assert reads == [4] and 'IR slots that could not be read: 5.' in said


def test_a_restore_reads_the_slot_it_writes(rig):
    path = rig.folder / 'a.hxb'
    rig.backup('a.hxb')
    rig.put(4, 'Hall', made(5))
    rig.backup('b.hxb')
    before = len(rig.reads())
    rig.pick('restoreBackup', path, buttons=[0, 0])
    assert rig.fake.ir_samples[4] == HALL and rig.reads()[before:].count(4) >= 2


def test_a_restore_with_irs_reads_them_all(rig):
    """A slot that went bad under an unchanged list stops it, as one that cannot be read does; without IRs it is of no concern."""
    path = rig.folder / 'a.hxb'
    rig.backup('a.hxb')
    rig.fake.ir_samples[4] = made(5)
    before = len(rig.reads())
    said = rig.pick('restoreBackup', path, buttons=[2])                                     # (IRs)
    assert rig.reads()[before:] == [0, 4] and 'lacks IRs that could not be read' in said[-1]
    before = len(rig.reads())
    rig.pick('restoreBackup', path, buttons=[4])                                            # (Favourites)
    assert rig.reads()[before:] == []


def test_the_log_has_no_name_and_no_hash(rig, caplog):
    with caplog.at_level(logging.DEBUG):
        rig.backup('a.hxb')
        rig.keep._file.write_bytes(b'?')
        rig.backup('b.hxb')
    ours = ' '.join(record.getMessage() for record in caplog.records if record.name in ('hxhost.floorbackup', 'hxhost.irkeep'))
    assert '2 of 2 IRs were read' in ours and 'damaged' in ours
    assert not any(word in ours for word in ('Room', 'Hall', irfile.digest(ROOM)[:32].decode(), irfile.digest(HALL)[:32].decode()))


def test_the_program_keeps_them_in_its_data_folder(tmp_path):
    areas = main.make_areas(FloorJobs(None), FloorFacts(None), SimpleNamespace(models=None, choices=Choices(tmp_path)), tmp_path)
    kept = next(area for area in areas if isinstance(area, FilesArea))._irs_kept
    assert kept._file == tmp_path / 'floor-irs.bin'
