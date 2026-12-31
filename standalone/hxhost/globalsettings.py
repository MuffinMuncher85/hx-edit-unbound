"""Which of the Floor's Global Settings a restore writes, and in which form.

The Floor stores what it is sent, checked or not, so each setting here has its kind and its range: those of
src/floor_settings_list.json for the rows of the Floor's menu, of the firmware's list (docs/settings_list.json of HX Unbound Floor,
read from the stock firmware) for the others, which it would not offer on a page: here it is the player's own value that goes back, and of geq.py for the Global EQ. A setting whose kind or range is not known is not here.
"""
from __future__ import annotations

from typing import Any, Optional

from .editor import module
from .geq import SETTINGS as EQ, Setting, fits as fits_in, same as same_value

SWITCH, WHOLE, NUMBER = "switch", "whole", "number"


def _of(kind: str, lo: float, hi: float, *numbers: int) -> dict:
    return {n: Setting(n, lo, hi, whole=kind == WHOLE, switch=kind == SWITCH) for n in numbers}


MENU = {**_of(SWITCH, 0, 1, 0, 1, 2, 3, 4, 5, 19, 25, 26, 27, 31, 65),
        **_of(WHOLE, 0, 1, 6, 67, 68, 69, 70, 73, 102, 103, 104, 117, 126, 127, 128, 136), **_of(WHOLE, 0, 2, 14, 20, 66, 71, 72),
        **_of(WHOLE, 0, 3, 17), **_of(WHOLE, 0, 7, 18), **_of(WHOLE, 0, 18, 32), **_of(NUMBER, 20.0, 240.0, 15)}
TUNER = {**_of(WHOLE, 0, 9, 85), **_of(NUMBER, 425.0, 455.0, 86), **_of(SWITCH, 0, 1, 87), **_of(WHOLE, -25, 25, 88, 89, 90, 91, 92, 93),
         **_of(WHOLE, 0, 2, 100), **_of(WHOLE, 0, 6, 101), **_of(WHOLE, 0, 1, 133)}
# Not on the Floor's menu: the screens' brightness, the guitar input, and what the Floor sends a Variax while Variax Settings is Global.
# Without its model (34): the Floor's own restore stores that one without using it, and why is not known.
OTHERS = {**_of(WHOLE, 0, 100, 22, 24), **_of(WHOLE, 0, 13, 23), **_of(WHOLE, 0, 8, 30), **_of(WHOLE, 0, 2, 134),
          **_of(SWITCH, 0, 1, 80, 81), **_of(WHOLE, 0, 1, 84),
          **_of(SWITCH, 0, 1, 33, 38), **_of(NUMBER, -0.1, 10.0, 35, 36), **_of(WHOLE, 0, 7, 37), **_of(WHOLE, -12, 12, 39, 40, 41, 42, 43, 44),
          **_of(NUMBER, 0.0, 1.0, 105, 106, 107, 108, 109, 110)}
RESTORED = {**EQ, **MENU, **TUNER, **OTHERS}

# What the player has to know before the yes.
MINDED = {**dict.fromkeys((0, 1), "changes how loud the outputs are"), **dict.fromkeys((2, 3, 4, 5), "changes the level to and from connected gear"),
          **dict.fromkeys((30, 31, 32, 134), "changes the input level or sound"), 6: "changes the digital link to connected gear",
          **dict.fromkeys((14, 15), "changes the tempo that presets play at"),
          **dict.fromkeys((68, 69, 70), "flips a pedal: a volume pedal can jump to full"), 128: "may take Path 2 from presets"}

# On the Floor's menu, but only set there: phantom power, the audio clock, MIDI and USB routing (they can cut off this editor or other
# gear), and those whose range is not known.
ON_THE_FLOOR = frozenset({7, 8, 9, 10, 11, 12, 13, 76, 77, 79, 135, 150, 153, 156, 158, 159, 160, 161, 164})
# No settings of the player's: the loaded preset's own values, the Floor's bookkeeping, and what it measures (jacks, the volume knob).
NOT_THE_PLAYERS = frozenset({16, *range(45, 57), *range(111, 117), 21, 28, 29, 78, 151, 152, 157, 162, 163})
# Where HX Unbound keeps its own: a backup's value for them means something else. OWN: those that hold its settings.
UNBOUND = frozenset({*range(57, 64), 74, *range(118, 126), *range(129, 133)})
OWN = frozenset({58, 59, 62, 63, 120, 121, 123, 124, 125, 130, 131, 132})


def fits(number: Any, value: Any) -> Optional[Any]:
    """The value as it is to be written, or None: no such setting here, another kind or out of its range."""
    return fits_in(number, value, RESTORED)


def same(one: Any, other: Any) -> bool:
    """The same value of the same kind: on and 1 are two (the Floor would store either)."""
    return isinstance(one, bool) == isinstance(other, bool) and isinstance(one, float) == isinstance(other, float) and same_value(one, other)


def alike(number: int, value: Any) -> bool:
    """Whether what the Floor holds there is of the kind this setting is to have."""
    setting = RESTORED[number]
    return type(value) is (bool if setting.switch else int if setting.whole else float)


def own(number: int, value: Any) -> bool:
    """Whether a backup's value holds settings of HX Unbound (one of Line 6's firmware has something else there)."""
    return number in OWN and module("floor_unbound").valid(value)


def _rows() -> dict:
    return {row["id"]: row for row in module("floor_settings").load_list()["settings"] if not row.get("ours")}


def names(numbers: dict) -> dict[int, str]:
    """{number: name}: the Floor's word where its menu has the setting, else the one given ({number: HX Edit's name})."""
    rows = _rows()
    return {n: rows[n]["name"] if n in rows else "Global EQ " * (n in EQ) + name for n, name in numbers.items()}


def becomes(number: int, old: Any, new: Any) -> str:
    """" (Line becomes Instrument: changes ...)" of a setting to be careful with; "" of any other."""
    if number not in MINDED:
        return ""
    row = _rows().get(number, {})
    was, now = (module("floor_settings").value_text(row, value)[0] for value in (old, new))
    return f" ({was} becomes {now}: {MINDED[number]})"
