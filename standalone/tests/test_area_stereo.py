"""The stereo form of a model that has both, with HX Edit's own catalog: added from the picker on a made-up Floor, kept by
undo, copy and paste and another model."""
import preset_samples as samples
import pytest
from fakefloor import FakeFloor
from fakefloor.floor import StoredPreset
from hxhost import catalog as C
from hxhost import preset as P
from made_models import Shown, blobs
from page_host import firmware
from test_area_clip import Clipped
import real_data

DELAY = 'HD2_DelaySimpleDelay'


@pytest.fixture(scope='module')
def real():
    return C.load(real_data.path_of('HX_EDIT_DIR'), firmware())


class RealShown(Shown):
    def __init__(self, models):
        super().__init__()
        self.models = models
        self._catalog = {'forms': models.forms, 'lists': models.lists,
                         'models': {m.base: {'params': [], 'bypass': True} for m in models.models.values()}, 'controls': {}}


def empty(tools):
    """A Floor with one preset without blocks (the made-up presets' model numbers are other models of HX Edit's)."""
    one = tools.blank(samples.blob())
    return FakeFloor(tools, {(0, 0): StoredPreset('First', one)}, one)


@pytest.fixture
def desk(real, monkeypatch):
    monkeypatch.setattr('test_area_edit.Shown', lambda: RealShown(real))
    monkeypatch.setattr('test_area_edit.blobs', lambda: blobs(real))
    monkeypatch.setattr('test_area_edit.floor', empty)
    desk = Clipped()
    yield desk
    desk.session.close()


def test_the_stereo_tab_has_the_models_of_both_forms(real):
    delay = next(group for group in real.lists if group['name'] == 'Delay')
    folders = {folder['name']: folder for folder in delay['folders']}
    assert folders['Stereo']['form'] == 'stereo' and {s for s in folders['Mono']['models'] if real.find(s, True).stereo} <= set(folders['Stereo']['models'])
    assert DELAY in folders['Stereo']['models'] and real.forms[DELAY] == ('stereo',)


def test_a_new_stereo_block_is_shaped_as_the_stored_ones(real):
    """The block's kind and its values' number and types, as every stereo block of real presets has them."""
    found = set()
    for path in real_data.preset_files():
        for block in P.Preset.decode(path.read_bytes()).blocks():
            if real.form_of(block) == 'stereo':
                body = real.body(block.model)[20]
                values = body[7 if 7 in body else 11][4]
                assert (body[9], [type(v) for v in values]) == (block.kind, [type(v) for v in block.values]), (path.name, block.model)
                found.add(real[block.model].base)
    assert DELAY in found


def test_a_stereo_block_is_added_copied_and_changed(desk, real):
    mono, stereo = real.find(DELAY), real.find(DELAY, True)
    assert (mono.symbol, stereo.symbol) == (DELAY + 'Mono', DELAY + 'Stereo') and mono.id != stereo.id

    def block(grid):
        found = desk.preset.block(grid)
        return found.model, len(found.values), real.form_of(found)

    added = (stereo.id, len(stereo.defaults), 'stereo')
    desk.ask('add', {'dsp': 0, 'lane': 0, 'place': 1, 'symbol': DELAY, 'form': 'stereo'})
    assert not desk.said() and block(2) == added
    desk.ask('undo')
    assert desk.preset.element(2).type == 'empty'
    desk.ask('redo')
    assert block(2) == added

    desk.edit('copy', 2)
    desk.ask('edit', {'what': 'paste', 'at': {'dsp': 0, 'lane': 0, 'place': 3}})
    assert not desk.said() and block(4) == added

    def change(symbol, **form):
        desk.ask('model', {'dsp': 0, 'id': desk.session.view.ids.name_at(4), 'symbol': symbol, **form})
        assert not desk.said()
        return desk.preset.block(4).model

    other = 'HD2_DelayTransistorTape'
    assert change(other) == real.find(other, True).id                  # (no form named: it stays stereo)
    assert change(DELAY, form='mono') == mono.id
    assert change(DELAY, form='stereo') == stereo.id
    desk.ask('undo')
    assert desk.preset.block(4).model == mono.id
