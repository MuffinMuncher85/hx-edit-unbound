"""Presets kept on this PC: which are taken from it after a connection, and which are read from the Floor."""
import json
import textwrap
import threading
import time
from types import SimpleNamespace

import editor_doubles  # noqa: F401, I001  (first: it keeps the editor's modules away from the user's folder)
import floor_live_doubles as doubles
import pytest
from editor_doubles import no_local_captures, no_real_links, no_user_settings  # noqa: F401  (guards)
from fakefloor.floor import StoredPreset
from hxhost import area_library, floorlooks, iruse
from hxhost.area_library import LibraryArea
from hxhost.floorlooks import FloorLooks
from hxhost.presetkeep import FILES, Copy, PresetKeep, Sum, numbers_of, sums_of, total
from hxhost.protocol import K, Lib, N
from test_area_library import FULL, IR, preset, rigs  # noqa: F401  (rigs: the fixture)
from test_ir_use import IRS

PRESETS = {(0, 0): preset((10, 1)), (0, 5): preset((IR, 2)), (0, 9): preset((FULL, 7)), (1, 7): preset((IR, 3), held=4), (2, 127): preset((FULL, 8), (IR, 2))}


def floor_sum(data):
    """As the Floor does it, word after word."""
    out, factor, data = 0, 1, data + bytes(-len(data) % 4)
    for at in range(0, len(data), 4):
        factor = factor * 0x915F77F5 % 2 ** 32
        out += int.from_bytes(data[at:at + 4], 'little') * factor
    return out % 2 ** 64


class Tool:
    """The Floor tools' floor_presets.py on a FakeFloor. saves: {(setlist, place): count}, else 1."""

    def __init__(self):
        self.there, self.saves, self.calls, self.then = True, {}, 0, lambda: None

    def says(self, fake):
        rows = [None] * FILES
        for spot, stored in fake.presets.items():
            rows[fake.file_number(*spot)] = [len(stored.blob), self.saves.get(spot, 1), floor_sum(stored.blob)]
        return {'presets': rows}


@pytest.fixture
def tool(monkeypatch):
    made = Tool()

    def sums(area, client, gone):
        made.calls += 1
        if not made.there:
            return None
        said = sums_of(json.loads(json.dumps(made.says(area.made_up))))
        made.then()                                     # (after the Floor said it, before anything is read)
        return said
    monkeypatch.setattr(LibraryArea, '_sums', sums)
    real = LibraryArea._arrive

    def arrive(area, view, gone):
        made.arriving.wait(10)
        real(area, view, gone)
    made.arriving = threading.Event()
    monkeypatch.setattr(LibraryArea, '_arrive', arrive)
    return made


def connect(rigs, tool, presets, order=None):
    """A start of the program on this PC, with this Floor. The one before has ended."""
    tool.arriving.clear()
    rig = rigs(irs=IRS, presets=dict(presets))
    rig.area.made_up = rig.fake
    rig.fake.order.update(order or {})
    tool.arriving.set()
    return rig


def reads(rig):
    return [(p[K.SETLIST], p[K.PRESET]) for _, cmd, p in list(rig.fake.requests) if cmd == Lib.READ_PRESET]


def answers(rig):
    """What the other parts are told of the presets."""
    told = rig.known()
    stored = [(r.setlist, r.number, r.name, r.blob) for r in rig.area._use.every(rig.session.client, threading.Event())]
    assert stored == [(*spot, there.name, there.blob) for spot, there in sorted(rig.fake.presets.items())]
    rig.area._players.read(rig.session.client, threading.Event())
    return stored, told['usage'], told['read']['unread'], [rig.area._players.users(n, 'full') for n in range(1, 11)]


def as_whole(rigs, tool, rig):
    """The same as after a reading of every place."""
    now = answers(rig)
    rig.end()
    tool.there = False
    fresh = rigs_of(rigs, tool, rig)
    assert answers(fresh) == now and len(set(reads(fresh))) == 384
    fresh.end()
    tool.there = True


