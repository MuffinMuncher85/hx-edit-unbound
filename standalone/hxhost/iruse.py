"""Which stored presets play an IR slot: asked before a slot is emptied, since a cleared slot does not come back.

Every stored preset is read once for each connection, one at a time, slowly while the player edits. A place that is
written, here or at the unit, is read again. Where the Floor can say first which presets are as they were (presetkeep.py), those are taken
from this PC, a place it calls empty and lists without a name is empty, and only the others are read; one that was written since the connection began is always read. Until all of them are read, `complete` is False and nobody may say that no
preset uses a slot.

A preset names an IR by its slot's number and by the IR's hash. Which of the two the Floor goes by, when they do not
agree, is not known for sure: both slots count as used.

A place whose bytes are no whole preset, twice alike, is damaged. It counts as one that could not be read: it may use any slot.
"""
from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any, Optional

from .client import FloorClient
from .errors import FloorError, LinkLost
from .floorjobs import FloorJobs, JobBusy
from .irslots import hash_of
from .players import numbers_played
from .preset import Preset
from .presetkeep import FILES, Copy, Known, PresetKeep, Sum, known_places, numbers_of, total
from .presetstore import damaged
from .protocol import PRESETS_PER_SETLIST

log = logging.getLogger(__name__)

SLOTS = 128
QUIET = 1.0                                             # s without an edit until the reading goes on at its full pace
BUSY = 0.5                                              # s between two presets while the player edits
SHORT = 0.15                                            # s: after a longer read the link rests as long as that took (client.py rests after each)
TELL = 0.5                                              # s between two words about how far it is
TRIES = 3                                               # then a place that cannot be read is left, and told as that
STUCK = 40.0                                            # s without another preset read until nobody waits for it any more
EVERYWHERE = frozenset(divmod(number, PRESETS_PER_SETLIST) for number in range(FILES))
AGAIN = 1.0                                             # s until a list that could not be read is asked for again


@dataclass(frozen=True)
class Named:
    """The IRs a stored preset names. numbers: of slots, from 1, in any snapshot and under any controller."""
    numbers: frozenset
    hashes: frozenset

    def slots(self, held: dict, by_hash: dict) -> set:
        """held: {slot: hash} of the Floor now; by_hash: {hash: slots}."""
        found = {n for n in self.numbers if 1 <= n <= SLOTS}
        for word in self.hashes:
            if not any(held.get(n) == word for n in found):
                found |= by_hash.get(word, set())
        return found


@dataclass(frozen=True)
class Read:
    """A place that holds a preset. blob: None when it could not be read."""
    setlist: int
    number: int
    name: str
    blob: Optional[bytes]


def named(preset: Preset, catalog: Any, plays: Callable[[str], bool]) -> Named:
    """plays(model): whether that block's number is one of an IR slot."""
    numbers, table = numbers_played(preset, catalog, plays), preset.ir_hashes       # (the table has every slot's, not only the used)
    hashes = {table[n - 1] for n in numbers if 1 <= n <= len(table)} | {block.ir_hash for block in preset.blocks()}
    return Named(frozenset(numbers), frozenset(word.rstrip("\0") for word in hashes if word and word.rstrip("\0")))


