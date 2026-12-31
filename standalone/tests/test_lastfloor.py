"""What is kept of the Floor's last answer (hxhost/lastfloor.py), and the start that goes by it (hxhost/main.py Files)."""
import json

import editor_doubles  # noqa: F401  (first: it keeps the editor's modules away from the user's folder)
import pytest
import real_data
from hxhost.editor import module
from hxhost.lastfloor import FILE, LastFloor

AMP = 'HD2_AmpA30FawnBrt'


def firmware(**fields):
    facts = module('floor_firmware')
    return facts.FloorFirmware(**{'full': True, 'engine': True, 'source': 'floor', 'store': facts.FloorStore(
        fmt=1, n=128, lo=1, hi=128, layout=0x1234, vmap=0x5678, put_max=480, kinds=(1, 2, 3), versions=1), **fields})


@pytest.mark.parametrize('names', ['real', 'helix', None])
def test_it_comes_back_whole(tmp_path, names):
    LastFloor(tmp_path / 'data').keep(firmware(), names)
    found, said = LastFloor(tmp_path / 'data').read()
    assert repr(found) == repr(firmware()) and found.store == firmware().store and said == names
    LastFloor(tmp_path / 'data').keep(None, names)
    assert LastFloor(tmp_path / 'data').read() == (None, names)


def test_the_same_is_not_written_again(tmp_path):
    LastFloor(tmp_path).keep(firmware(), None)
    last, file = LastFloor(tmp_path), tmp_path / FILE
    last.read()
    file.unlink()
    last.keep(firmware(), None)
    assert not file.exists()
    last.keep(firmware(), 'real')
    assert file.exists()


def changed(**fields):
    return lambda kept: kept['firmware'].update(fields)


@pytest.mark.parametrize('spoil', [
    changed(new_in_a_later_version=1), changed(nam_cost=1), changed(store={'fmt': 1}), changed(store=7), lambda kept: kept.pop('firmware'),
    lambda kept: kept.update(names='both'), lambda kept: kept.update(names=[]), lambda kept: kept.update(firmware=[])])
def test_what_does_not_fit_counts_as_nothing(tmp_path, spoil):
    LastFloor(tmp_path).keep(firmware(), 'real')
    kept = json.loads((tmp_path / FILE).read_bytes())
    spoil(kept)
    (tmp_path / FILE).write_text(json.dumps(kept), encoding='utf-8')
    assert LastFloor(tmp_path).read() == (None, None)


@pytest.mark.parametrize('data', [b'', b'{"wo', b'[]', b'null', b'\xff\xfe'])
def test_a_damaged_file_counts_as_nothing(tmp_path, data):
    (tmp_path / FILE).write_bytes(data)
    last = LastFloor(tmp_path)
    assert last.read() == (None, None)
    last.keep(firmware(), None)
    assert repr(LastFloor(tmp_path).read()[0]) == repr(firmware())


def test_a_folder_that_takes_nothing_stops_nobody(tmp_path):
    (tmp_path / 'file').write_bytes(b'')
    LastFloor(tmp_path / 'file').keep(firmware(), None)


def test_the_next_start_is_made_for_the_last_floor(tmp_path, monkeypatch):
    """Nothing is made again when the same Floor comes; another one, or none of ours, has everything made for it."""
    from hxhost.main import Files
    hx_edit, made, make = real_data.path_of('HX_EDIT_DIR'), [], Files._make
    first = Files(hx_edit, tmp_path)
    first.choices.floor_names = lambda: 'real'
    assert first.follow(firmware())
    monkeypatch.setattr(Files, '_make', lambda self, *given: made.append(given) or make(self, *given))
    again = Files(hx_edit, tmp_path)
    assert made == [(firmware(), True)] and 'HD2_AmpNAMA2Full' in again.catalog()['models']
    again.choices.floor_names = lambda: 'real'
    assert again.follow(firmware()) == [] and len(made) == 1 and again.catalog() == first.catalog()
    other = Files(hx_edit, tmp_path)
    other.choices.floor_names = lambda: 'helix'                 # (the names were changed at the unit meanwhile)
    assert other.follow(firmware()) and other.catalog()['models'][AMP]['name'] != first.catalog()['models'][AMP]['name']
    assert Files(hx_edit, tmp_path).follow(firmware(nam_cost=3250))
    stock = Files(hx_edit, tmp_path)
    assert stock.follow(None) and 'HD2_AmpNAMA2Full' not in stock.catalog()['models']
    assert 'HD2_AmpNAMA2Full' not in Files(hx_edit, tmp_path).catalog()['models']


def test_names_chosen_here_count_where_the_floor_said_none(tmp_path):
    from hxhost.main import Files
    files = Files(real_data.path_of('HX_EDIT_DIR'), tmp_path)
    assert files.follow(None) == []
    before = files.catalog()['models'][AMP]['name']
    files.keep('realNames', 'realNames')
    assert Files(real_data.path_of('HX_EDIT_DIR'), tmp_path).catalog()['models'][AMP]['name'] != before


def test_without_a_floor_the_last_one_is_only_drawn(tmp_path):
    """The pages show the last Floor's models; what is asked of a Floor goes by the connection's own answer (SessionView.firmware)."""
    from hxhost.main import Files
    from hxhost.view import SessionView
    Files(real_data.path_of('HX_EDIT_DIR'), tmp_path).follow(firmware())
    files = Files(real_data.path_of('HX_EDIT_DIR'), tmp_path)
    store = next(line['message']['store'] for line in files.first('workbench', None) if line.get('message', {}).get('type') == 'store')
    assert 'HD2_AmpNAMA2Full' in files.catalog()['models'] and SessionView().firmware is None
    assert store['storeSlots'] is None and store['rows'] == [] and store['variants'] is None