def rigs_of(rigs, tool, rig):
    fresh = connect(rigs, tool, {spot: there.blob for spot, there in rig.fake.presets.items()}, rig.fake.order)
    for spot, there in rig.fake.presets.items():
        fresh.fake.presets[spot] = there
    return fresh


def kept(rigs, tool, presets=PRESETS, order=None):
    """The Floor was here once."""
    rig = connect(rigs, tool, presets, order)
    answers(rig)
    assert sorted(reads(rig)) == sorted(presets)       # (the first time too no empty place is asked for)
    rig.until(lambda: len(PresetKeep(rig.area._data / 'floor-presets.bin').read()) == len(presets))
    rig.end()
    return rig


def test_nothing_changed_nothing_is_read(rigs, tool):
    kept(rigs, tool)
    rig = connect(rigs, tool, PRESETS)
    answers(rig)
    assert reads(rig) == [] and tool.calls == 2
    as_whole(rigs, tool, rig)


@pytest.mark.parametrize('saves', [2, 1], ids=['saved', 'the same length and count'])
def test_only_the_changed_one_is_read(rigs, tool, saves):
    kept(rigs, tool)
    other = preset((IR, 5))
    assert len(other) == len(PRESETS[0, 5]) and other != PRESETS[0, 5]
    tool.saves[0, 5] = saves
    rig = connect(rigs, tool, {**PRESETS, (0, 5): other})
    answers(rig)
    assert reads(rig) == [(0, 5)]
    as_whole(rigs, tool, rig)
    rig = connect(rigs, tool, {**PRESETS, (0, 5): other})      # (it was kept)
    answers(rig)
    assert reads(rig) == []


def test_the_same_content_saved_again_is_read(rigs, tool):
    kept(rigs, tool)
    tool.saves[1, 7] = 9
    rig = connect(rigs, tool, PRESETS)
    answers(rig)
    assert reads(rig) == [(1, 7)]


def test_an_emptied_and_a_newly_filled_place(rigs, tool):
    kept(rigs, tool)
    now = {spot: blob for spot, blob in PRESETS.items() if spot != (0, 9)} | {(2, 3): preset((FULL, 9))}
    rig = connect(rigs, tool, now)
    answers(rig)
    assert reads(rig) == [(2, 3)]
    as_whole(rigs, tool, rig)


def test_a_moved_preset_is_known_by_its_file(rigs, tool):
    """Two presets changed places; their files are as they were."""
    before = kept(rigs, tool).fake
    now = {**PRESETS, (0, 5): PRESETS[0, 9], (0, 9): PRESETS[0, 5]}
    order = {(0, 5): before.file_number(0, 9), (0, 9): before.file_number(0, 5)}
    rig = connect(rigs, tool, now, order)
    answers(rig)
    assert reads(rig) == []
    as_whole(rigs, tool, rig)
    rig = connect(rigs, tool, now)                      # (each saved in the other's place instead: other files)
    answers(rig)
    assert set(reads(rig)) == {(0, 5), (0, 9)}


@pytest.mark.parametrize('told', [True, False])
def test_one_saved_after_the_floor_said_its_sums(rigs, tool, told):
    first = kept(rigs, tool)
    rig, other = None, preset((IR, 6))

    def save():
        tool.then = lambda: None
        rig.fake.presets[0, 5] = StoredPreset('Preset 5', other)
        if told:
            heard = rig.area._use.changes
            rig.fake._tell(N.PRESET_STORED, {K.ORIGIN: 1, K.GROUP: 1, K.SUBKIND: 3, K.DATA: {K.SETLIST: 0, K.PRESET: 5, 0x74: 0}})
            rig.until(lambda: rig.area._use.changes > heard)
    if told:                                            # its copy does not win
        tool.then = save
        rig = connect(rigs, tool, PRESETS)
        answers(rig)
        assert reads(rig) == [(0, 5)]
    else:                                               # read as it is now; what was read is not what the sums are of
        first.area._data.joinpath('floor-presets.bin').unlink()
        tool.then = save
        rig = connect(rigs, tool, PRESETS)
        answers(rig)
        rig.until(lambda: len(PresetKeep(rig.area._data / 'floor-presets.bin').read()) == len(PRESETS) - 1)
    rig.end()
    tool.saves[0, 5] = 2
    rig = connect(rigs, tool, {**PRESETS, (0, 5): other})
    answers(rig)
    assert reads(rig) == [(0, 5)]


