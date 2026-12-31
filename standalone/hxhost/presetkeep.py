"""Copies on this PC of the presets a Floor stores, so that only those that changed are read again.

The Floor tools' floor_presets.py says of each preset file its length, its count of saves and a 64-bit sum of its content (total()). A file's
number is setlist x 128 + the number the list of names gives with the preset (ListEntry.own): not the place, once a setlist was reordered.
A copy is the preset only while all three are the Floor's now, the length and the sum worked out from the copy itself. These are the
player's own presets: nothing of them is for a log.
"""
from __future__ import annotations

import logging
import operator
import os
import struct
import threading
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

from .client import EMPTY_NAME
from .protocol import PRESETS_PER_SETLIST

log = logging.getLogger(__name__)

FILES = 1024                                            # preset files on a Floor
FIRST = b"HX Unbound presets 2\n"
ENTRY = struct.Struct("<HII")                           # file number, count of saves, length; the bytes follow
MULTIPLIER = 0x915F77F5
_factors: tuple = ()                                    # its powers, modulo 2**32


def total(data: bytes) -> int:
    """The sum of a preset's bytes, as the Floor works it out: each word (little endian, zeros after the end) times the next power."""
    global _factors
    count, factors = -(-len(data) // 4), _factors
    if len(factors) < count:
        more, factor = [], 1
        for _ in range(max(count, 0x2000)):             # (32 KB: more than any preset seen)
            factor = factor * MULTIPLIER & 0xFFFFFFFF
            more.append(factor)
        _factors = factors = tuple(more)
    return sum(map(operator.mul, struct.unpack(f"<{count}I", data.ljust(4 * count, b"\0")), factors)) & 0xFFFFFFFFFFFFFFFF


@dataclass(frozen=True)
class Sum:
    """What the Floor says of a preset file."""
    length: int
    saves: int
    sum: int


@dataclass(frozen=True)
class Copy:
    """A preset as it was read."""
    saves: int
    blob: bytes

    def summed(self) -> Sum:
        """What the Floor says of a file that holds this."""
        return Sum(len(self.blob), self.saves, total(self.blob))


def sums_of(said: Any) -> Optional[tuple]:
    """The tool's output as a tuple of Sums (None: an empty place), by file number; None when it is anything else."""
    rows = said.get("presets") if isinstance(said, dict) else None
    if not isinstance(rows, list) or len(rows) != FILES:
        return None
    found: list = []
    for row in rows:
        if row is not None:
            if not isinstance(row, list) or len(row) != 3 or any(type(n) is not int for n in row):
                return None
            if not (0 < row[0] < 1 << 32 and 0 <= row[1] < 1 << 32 and 0 <= row[2] < 1 << 64):
                return None
            row = Sum(*row)
        found.append(row)
    return tuple(found)


def numbers_of(setlist: int, owns: Iterable) -> Optional[tuple]:
    """The file number of each place, from the numbers in the list of names; None when they are not one of this setlist's each."""
    first, numbers = setlist * PRESETS_PER_SETLIST, tuple(owns)
    whole = all(type(n) is int for n in numbers) and sorted(numbers) == list(range(first, first + PRESETS_PER_SETLIST))
    return numbers if whole and first + PRESETS_PER_SETLIST <= FILES else None


def known_places(setlist: int, listed: Sequence[tuple], sums: tuple, copies: Mapping[int, Any]) -> dict[int, Optional[int]]:
    """{place: the file number of its copy, or None for an empty place} of the places that need no reading. listed: (own, name) of each
    place, read after the sums. copies: those that are as the sums say."""
    found: dict = {}
    for place, number in enumerate(numbers_of(setlist, (own for own, _ in listed)) or ()):
        if sums[number] is None:
            if listed[place][1] in ("", EMPTY_NAME):    # (under a name it is in doubt, and read)
                found[place] = None
        elif number in copies:
            found[place] = number
    return found


@dataclass(frozen=True)
class Known:
    """For a reader of the whole Floor: what it need not read. written(): the places marked as written since the last call, or since
    before the Floor was asked for the sums: they are to be read, whatever was found for them."""
    sums: tuple
    copies: Mapping[int, Copy]
    written: Callable[[], set]

    def places(self, setlist: int, listed: Sequence[tuple]) -> dict[int, Optional[bytes]]:
        return {place: None if number is None else self.copies[number].blob
                for place, number in known_places(setlist, listed, self.sums, self.copies).items()}


class PresetKeep:
    """One file with all the copies. Without it, or with a damaged one, there are none, or fewer."""

    def __init__(self, file: Path):
        self._file, self._lock = Path(file), threading.Lock()

    def read(self) -> dict[int, Copy]:
        try:
            with self._lock:                            # (Windows replaces no file that is open)
                data = self._file.read_bytes()
        except FileNotFoundError:
            return {}
        except OSError as error:
            log.warning("the presets kept here were not read: %s", error)
            return {}
        found, at = {}, len(FIRST)
        if not data.startswith(FIRST):
            at = len(data)
            log.warning("the file of the presets kept here is damaged, or of another version")
        while at + ENTRY.size <= len(data):
            number, saves, length = ENTRY.unpack_from(data, at)
            at += ENTRY.size
            if number >= FILES or at + length > len(data):
                log.warning("the file of the presets kept here is damaged, or of another version")
                break
            found[number] = Copy(saves, data[at:at + length])
            at += length
        return found

    def write(self, copies: Mapping[int, Copy]) -> None:
        part, data = self._file.with_suffix(".part"), [FIRST]
        for number, copy in sorted(copies.items()):
            data += [ENTRY.pack(number, copy.saves, len(copy.blob)), copy.blob]
        try:
            with self._lock:
                self._file.parent.mkdir(parents=True, exist_ok=True)
                part.write_bytes(b"".join(data))
                os.replace(part, self._file)
        except OSError as error:                        # (then they are read again next time)
            log.warning("the presets were not kept here: %s", error)