class IrUse:
    """irs() gives the Floor's IR list as it is known now. told() is called, on any thread, when more is known. sums(client, gone): what
    the Floor says of its preset files now (presetkeep.sums_of), or None. keep: the copies of presets on this PC."""

    def __init__(self, jobs: FloorJobs, catalog: Any, plays: Callable[[str], bool], irs: Callable[[], tuple], told: Callable[[], None],
                 sums: Callable[[FloorClient, threading.Event], Optional[tuple]] = lambda client, gone: None, keep: Optional[PresetKeep] = None):
        self._jobs, self._catalog, self._plays, self._irs, self._told = jobs, catalog, plays, irs, told
        self._ask_sums, self._keep = sums, keep
        self._changed = threading.Condition()           # guards all that follows
        self._gone = threading.Event()
        self._gone.set()
        self._total = 0                                 # places; 0: not even their number is known
        self._due: set = set()                          # (setlist, number) of the places to read
        self._reading: Optional[tuple] = None
        self._found: dict[tuple, Optional[Named]] = {}  # of the places that hold a preset; None: it could not be read
        self._blobs: dict[tuple, bytes] = {}            # of the places that were read and hold a preset
        self._names: dict[int, tuple] = {}              # setlist: ((the preset's own number, its name) by place)
        self._names_due: set = set()
        self._failed: dict[tuple, int] = {}
        self._doubted: dict[tuple, bytes] = {}          # what was read there is no whole preset; damaged: it was read twice
        self._damaged: dict[tuple, bytes] = {}
        self._sums: tuple = ()                          # asked before any preset was read
        self._copies: dict[int, Copy] = {}              # by file number: those that are as the sums say
        self._same: dict[tuple, bytes] = {}             # by (length, sum): of the copies; many a preset is stored in several places
        self._unkept: set = set()                       # setlists with copies the file on this PC does not have yet
        self._written: dict[tuple, int] = {}            # places written, or perhaps, since the connection began: no copy stands for them
        self._writes = 0                                # each has the count of its last one
        self._hurry = False
        self._awaited = 0                               # how many jobs wait in every()
        self._stirred = self._told_at = 0.0
        self._last: Any = None
        self._version = 0
        self.changes = 0                                # places marked to be read again, so far

    # -- the connection
    def arrive(self, client: FloorClient, gone: threading.Event) -> None:
        """gone is set, and leave() called, when this connection ends."""
        self.leave()
        with self._changed:
            self._gone = gone
        threading.Thread(target=self._run, args=(client, gone), name="ir-use", daemon=True).start()

    def leave(self) -> None:
        with self._changed:
            self._gone.set()
            self._total, self._reading, self._hurry = 0, None, False
            for held in (self._due, self._found, self._blobs, self._names, self._names_due, self._failed, self._doubted, self._damaged, self._unkept, self._written):
                held.clear()
            self._sums, self._copies, self._same = (), {}, {}
            self._changed.notify_all()

    # -- what changes it
    def stored(self, setlist: int, number: int) -> None:
        """That place was written, or is about to be."""
        with self._changed:
            self._wrote([(setlist, number)])
            if not self._total:
                return
            self._mark((setlist, number))
        self._tell()

    def told(self, *spots: tuple) -> None:
        """The Floor says these places are others, or any of them if none is named: a backup under way does not take its copies of them.
        From any thread, at once; stored() or restart() follows."""
        with self._changed:
            self._wrote(spots or EVERYWHERE)

    def restart(self) -> None:
        """Anything may have changed."""
        with self._changed:
            self._wrote(EVERYWHERE)
            for spot in self._places():
                self._mark(spot)
        self._tell()

    def stir(self) -> None:
        """The player does something: the reading makes room."""
        self._stirred = time.monotonic()

    def hurry(self) -> None:
        """The player waits for it."""
        with self._changed:
            self._hurry = True
            self._changed.notify_all()

    def look_again(self, client: FloorClient) -> bool:
        """Before something is cleared: the lists of names are compared with those the reading saw, since a change at the unit may
        not have been told. Whether all is still known. The caller has the jobs' turn."""
        for setlist in range(len(client.setlists())):
            now = _listed(client, setlist)
            with self._changed:
                before = self._names.get(setlist, ())
                for number in range(PRESETS_PER_SETLIST):
                    if now[number:number + 1] != before[number:number + 1]:
                        if before:                      # (else the list was not read yet)
                            self._wrote([(setlist, number)])
                        self._mark((setlist, number))
        self._tell()
        return self.complete

    def every(self, client: FloorClient, stop: threading.Event) -> Optional[list[Read]]:
        """All stored presets, for another part that needs them: read once for all. It waits until they are; None when stop is set,
        or when the reading does not get on."""
        with self._changed:
            self._awaited += 1
        try:
            with self._jobs.turn(wait=30):
                self.look_again(client)
            return self._all_read(stop)
        except JobBusy as error:
            log.warning("the stored presets were not looked at: %s", error)
            return None
        finally:
            with self._changed:
                self._awaited -= 1

    def _all_read(self, stop: threading.Event) -> Optional[list[Read]]:
        seen, since = -1, time.monotonic()
        while not stop.is_set() and time.monotonic() - since < STUCK:
            with self._changed:
                if self._total > 0 and not self._due and self._reading is None:
                    return [Read(*spot, self._name(spot), self._blobs.get(spot)) for spot in sorted(self._found)]
                if self._done() != seen:
                    seen, since = self._done(), time.monotonic()
                self._changed.wait(0.1)
        return None

    def _wrote(self, spots: Any) -> None:
        self._writes += 1
        self._written.update(dict.fromkeys(spots, self._writes))

    def known(self, client: FloorClient, stop: threading.Event) -> Optional[Known]:
        """What a reader of the whole Floor need not read, by what the Floor says now; None: nothing. stop: it is not wanted any more."""
        if self._keep is None:
            return None
        with self._changed:
            gone, seen = self._gone, self._writes

        def written() -> set:
            nonlocal gone, seen
            with self._changed:
                if self._gone is not gone or gone.is_set():     # (another connection: what was written meanwhile was not told)
                    gone, seen = self._gone, self._writes
                    return set(EVERYWHERE)
                before, seen = seen, self._writes
                return {spot for spot, count in self._written.items() if count > before}
        try:
            if not (sums := self._ask_sums(client, _Until(stop, gone.is_set))):
                return None
            return Known(sums, {number: copy for number, copy in self._keep.read().items() if copy.summed() == sums[number]}, written)
        except LinkLost:
            raise
        except Exception as error:
            log.warning("the presets kept here are not used: %s", type(error).__name__)
            return None

    def _mark(self, spot: tuple) -> None:
        if self._total:
            self.changes += 1
            self._due.add(spot)
            self._blobs.pop(spot, None)
            self._names_due.add(spot[0])
            for held in (self._failed, self._doubted, self._damaged):
                held.pop(spot, None)
            self._changed.notify_all()

    # -- what is known
    @property
    def complete(self) -> bool:
        with self._changed:
            return self._total > 0 and not self._due and self._reading is None

    def damaged(self) -> dict[tuple, bytes]:
        """{(setlist, number): bytes} of the places found damaged so far."""
        with self._changed:
            return dict(self._damaged)

    def unknown(self, spot: tuple) -> bool:
        """Whether that place is still to be read."""
        with self._changed:
            return not self._total or spot in self._due or spot == self._reading

    def progress(self) -> str:
        with self._changed:
            return f"{self._done()} of {self._total} places are read" if self._total else "the reading has not begun"

    @staticmethod
    def users(slots: Any, message: dict) -> list[dict]:
        """The presets that use one of these slots, and those that may (unread: True), of a message()."""
        wanted = set(slots)
        return [row for row in message["usage"] if wanted & set(row["slots"])] + [{**row, "unread": True} for row in message["read"]["unread"]]

    def message(self) -> dict:
        """The pages' `usage` (CONTRACT.md 2). Its version is another one whenever the users, or what is not known, are others."""
        held = {entry.index + 1: hash_of(entry) for entry in self._irs()}
        by_hash: dict[str, set] = {}
        for slot, word in held.items():
            by_hash.setdefault(word, set()).add(slot)
        with self._changed:
            rows, unread = [], []
            for spot, found in sorted(self._found.items(), key=lambda item: item[0]):
                row = {"setlist": spot[0], "preset": spot[1], "name": self._name(spot)}
                if found is None:
                    unread.append({**row, "damaged": True} if spot in self._damaged else row)
                elif slots := found.slots(held, by_hash):
                    rows.append({**row, "slots": sorted(slots)})
            state = "off" if not self._total else "reading" if self._due or self._reading else "read"
            if (state, rows, unread) != self._last:
                self._last = state, rows, unread
                self._version += 1
            return {"type": "usage", "usage": rows,
                    "read": {"state": state, "done": self._done(), "of": self._total, "unread": unread, "version": self._version}}

    def _name(self, spot: tuple) -> str:
        names = self._names.get(spot[0], ())
        return str(names[spot[1]][1])[:48] if spot[1] < len(names) else ""

    def _done(self) -> int:
        return self._total - len(self._due | ({self._reading} if self._reading else set()))

    def _places(self) -> list:
        return [(setlist, number) for setlist in range(self._total // PRESETS_PER_SETLIST) for number in range(PRESETS_PER_SETLIST)]

    # -- the reading, on a thread of the connection's own
    def _run(self, client: FloorClient, gone: threading.Event) -> None:
        try:
            while not gone.is_set() and not self._begin(client, gone):
                gone.wait(AGAIN)
            self._guarded(self._recall, client, gone)
            while (spot := self._next(gone)) is not None:
                begun = time.monotonic()
                self._read(client, spot, gone)
                self._tell(self.complete)
                self._guarded(self._store, spot[0])
                self._rest(time.monotonic() - begun, gone)
        except LinkLost as error:                       # (the next connection begins anew)
            log.info("the stored presets were not all read: %s", error)
        except Exception:                               # (it is never complete then: nothing is cleared by a guess)
            log.exception("the stored presets are not read any more")

    def _begin(self, client: FloorClient, gone: threading.Event) -> bool:
        try:
            with self._jobs.turn(wait=30):
                count = len(client.setlists())
        except LinkLost:
            raise
        except (FloorError, JobBusy) as error:
            log.warning("the setlists were not read: %s", error)
            return False
        with self._changed:
            if not gone.is_set():
                self._total = count * PRESETS_PER_SETLIST
                for spot in self._places():
                    self._mark(spot)
        return True

    @staticmethod
    def _guarded(do: Callable, *given: Any) -> None:
        """What only makes the reading shorter: without it every preset is read."""
        try:
            do(*given)
        except LinkLost:
            raise
        except Exception as error:                      # (no words of it: they could hold a part of a preset)
            log.warning("the presets kept here are not used: %s", type(error).__name__)

    def _recall(self, client: FloorClient, gone: threading.Event) -> None:
        """Takes what is as it was from this PC. The sums come first: whatever is written after them is read."""
        if self._keep is None:
            return
        self._jobs.give_way(_Until(gone, lambda: self._awaited > 0))
        with ThreadPoolExecutor(1, "ir-use-kept") as beside:         # (this PC's part, while the Floor does its own)
            over = threading.Event()
            ready = beside.submit(self._made_ready, over)
            try:
                if not (sums := self._ask_sums(client, gone)) or gone.is_set():
                    return
                kept = {number: (copy, found) for number, (copy, summed, found) in ready.result().items() if summed == sums[number]}
            finally:
                over.set()
        with self._changed:
            if gone.is_set():
                return
            self._sums, setlists = sums, self._total // PRESETS_PER_SETLIST
            self._copies = {number: copy for number, (copy, _) in kept.items()}
            self._same = {(sums[number].length, sums[number].sum): copy.blob for number, copy in self._copies.items()}
        for setlist in range(setlists):
            for _ in range(TRIES):
                if gone.is_set() or self._recalled(client, setlist, kept, gone):
                    break
            self._tell()
        self._tell(True)
        with self._changed:
            log.info("%d of %d places are as they were", self._done(), self._total)

    def _made_ready(self, over: threading.Event) -> dict[int, tuple[Copy, Sum, Named]]:
        """The copies on this PC by file number, each with its own sum and the IRs it names. over: nobody waits for them any more."""
        found: dict = {}
        for number, copy in self._keep.read().items():
            self._jobs.give_way(_Until(over, lambda: self._awaited > 0))        # (to take one apart keeps every other thread waiting)
            if over.is_set():
                break
            try:
                found[number] = copy, copy.summed(), named(Preset.decode(copy.blob), self._catalog, self._plays)
            except (FloorError, LookupError, TypeError, ValueError):
                pass                                    # (it is read, and told of, as any other)
            time.sleep(0.001)                           # (a click's own work gets its turn between two of a thousand)
        return found

    def _recalled(self, client: FloorClient, setlist: int, kept: dict, gone: threading.Event) -> bool:
        """False when something of this setlist was marked meanwhile."""
        self._read_names(client, setlist, gone)
        with self._changed:
            names = self._names.get(setlist, ())
        taken = {(setlist, place): (None, None) if number is None else (kept[number][0].blob, kept[number][1])
                 for place, number in known_places(setlist, names, self._sums, kept).items()}
        with self._changed:
            if gone.is_set():
                return True
            if setlist in self._names_due:              # (perhaps moved: which preset is where is asked again)
                return False
            for spot, (blob, found) in taken.items():
                if spot in self._due and spot not in self._written:
                    self._due.discard(spot)
                    if blob is not None:
                        self._found[spot], self._blobs[spot] = found, blob
        return True

    def _file(self, spot: tuple) -> Optional[int]:
        """The number of the file the sums tell of there; None once they may not. For who has _changed."""
        if not self._sums or spot in self._written:
            return None
        numbers = numbers_of(spot[0], (own for own, _ in self._names.get(spot[0], ())))
        return numbers[spot[1]] if numbers and self._sums[numbers[spot[1]]] else None

    def _twin(self, spot: tuple) -> Optional[bytes]:
        """The bytes there, when a preset with the same ones was read already."""
        with self._changed:
            number = self._file(spot)
            return None if number is None else self._same.get((self._sums[number].length, self._sums[number].sum))

    def _copy(self, spot: tuple, blob: bytes) -> None:
        """Keeps what was read there, if it is what the sums are of. For who has _changed."""
        if (number := self._file(spot)) is None:
            return
        now = self._sums[number]
        if (now.length, now.sum) == (len(blob), total(blob)):
            self._copies[number], self._same[now.length, now.sum] = Copy(now.saves, blob), blob
            self._unkept.add(spot[0])

    def _store(self, setlist: int) -> None:
        """Once a setlist is read: the file on this PC has it too, however soon the program ends."""
        with self._changed:
            if setlist not in self._unkept or any(spot[0] == setlist for spot in self._due):
                return
            self._unkept.discard(setlist)
            copies = dict(self._copies)
        self._keep.write(copies)

    def _next(self, gone: threading.Event) -> Optional[tuple]:
        with self._changed:
            if not self._due:
                self._hurry = False
            self._changed.wait_for(lambda: gone.is_set() or self._due)
            if gone.is_set():
                return None
            self._reading = min(self._due)
            self._due.discard(self._reading)            # (before it is read: marked meanwhile, it is read again)
            return self._reading

    def _read(self, client: FloorClient, spot: tuple, gone: threading.Event) -> None:
        self._jobs.give_way(_Until(gone, lambda: self._awaited > 0))    # (what the user asked for may wait for this very reading)
        found: Optional[Named] = None
        blob: Optional[bytes] = None
        again = empty = bad = False
        try:
            self._read_names(client, spot[0], gone)
            if (blob := self._twin(spot)) is None:
                with self._jobs.turn(wait=30):          # (not between the messages of an IR job)
                    blob = client.read_stored_preset(*spot, self._name(spot))
            empty = blob is None
            bad = damaged(blob)
            if bad:
                again = self._doubted.get(spot) != blob
                log.warning("preset %d:%d is damaged: %d bytes%s", *spot, len(blob), ". It is read again." if again else "")
            elif not empty:
                found = named(Preset.decode(blob), self._catalog, self._plays)
        except LinkLost:
            raise
        except JobBusy:
            again = True
        except FloorError as error:
            log.warning("preset %d:%d could not be read: %s", *spot, error)
            with self._changed:
                self._failed[spot] = self._failed.get(spot, 0) + 1
                again = self._failed[spot] < TRIES
        except (LookupError, TypeError, ValueError) as error:
            log.warning("preset %d:%d is not understood: %s", *spot, error)
        with self._changed:
            if gone.is_set():
                return
            self._reading = None
            if again:
                self._due.add(spot)
                if bad:
                    self._doubted[spot] = blob
            elif empty:
                self._found.pop(spot, None)
            else:
                self._found[spot] = found
                if bad:
                    self._damaged[spot] = blob
                if blob is not None:
                    self._blobs[spot] = blob
            if blob is not None and found is not None:
                self._copy(spot, blob)

    def _read_names(self, client: FloorClient, setlist: int, gone: threading.Event) -> None:
        with self._changed:
            if setlist not in self._names_due:
                return
            self._names_due.discard(setlist)
        try:
            with self._jobs.turn(wait=30):
                names = _listed(client, setlist)
        except BaseException:
            with self._changed:
                self._names_due.add(setlist)
            raise
        with self._changed:
            if not gone.is_set():
                self._names[setlist] = names

    def _rest(self, took: float, gone: threading.Event) -> None:
        if self._hurry or self._awaited:
            return
        if time.monotonic() - self._stirred < QUIET:
            with self._changed:
                self._changed.wait_for(lambda: gone.is_set() or self._hurry or self._awaited, BUSY)
        elif took > SHORT:
            gone.wait(took)

    def _tell(self, now: bool = False) -> None:
        if now or time.monotonic() - self._told_at >= TELL:
            self._told_at = time.monotonic()
            self._told()


class _Until:
    """An event that is also set while over() is true."""

    def __init__(self, event: threading.Event, over: Callable[[], bool]):
        self._event, self._over = event, over

    def is_set(self) -> bool:
        return self._event.is_set() or self._over()

    def wait(self, seconds: float) -> bool:
        return self._event.wait(seconds) or self._over()


def _listed(client: FloorClient, setlist: int) -> tuple:
    return tuple((entry.own, entry.name) for entry in client.preset_names(setlist))