def test_one_stored_before_the_floor_said_it_is_read_too(rigs, tool):
    kept(rigs, tool)
    real = tool.says
    tool.says = lambda fake: rig.area._use.stored(1, 7) or real(fake)
    rig = connect(rigs, tool, PRESETS)
    answers(rig)
    assert reads(rig) == [(1, 7)]


def test_who_waits_for_the_presets_meanwhile_makes_nothing_read(rigs, tool):
    kept(rigs, tool)
    tool.then = lambda: rig.area._use.look_again(rig.session.client)
    rig = connect(rigs, tool, PRESETS)
    answers(rig)
    assert reads(rig) == []


def test_everything_marked_is_all_read(rigs, tool):
    kept(rigs, tool)
    tool.then = lambda: rig.area._use.restart()
    rig = connect(rigs, tool, PRESETS)
    answers(rig)
    assert len(set(reads(rig))) == 384


def test_one_stored_later_is_read_anew(rigs, tool):
    kept(rigs, tool)
    rig = connect(rigs, tool, PRESETS)
    answers(rig)
    rig.session.client.write_stored_preset(0, 5, 'Preset 5', preset((IR, 6)))
    rig.until(lambda: next(u for u in rig.known()['usage'] if u['preset'] == 5)['slots'] == [6])
    answers(rig)
    assert set(reads(rig)) == {(0, 5)}


def test_the_copies_are_looked_through_while_the_floor_works(rigs, tool, monkeypatch):
    kept(rigs, tool)
    done, real = threading.Event(), iruse.IrUse._made_ready

    def made(use, over):
        found = real(use, over)
        done.set()
        return found
    monkeypatch.setattr(iruse.IrUse, '_made_ready', made)
    tool.then = lambda: waited.append(done.wait(5))
    waited = []
    rig = connect(rigs, tool, PRESETS)
    answers(rig)
    assert waited == [True] and reads(rig) == []


def test_without_the_tool_all_is_read(rigs, tool):
    kept(rigs, tool)
    tool.there = False
    rig = connect(rigs, tool, PRESETS)
    answers(rig)
    assert len(set(reads(rig))) == 384


def test_a_list_of_names_that_is_not_understood_takes_nothing(rigs, tool):
    kept(rigs, tool)
    rig = connect(rigs, tool, PRESETS, {(1, 0): 9, (1, 1): 9})
    answers(rig)
    assert {setlist for setlist, _ in reads(rig)} == {1}


def test_the_first_time_with_every_answer_the_same(rigs, tool):
    rig = connect(rigs, tool, PRESETS)
    answers(rig)
    assert sorted(reads(rig)) == sorted(PRESETS)
    as_whole(rigs, tool, rig)


def test_a_place_filled_after_the_floor_said_it_is_empty(rigs, tool):
    def fill():
        rig.fake.presets[0, 6] = StoredPreset('New Preset', preset((IR, 6)))
        heard = rig.area._use.changes
        rig.fake._tell(N.PRESET_STORED, {K.ORIGIN: 1, K.GROUP: 1, K.SUBKIND: 3, K.DATA: {K.SETLIST: 0, K.PRESET: 6, 0x74: 0}})
        rig.until(lambda: rig.area._use.changes > heard)
        rig.fake.presets[0, 7] = StoredPreset('Foot', preset((IR, 5)))         # (not told: the list has its name)
    tool.then = fill
    rig = connect(rigs, tool, PRESETS)
    answers(rig)
    assert sorted(reads(rig)) == sorted([*PRESETS, (0, 6), (0, 7)])


