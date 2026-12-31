"""A backup of the whole Floor, read from it and written as HX Edit's .hxb. Nothing on the Floor is written."""
from __future__ import annotations

import logging
import os
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, BinaryIO, Optional
from uuid import uuid4

from . import favfile, hxbackup, irfile
from .client import FloorClient
from .errors import FloorError, FolderClosed, LinkLost
from .floorjobs import FloorJobs
from .hxfiles import PRESETS, FilePreset, FileProblem, FileSetlist
from .irkeep import IrKeep, marked
from .preset import PresetError
from .presetkeep import Known
from .presetstore import WAIT, Held, PresetStore, damaged, where
from .protocol import K
from .tone import ToneError

log = logging.getLogger(__name__)


class Stopped(Exception):
    """The user asked to stop."""


@dataclass
class Taken:
    """backup, and what is not in it: places and slots that could not be read or written as a file. (Damaged presets are in it, as bytes.)"""
    backup: hxbackup.Backup
    presets: list = field(default_factory=list)             # (setlist, number)
    irs: list = field(default_factory=list)                 # slots from 0
    favourites: int = 0
    odd: list = field(default_factory=list)                 # (setlist, number): whole presets no file of HX Edit can hold; in it as bytes too


@dataclass(frozen=True)
class _Row:
    """A place as it goes into a file. bad: (name, bytes) of a damaged preset, or of an odd one: whole, and no file of HX Edit can hold it.
    lost: it could not be read."""
    preset: Optional[FilePreset] = None
    bad: Optional[tuple] = None
    odd: bool = False
    lost: bool = False


class FloorReader:
    """told(text): a line about how far it is. check(): raises Stopped. known(): for the whole Floor, what need not be read
    (presetkeep.Known), or None. keep: the copies of IRs on this PC; without it every IR is read."""

    def __init__(self, client: Callable[[], FloorClient], jobs: FloorJobs, catalog: Any, store: PresetStore,
                 told: Callable[[str], None] = lambda text: None, check: Callable[[], None] = lambda: None,
                 known: Callable[[], Optional[Known]] = lambda: None, keep: Optional[IrKeep] = None):
        self._client, self._jobs, self._catalog, self._store, self._told, self._check = client, jobs, catalog, store, told, check
        self._known, self._keep = known, keep

    def setlist(self, number: int, name: str, left_out: list, odd: Optional[list] = None) -> FileSetlist:
        """odd: for a backup, which keeps the bytes of a preset that cannot be written as a file; else that one is left out."""
        return self._joined(number, name, self._rows(number, range(PRESETS)), left_out, odd)

    def _rows(self, number: int, places: Iterable[int], known: Optional[Known] = None) -> dict[int, _Row]:
        listed = self._store.listed(number)
        names = {entry.index: entry.name for entry in listed}
        there = known.places(number, [(entry.own, entry.name) for entry in listed]) if known else {}
        rows = {}
        for place in places:
            self._check()
            rows[place] = self._row(number, place, lambda: self._store.read(number, place, names) if place not in there else
                                    there[place] and Held(names[place], there[place]))
        return rows

    def _row(self, number: int, place: int, read: Callable[[], Optional[Held]]) -> _Row:
        try:
            held = read()
            if held and damaged(held.blob):
                return _Row(bad=(held.name, held.blob))
            return _Row(FilePreset.of(held.name, held.blob, self._catalog) if held else None)
        except LinkLost:
            raise
        except (FloorError, PresetError) as error:
            log.warning("preset %d:%d is not written as a file: %s", number, place, error)
            return _Row(bad=(held.name, held.blob), odd=True) if isinstance(error, ToneError) else _Row(lost=True)

    @staticmethod
    def _joined(number: int, name: str, rows: dict[int, _Row], left_out: list, odd: Optional[list]) -> FileSetlist:
        left_out += [(number, place) for place, row in rows.items() if row.lost or row.odd and odd is None]
        if odd is not None:
            odd += [(number, place) for place, row in rows.items() if row.odd]
        return FileSetlist(name, tuple(row.preset for row in rows.values()),
                           {place: row.bad for place, row in rows.items() if row.bad and not (row.odd and odd is None)})

    def _setlists(self, names: list[str]) -> list[dict]:
        """The rows of every setlist: read, or known; what was written meanwhile is read again."""
        known, setlists = self._known(), []
        self._check()
        for number, name in enumerate(names):
            self._told(f"Reading {name} ({number + 1} of {len(names)}) ...")
            setlists.append(self._rows(number, range(PRESETS), known))
        while known and (written := {spot for spot in known.written() if spot[0] < len(names)}):
            for number in sorted({setlist for setlist, _ in written}):
                setlists[number].update(self._rows(number, sorted(place for setlist, place in written if setlist == number)))
        return setlists

    def setlist_names(self) -> list[str]:
        with self._jobs.turn(WAIT):
            return [entry.name for entry in self._client().setlists()]

    def everything(self) -> Taken:
        names, left_out, bad, odd = self.setlist_names(), [], [], []
        setlists = [self._joined(number, name, rows, left_out, odd) for number, (name, rows) in enumerate(zip(names, self._setlists(names)))]
        self._told("Reading the IRs ...")
        irs = self.irs(bad)
        with self._jobs.turn(WAIT):
            settings, favourites = self._client().all_settings(), self._client().favourites()
            favourites = [self._favourite(entry) for entry in favourites]
        named = hxbackup.settings_file(lambda group, number: settings.get(group, {}).get(number))
        offsets = {number: settings[2][number] for number in hxbackup.OFFSETS if settings.get(2, {}).get(number) is not None}
        return Taken(hxbackup.Backup(tuple(setlists), irs, named, tuple(favourites), int(time.time()), numbers=offsets),
                     left_out, bad, len(favourites), odd)

    def irs(self, bad: list) -> dict:
        """{slot from 0: (name, samples)}. A copy on this PC stands for an IR when its hash is the one in the list, which is read here."""
        with self._jobs.turn(WAIT):
            entries = self._client().irs()
        copies = self._keep.read() if self._keep else {}
        found, read = {}, 0
        try:
            for entry in entries:
                self._check()
                word = entry.raw.get(K.HASH)
                if word in copies and not marked(entry):
                    found[entry.index] = (entry.name, copies[word])
                    continue
                try:
                    read += 1
                    with self._jobs.irs(WAIT):
                        samples = self._client().read_ir(entry.index)
                    if word != irfile.digest(samples):
                        raise FloorError("the samples do not match the list")
                    found[entry.index] = (entry.name, samples)
                    if self._keep:
                        copies[word] = samples
                except LinkLost:
                    raise
                except FloorError:
                    bad.append(entry.index)
        finally:                                        # (after a stop too: what was read is as the list says)
            if self._keep:
                log.info("%d of %d IRs were read from the Floor", read, len(entries))
                self._keep.write(copies, [entry.raw.get(K.HASH) for entry in entries])
        return found

    def _favourite(self, entry: Any) -> dict:
        return favfile.entry(entry.name, self._client().read_favourite(entry.index), self._catalog)


