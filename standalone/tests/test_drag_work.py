"""What a drag of a knob costs: the work is counted, not timed, so a busy PC changes nothing. In these tests a view during a drag is
due only long after the drag is over, or at once."""
import sys
import threading
import time
from dataclasses import replace

import pytest

import hxhost.main as host
import preset_samples
from hxhost import floorjobs, pagestate
from hxhost.floorjobs import FloorJobs
from hxhost.preset import Preset
from hxhost.protocol import Ed, K, Sub
from made_up import floor
from test_pages import App, StandIn, block, change
from test_session import PACE, Rig

MOVES = 60


def drag(ask, first=0.2, end=0.8, moves=MOVES):
    ask(first, 'begin')
    for n in range(moves):
        ask(first + n / 1000, 'move')
        time.sleep(0.001)
    ask(end, 'end')


@pytest.fixture
def rig():
    rig = Rig(floor(), replace(PACE, drag=60.0, held=60.0))
    yield rig
    rig.session.close()


def turn(rig):
    return lambda value, phase: rig.session.ask(lambda: rig.session.set_value(1, 1, value, phase))


def test_the_moves_of_a_drag_make_no_views(rig):
    seen = len(rig.views)
    drag(turn(rig))
    rig.rest()
    assert len(rig.sent(Ed.SET_VALUE)) == MOVES + 1                      # (the first one is at the value of the begin)
    assert len(rig.views) - seen <= 3 and rig.value(1, 1) == pytest.approx(0.8)
    assert rig.view.undo.at == 1 and rig.view.changed
    rig.do('undo')
    rig.rest()
    assert rig.value(1, 1) == 0.5 and not rig.view.undo.can_undo


def test_a_change_at_the_unit_is_seen_while_a_knob_is_held_still():
    rig = Rig(floor(), replace(PACE, drag=0.05, held=0.1))
    try:
        on = rig.view.preset.block(1).enabled
        turn(rig)(0.7, 'begin')
        rig.until(lambda v: v.preset.block(1).values[1] == pytest.approx(0.7))
        turn(rig)(0.75, 'move')                         # (the last one before the hand rests is shown too)
        rig.until(lambda v: v.preset.block(1).values[1] == 0.75)
        rig.fake.foot_bypass(1, not on)
        rig.until(lambda v: v.preset.block(1).enabled is not on)
        assert rig.session._drag is not None
    finally:
        rig.session.close()


def test_a_drag_is_told_and_so_is_its_rest():
    rig, told = Rig(floor(), replace(PACE, held=0.1)), []
    try:
        rig.session.on_drag = told.append
        turn(rig)(0.7, 'begin')
        rig.until(lambda v: told == [True, False])      # (nobody lets go, and nothing else is asked)
        assert not rig.session.dragging
        turn(rig)(0.8, 'move')
        rig.until(lambda v: len(told) == 4)
        turn(rig)(0.9, 'end')
        rig.rest()
        assert told == [True, False] * 2 and rig.value(1, 1) == pytest.approx(0.9)
    finally:
        rig.session.close()


def test_the_pages_state_is_not_made_for_each_move(monkeypatch):
    made, real = [], StandIn.state
    monkeypatch.setattr(StandIn, 'state', lambda self, view: made.append(view) or real(self, view))
    monkeypatch.setattr('test_pages.Pace', lambda **more: replace(PACE, drag=60.0, held=60.0))
    app = App()
    try:
        app.tell(type='ready', page='workbench')
        app.until(lambda s: s['preset'])
        before, posted = len(made), len(app.posts('state'))
        # (one after the other: none takes the place of one that waits)
        for n in range(MOVES):
            app.ask('set', change(value=0.2 + n / 100, phase='begin' if n == 0 else 'end' if n == MOVES - 1 else 'move'))
            end = time.monotonic() + 3
            while sum(c == Ed.SET_VALUE for _, c, _ in app.fake.requests) <= n:
                assert time.monotonic() < end
                time.sleep(0.001)
        app.until(lambda s: block(s)['values'][1] == pytest.approx(0.79) and s['undoAt'] == 1)
        assert len(made) - before <= 8 and len(app.posts('state')) - posted <= 4
        assert app.fake.requests[-1][2][K.VALUE] == pytest.approx(0.79)
    finally:
        app.end()