def test_a_place_without_a_name_whose_file_has_a_length_is_read(rigs, tool):
    rig = connect(rigs, tool, PRESETS)
    rig.fake.presets[0, 6] = StoredPreset('New Preset', preset((IR, 6)))
    rig.until(lambda: rig.session.view.connected)
    rig.end()
    kept_there = dict(rig.fake.presets)
    tool.then = lambda: None
    real = tool.says

    def says(fake):
        fake.presets.update(kept_there)
        return real(fake)
    tool.says = says
    rig = connect(rigs, tool, PRESETS)
    answers(rig)
    assert (0, 6) in reads(rig)


def test_the_same_preset_in_several_places_is_read_once(rigs, tool):
    presets = {**PRESETS, (0, 20): PRESETS[0, 5], (2, 20): PRESETS[0, 5]}
    rig = connect(rigs, tool, presets)
    answers(rig)                                        # (each with its own name)
    assert sorted(reads(rig)) == sorted(PRESETS)
    rig.until(lambda: len(PresetKeep(rig.area._data / 'floor-presets.bin').read()) == len(presets))
    as_whole(rigs, tool, rig)


def test_a_twin_does_not_win_over_a_change(rigs, tool):
    presets = {**PRESETS, (2, 20): PRESETS[0, 5]}

    def save():
        rig.area._use.stored(2, 20)
        rig.fake.presets[2, 20] = StoredPreset('Preset 20', preset((IR, 6)))
    tool.then = save
    rig = connect(rigs, tool, presets)
    answers(rig)
    assert sorted(reads(rig)) == sorted(presets)


def test_a_named_place_whose_file_is_said_to_be_empty_is_read(rigs, tool):
    kept(rigs, tool)
    real = tool.says
    rig = connect(rigs, tool, PRESETS)
    rig.end()
    now = {**PRESETS, (2, 3): preset((IR, 1))}

    def says(fake):
        rows = real(fake)
        rows['presets'][fake.file_number(2, 3)] = None
        return rows
    tool.says = says
    rig = connect(rigs, tool, now)
    answers(rig)
    assert set(reads(rig)) == {(2, 3)}


def test_another_floor(rigs, tool):
    kept(rigs, tool)
    theirs = {spot: preset((IR, 1 + spot[1] % 5), (10, spot[1] % 100)) for spot in PRESETS} | {(1, 1): preset((FULL, 3))}
    rig = connect(rigs, tool, theirs)
    answers(rig)
    assert set(reads(rig)) == set(theirs)
    as_whole(rigs, tool, rig)


def test_a_damaged_copy_is_not_believed(rigs, tool):
    file = kept(rigs, tool).area._data / 'floor-presets.bin'
    data = bytearray(file.read_bytes())
    data[data.index(PRESETS[0, 9]) + 2000] ^= 1
    file.write_bytes(data)
    rig = connect(rigs, tool, PRESETS)
    answers(rig)
    assert reads(rig) == [(0, 9)]