def _new_part(path: Path) -> BinaryIO:
    """A new file beside path, open; its name is a short one, for a path that Windows just takes. (tempfile tries name after name without end in a folder where Windows lets no file be made.)"""
    try:
        return path.with_name(f"{uuid4().hex[:8]}.part").open("xb")
    except PermissionError as error:
        raise FolderClosed(*error.args) from error


def write_file(path: Path, data: bytes, check: Callable[[bytes], None] = lambda there: None) -> None:
    """The whole file or, on a failure, what was there before. check(its bytes as read back) raises before the older file goes."""
    path = Path(path)
    file = _new_part(path)
    part = Path(file.name)
    try:
        with file:
            file.write(data)
        check(part.read_bytes())
        os.replace(part, path)
    except BaseException:
        part.unlink(missing_ok=True)
        raise


def try_place(path: Path) -> None:
    """Before a long reading: OSError when write_file could not put a file there."""
    path = Path(path)
    with _new_part(path) as file:
        pass
    Path(file.name).unlink()
    if path.exists():
        with path.open("r+b"):
            pass


def save_backup(path: Path, backup: hxbackup.Backup) -> None:
    """Written, read back from the disk and compared, and only then put in the place of an older file."""
    def check(there: bytes) -> None:
        found = hxbackup.read(there)
        if found != backup:
            raise FileProblem(f"No backup was made: the file would not hold what the Floor holds at {_differs(backup, found)}.")
    write_file(path, hxbackup.write(backup), check)


def _differs(one: hxbackup.Backup, other: hxbackup.Backup) -> str:
    """The first thing that is another, in words."""
    names = tuple(setlist.name for setlist in one.setlists)
    if names != tuple(setlist.name for setlist in other.setlists):
        return "the names of the setlists"
    for setlist, (ours, theirs) in enumerate(zip(one.setlists, other.setlists)):
        for number in range(PRESETS):
            if ours.presets[number] != theirs.presets[number] or ours.damaged.get(number) != theirs.damaged.get(number):
                return where((setlist, number), names)
    if slots := [slot for slot in sorted({*one.irs, *other.irs}) if one.irs.get(slot) != other.irs.get(slot)]:
        return f"IR slot {slots[0] + 1}"
    return "the settings" if one.settings != other.settings else "the favourites" if one.favourites != other.favourites else "the user defaults"