def test_a_move_after_a_load_changes_nothing(rig):
    turn(rig)(0.7, 'begin')
    end = time.monotonic() + 5
    while not (rig.sent(Ed.SET_VALUE) and rig.session.dragging):
        assert time.monotonic() < end
        time.sleep(0.002)
    rig.do('load', 0, 1)
    rig.until(lambda v: v.place.number == 1)
    count = len(rig.sent(Ed.SET_VALUE))
    turn(rig)(0.1, 'move')
    rig.rest()
    assert not rig.session.dragging and len(rig.sent(Ed.SET_VALUE)) == count


def test_a_state_reads_the_presets_lists_once(monkeypatch):
    from hxhost.blockids import BlockIds
    from hxhost.catalog import Catalog
    from hxhost.view import SessionView
    preset, asked = Preset.decode(floor().presets[0, 0].blob), []
    for name in ('switches', 'controllers', 'snapshots'):
        monkeypatch.setattr(Preset, name, lambda self, name=name, real=getattr(Preset, name): asked.append(name) or real(self))
    pagestate.state(SessionView(connected=True, preset=preset, ids=BlockIds.of(preset), selected=1), Catalog({}, [], {}))
    assert sorted(asked) == ['controllers', 'snapshots', 'switches']


def test_a_job_in_the_background_waits_for_a_drag_but_not_for_ever(monkeypatch):
    jobs, on = FloorJobs(None), threading.Event()
    jobs.dragging = on.is_set
    on.set()
    passed = threading.Event()
    threading.Thread(target=lambda: (jobs.give_way(threading.Event()), passed.set()), daemon=True).start()
    assert not passed.wait(0.2)
    on.clear()
    assert passed.wait(5)
    on.set()
    monkeypatch.setattr(floorjobs, 'DRAG', 0.1)
    jobs.give_way(threading.Event())


def test_threads_change_quicker_during_a_drag_only():
    usual = sys.getswitchinterval()
    try:
        host.quick(True)
        assert sys.getswitchinterval() == pytest.approx(host.QUICK)
    finally:
        host.quick(False)
    assert sys.getswitchinterval() == pytest.approx(usual) == pytest.approx(host.USUAL)


def test_a_model_put_there_at_the_unit_limits_the_moves_that_follow(monkeypatch):
    real = StandIn.__init__

    def init(self):
        real(self)
        self._catalog['models']['M20'] = {'params': [{'id': f'p{n}', 'min': 0.0, 'max': 0.3, 'kind': 'knob'} for n in range(3)], 'bypass': True}
    monkeypatch.setattr(StandIn, '__init__', init)
    app = App()
    try:
        app.tell(type='ready', page='workbench')
        app.until(lambda s: s['preset'])
        app.ask('set', change(value=0.2, phase='begin'))
        app.until(lambda s: abs(block(s)['values'][1] - 0.2) < 1e-3)
        parts = preset_samples.sections()
        parts[0][22][1] = preset_samples.block(20, 0.25, 0.2, 3)
        with app.fake._lock:
            app.fake.buffer = preset_samples.blob(parts)
            app.fake._tell_block(Sub.MODEL, {K.BLOCK: 1})
        app.until(lambda s: block(s)['model'] == 'M20')
        app.ask('set', change(value=0.9, phase='move'))
        app.ask('set', change(value=0.9, phase='end'))
        app.until(lambda s: abs(block(s)['values'][1] - 0.3) < 1e-3)
        assert max(p.get(K.VALUE) for _, cmd, p in app.fake.requests if cmd == Ed.SET_VALUE) < 0.301
    finally:
        app.end()