@pytest.mark.parametrize('damage', [lambda data: b'', lambda data: b'x' + data, lambda data: data[:len(data) // 2], lambda data: bytes(len(data))])
def test_a_damaged_file_is_none_or_less(rigs, tool, damage):
    file = kept(rigs, tool).area._data / 'floor-presets.bin'
    file.write_bytes(damage(file.read_bytes()))
    rig = connect(rigs, tool, PRESETS)
    answers(rig)
    assert reads(rig)
    assert rig.notices() == []


def test_a_damaged_preset_is_read_each_time(rigs, tool):
    broken = {**PRESETS, (0, 5): PRESETS[0, 5][:4000]}
    rig = connect(rigs, tool, broken)
    rig.known()
    rig.end()
    rig = connect(rigs, tool, broken)
    assert rig.known()['read']['unread'][0]['damaged'] is True and reads(rig) == [(0, 5)] * 2


def test_the_file_of_copies(tmp_path):
    keep, copies = PresetKeep(tmp_path / 'new' / 'presets.bin'), {3: Copy(4, b'abc'), 1023: Copy(0xFFFFFFFF, b'd')}
    assert keep.read() == {}
    keep.write(copies)
    assert keep.read() == copies and [f.name for f in (tmp_path / 'new').iterdir()] == ['presets.bin']
    PresetKeep(tmp_path / 'new' / 'presets.bin' / 'no folder').write(copies)       # (no error)
    copy = copies[3]
    assert copy.summed() == Sum(3, 4, 0x636261 * 0x915F77F5)


@pytest.mark.parametrize('length, there', [(0, 0), (4, 0x6fc56a6695b537a5), (5, 0x6fc56af56ff8fd32), (6, 0x6fc5edf904677332),
                                           (7, 0x703d1ade1bc67332), (8, 0xdb93509e63c67332), (9, 0xdb935101b47de617)])
def test_the_sum_of_bytes(length, there):
    """The factors are 0x915f77f5, 0xca0bb079, 0xd21f22cd: powers modulo 2**32."""
    assert total(bytes.fromhex('f1e2d3c4b5a6978879')[:length]) == there


def test_the_sum_of_many_bytes():
    assert total(b'\xff' * 12) == 0x2d8a4b38d275b4c5            # (past 64 bits)
    for data in (PRESETS[0, 5], bytes(range(256)) * 600 + b'x'):
        assert total(data) == floor_sum(data)


@pytest.mark.parametrize('said', [None, [], {}, {'presets': None}, {'presets': [None] * 1023}, {'fronts': ['00' * 24] * 1024},
                                  *({'presets': [row] + [None] * 1023} for row in ([1, 2], [1, 2, -1], [1, 2, 1 << 64], [1 << 32, 2, 3], [1, 1 << 32, 3], [1, 2, True], [1, 2, 3.0], [0, 1, 1], '123', {}))])
def test_what_is_not_the_tools_answer(said):
    assert sums_of(said) is None


def test_a_sum_has_64_bits():
    assert sums_of({'presets': [[1, 2, (1 << 64) - 1]] + [None] * 1023})[0] == Sum(1, 2, (1 << 64) - 1)


def test_the_numbers_of_places():
    assert numbers_of(7, reversed(range(896, 1024)))[0] == 1023
    for setlist, owns in ((0, range(127)), (0, [None] * 128), (1, range(128)), (0, [*range(127), 5]), (8, range(1024, 1152))):
        assert numbers_of(setlist, owns) is None


# -- the tool's run
@pytest.fixture
def looks(tmp_path, monkeypatch):
    folder = tmp_path / 'tools'
    script = folder / floorlooks.SUMS
    script.parent.mkdir(parents=True)
    (script.parent / 'floor_look.py').write_text('')
    monkeypatch.setenv('HX_UNBOUND_FLOOR', str(folder))
    made = object.__new__(FloorLooks)
    made._transport, made._pipe, made._turn, made.choices = None, doubles.Pipe(), threading.Lock(), SimpleNamespace(settings={})
    made.live, made._arrival = SimpleNamespace(let_go=lambda: None, waiting=lambda: None), None
    made.guard, made.library = SimpleNamespace(forget=lambda: None), SimpleNamespace(folder=tmp_path)
    made.does = lambda text: script.write_text('import json, os, sys, time\n' + textwrap.dedent(text))
    made.script = script
    return made


GOOD = "json.dump({'presets': [[5, 6, 7]] + [None] * 1023}, open(sys.argv[-1], 'w'))\n"


def test_the_tool_is_run_through_the_pipe(looks):
    assert not looks.says_sums()
    looks.does("assert os.environ['HX_LINK'] == 'pipe'\nprint('1 presets')\n" + GOOD)
    assert looks.says_sums()
    assert looks.preset_sums(threading.Event())[:2] == (Sum(5, 6, 7), None)
    assert looks._pipe.starts == 1 and not looks._pipe.up and not looks._turn.locked()


@pytest.mark.parametrize('does', [GOOD + 'sys.exit(1)', "print('nothing')", "open(sys.argv[1], 'w').write('{')", GOOD.replace('1023', '1022')])
def test_a_tool_that_fails(looks, does):
    looks.does(does)
    assert looks.preset_sums(threading.Event()) is None and not looks._pipe.up and not looks._turn.locked()


def test_a_slow_tool_and_one_whose_floor_went(looks, monkeypatch):
    looks.does('time.sleep(60)')
    monkeypatch.setattr(floorlooks, 'SUMS_TIME', 0.5)
    begun, gone = time.monotonic(), threading.Event()
    assert looks.preset_sums(gone) is None
    monkeypatch.setattr(floorlooks, 'SUMS_TIME', 60)
    gone.set()
    assert looks.preset_sums(gone) is None and time.monotonic() - begun < 20


# -- the first run of a connection: the sums and what the Floor holds in one
STATUS = '''print(json.dumps({'event': 'status', 'store': False, 'presets': 1, 'presets_why': ''}))
'''


@pytest.fixture
def both(looks, monkeypatch):
    """looks, with tools whose status knows --presets. holds(text): what it does; runs: what was run and how often; kept: the readings."""
    looks.does("open(os.path.join(os.path.dirname(__file__), 'runs'), 'a').write('sums ')\n" + GOOD)
    look, runs = looks.script.parent / 'floor_look.py', looks.script.parent / 'runs'

    def holds(text, known='--presets'):
        look.write_text(f"# {known}\nimport json, os, sys, time\nboth = '--presets' in sys.argv\n"
                        "open(os.path.join(os.path.dirname(__file__), 'runs'), 'a').write('both ' if both else 'status ')\n"
                        "sys.argv += [] if both else [os.devnull]\n" + textwrap.dedent(text))
    looks.holds, looks.runs, looks.kept = holds, lambda: runs.read_text().split() if runs.exists() else [], []
    monkeypatch.setattr(floorlooks.module('floor_send'), 'keep_reading', lambda event, folder=None: looks.kept.append(event))
    holds(GOOD + STATUS)
    return looks


def test_the_first_run_brings_both(both):
    both.sums_come()
    assert both.preset_sums(threading.Event())[0] == Sum(5, 6, 7)
    said = both.read(arrived=True)
    assert both.runs() == ['both'] and said == {'event': 'status', 'store': False} and both.kept == [said]
    assert both.preset_sums(threading.Event())[0] == Sum(5, 6, 7) and both.runs() == ['both', 'sums']     # (a backup asks anew)
    both.read(arrived=True)                             # (it was taken)
    both.read()
    assert both.runs() == ['both', 'sums', 'status', 'status']


def test_the_reading_waits_for_the_sums_that_are_to_come(both):
    both.sums_come()
    said = []
    reader = threading.Thread(target=lambda: said.append(both.read(arrived=True)))
    reader.start()
    time.sleep(0.2)
    assert both.runs() == [] and not both._turn.locked()
    assert both.preset_sums(threading.Event())
    reader.join(20)
    assert said[0]['event'] == 'status' and both.runs() == ['both']


def test_sums_that_never_come_do_not_keep_the_reading(both, monkeypatch):
    monkeypatch.setattr(floorlooks, 'FIRST_WAIT', 0.05)
    both.sums_come()
    assert both.read(arrived=True)['event'] == 'status' and both.runs() == ['status']


def test_a_floor_that_goes_ends_the_wait_and_its_reading_is_not_the_next_ones(both):
    both.sums_come()
    assert both.preset_sums(threading.Event())
    old = both._arrival
    both.gone()
    assert old.over.is_set() and both._arrival is None
    both.read(arrived=True)
    assert both.runs() == ['both', 'status']


@pytest.mark.parametrize('does, sums, runs', [
    (GOOD + "print(json.dumps({'event': 'error', 'message': 'no'}))\nsys.exit(1)", True, ['both', 'status']),
    ("print(json.dumps({'event': 'status', 'presets': None, 'presets_why': 'error -5'}))", False, ['both']),
    (GOOD.replace('1023', '1022') + STATUS, False, ['both']),
    ("print('nothing')\nsys.exit(1)", False, ['both', 'status']),
], ids=['no reading', 'no sums', 'sums not understood', 'neither'])
def test_one_part_that_fails_leaves_the_other(both, does, sums, runs):
    both.holds(does)
    both.sums_come()
    assert (both.preset_sums(threading.Event()) is not None) == sums
    both.holds(does.replace("sys.exit(1)", ""))
    both.read(arrived=True)
    assert both.runs() == runs


def test_tools_without_the_option_are_asked_twice(both):
    both.holds(STATUS, known='')
    look = both.script.parent / 'floor_look.py'
    look.write_text(look.read_text().replace('--presets', '--more'))
    both.sums_come()
    assert both.preset_sums(threading.Event())[0] == Sum(5, 6, 7)
    both.read(arrived=True)
    assert both.runs() == ['sums', 'status']


@pytest.mark.parametrize('known, runs', [('--presets', ['both']), ('', ['sums', 'status'])], ids=['tools of today', 'older tools'])
def test_a_connection_asks_the_floor_once(rigs, both, monkeypatch, known, runs):
    """The library's own way from a Floor that came to the presets and the page of the packs."""
    if not known:
        look = both.script.parent / 'floor_look.py'
        look.write_text(look.read_text().replace('--presets', '--more'))
    pipes = []
    monkeypatch.setattr(area_library, 'ToolPipe', lambda transport: pipes.append(doubles.Pipe()) or pipes[-1])
    monkeypatch.setattr(floorlooks.module('floor_send'), 'can_read', lambda settings=None: True)
    rig = rigs(presets=PRESETS, reads=True)
    rig.until(lambda: both.kept and rig.area._settled and rig.area._art._work is None)
    answers(rig)
    time.sleep(0.2)
    assert both.runs() == runs and len(both.kept) == 1 and pipes[0].starts == len(runs) and not pipes[0].up
    rig.end()


def test_a_reading_that_cannot_be_kept_costs_no_sums(both, monkeypatch):
    monkeypatch.setattr(floorlooks.module('floor_send'), 'keep_reading', lambda event, folder=None: 1 / 0)
    both.sums_come()
    assert both.preset_sums(threading.Event()) and both._arrival.reading is None


def test_nobody_waits_for_a_send_or_another_program(looks, monkeypatch):
    looks.does(GOOD)
    monkeypatch.setattr(floorlooks, 'SUMS_WAIT', 0.05)
    with looks._turn:
        assert looks.preset_sums(threading.Event()) is None
    looks._pipe.taken = True
    assert looks.preset_sums(threading.Event()) is None and not looks._turn.locked()


def test_the_floor_is_asked_only_where_it_can_say_it(monkeypatch):
    asked, waited = [], []
    area = object.__new__(LibraryArea)
    area._reads, area._store, area._settled = True, SimpleNamespace(firmware=None), False
    area._looks = SimpleNamespace(says_sums=lambda: True, preset_sums=lambda gone: asked.append(1) or 'sums', waiting=lambda: waited.append(1))
    rests = [0.01, 0.0]
    client, gone = SimpleNamespace(rest=lambda: rests.pop(0) if rests else 0.0), threading.Event()
    assert area._sums(client, gone) is None             # (a stock Floor)
    area._store.firmware = object()
    assert area._sums(client, gone) == 'sums' and not rests and not waited
    area._settled = True
    assert area._sums(client, gone) == 'sums' and len(waited) == 1
    area._looks.says_sums = lambda: False
    assert area._sums(client, gone) is None
    area._reads, area._looks.says_sums = False, lambda: True
    assert area._sums(client, gone) is None and len(asked) == 2
