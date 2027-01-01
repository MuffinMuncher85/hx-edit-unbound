"""The looks on their way to the Floor: the live look, and the Floor tools' runs for Art packs. All of them go through the one
pipe to our link, one after another. None writes before LooksGuard has found every look on the Floor known here, or the user
has said yes to replacing those that are not."""
from __future__ import annotations

import hashlib
import json
import logging
import subprocess
import tempfile
import threading
import time
from collections.abc import Callable
from contextlib import AbstractContextManager, nullcontext
from pathlib import Path
from typing import Any, Optional

from .choices import Choices
from .editor import module
from .livelook import LiveLooks
from .looksguard import LooksGuard, not_read
from .placeword import place_word
from .presetkeep import sums_of
from .toollink import preset_lists
from .words import said

log = logging.getLogger(__name__)
READ_TIME, LOOK_TIME = 90, 180                          # s
ARRIVED_TIME = 20                                       # s for the reading when a Floor has come
SUMS = "helix-floor/floor/auto/floor_presets.py"        # tools with it have the Floor say which stored presets are as they were
LOOK = "helix-floor/floor/auto/floor_look.py"
WITH_SUMS = "--presets"                                 # its status, where it knows this, says both in one answer of the Floor's memory
SUMS_WAIT, SUMS_TIME = 6.0, 30.0                        # s for another tool to end, and for this one (16 s with a knob turned all the time): together less than iruse.STUCK
FIRST_WAIT = 15.0                                       # s the reading of a Floor that came waits for the sums to be asked
BUSY = "Another of the Floor tools is running."
TAKEN = "Another program is using the Floor tools' link. Close HX Edit Unbound and try again."
AWAY = "The Floor is not connected."
# (title, text, detail, button) of the question before a look not known here is replaced
OTHER_LOOK = ("Replace the look on your Floor?", "Which backgrounds your Floor shows for each kind of block is not known here.",
              "They may have been chosen in another program or on another PC. The ones of this editor go there instead.", "Replace")
STRANGE = "Your Floor has looks this editor does not know, on {where}."
STRANGE_DETAIL = ("They were made in another program or on another PC. Replace puts the looks of this editor there instead: "
                  "those are then gone from the Floor.")
KINDS_TOO = " The backgrounds it shows for each kind of block are replaced too."
CHANGED = "The looks on your Floor changed meanwhile, so nothing was changed there. Try again."
NAMED = 3                                               # presets a question names
LIVE_GAVE_UP = "The live look stopped after several tries. Restart the program to try again."
LIVE_NO_FILE = ("The live look cannot save on your Floor: the developer file does not belong to its firmware. "
                "Choose the right one in Preferences.")
LIVE_TOLD = "The live look: {why}"                    # (the tool's words: it may go on, on the screen only)
LIVE_FAILED = "The live look did not work. The editor's log says more."
MOST = 200                                              # characters of a notice
RESTART = ("Your Floor has new labels for its NAM list (Amps, Amp+Cab, Pedals). To see them, save your preset, "
           "then turn the Floor off and on once.")


def artwork(store: dict) -> str:
    """What the pictures and backgrounds of a send are made of: another one when a file of theirs is. store: floor_send.write_store's."""
    pictures, drawn = store.get("pictures") or {}, hashlib.sha256()
    folders = [pictures.get("models_dir"), (store.get("backgrounds") or {}).get("scenes_dir")]
    files = [path for folder in folders if folder for path in sorted(Path(folder).rglob("*")) if path.is_file()]
    files += [Path(path) for _, path in sorted(((store.get("nam") or {}).get("set") or {}).items())]
    drawn.update(json.dumps([pictures.get("size"), store.get("icons")], sort_keys=True).encode())
    for path in files:
        drawn.update(path.name.encode() + hashlib.sha256(path.read_bytes()).digest())
    return drawn.hexdigest()


class _Arrival:
    """A Floor that came. Its first run for the sums says what pictures it holds too."""

    def __init__(self) -> None:
        self.over = threading.Event()                   # that run is, or the Floor went
        self.begun = False
        self.reading: Optional[dict] = None             # until it is taken, or a write makes it old

    def take(self) -> Optional[dict]:
        reading, self.reading = self.reading, None
        return reading


class FloorLooks:
    """pipe: a ToolPipe. say(words) goes to the pages, from any thread."""

    def __init__(self, transport: Any, pipe: Any, library: Any, choices: Choices, guard: LooksGuard):
        self.library, self.choices, self.guard = library, choices, guard
        self.say: Callable[[str], None] = lambda words: None
        self.ask: Callable[[frozenset], None] = lambda found: self.say(self.question(found)[1])  # before a look is replaced
        self.setlist_names: Callable[[], tuple] = lambda: ()
        self.first: Callable[[], AbstractContextManager] = nullcontext      # round a write: what is read in the background waits
        self._asked: Optional[frozenset] = None         # what the live look asked about, once
        self._arrival: Optional[_Arrival] = None
        self._live_said: set = set()                    # why the live look stopped, each said once
        self.restart_needed: Callable[[], None] = lambda: None              # the live look wrote what the Floor reads only at its start
        self._restart_said = module("floor_send").restart_due(library.folder)       # (one from before this start is on the page already)
        self._transport, self._pipe = transport, pipe
        self._turn, self._told, self._stop = threading.Lock(), None, False
        self._memory = module("floor_memory").FloorMemory(library.folder)
        self.live = LiveLooks(pipe, choices, library, self.memory, allowed=self._live_allowed, turn=self._turn,
                              on_change=self._live_changed)

    def memory(self) -> Any:
        """The Floor's IR slots as last known, by which the captures' pictures go on a Floor without a store."""
        return self._memory

    def slots_hold(self, slots: list) -> None:
        """IrSlots' told. A slot that is not among them is not known: it keeps the picture it has on the Floor."""
        for slot in {slot for slot, _, _ in self._memory.slots()} - {slot for slot, _, _ in slots}:
            self._memory.receive({"type": "slotMemory", "slot": slot, "forget": True})
        for slot, name, content in slots:
            self._memory.receive({"type": "slotMemory", "slot": slot, "name": name, "contentId": content})

    @property
    def record(self) -> Path:
        return Path(module("floor_send").paths(self.library.folder)[1])

    @property
    def _artwork(self) -> Path:
        return self.record.with_name("floor-artwork.json")

    def artwork_sent(self) -> bool:
        """Whether a send now would make its pictures and backgrounds of what the last finished one from here did."""
        try:
            kept = json.loads(self._artwork.read_text(encoding="utf-8"))
            return kept == artwork(module("floor_send").write_store(self.library, self.memory(), self.choices.settings)[1])
        except (OSError, ValueError):
            return False

    def _keep_artwork(self, drawn: str) -> None:
        try:
            self._artwork.write_text(json.dumps(drawn), encoding="utf-8")
        except OSError as error:                        # (then the next one is asked about)
            log.warning("what the pictures were made of was not kept: %s", error)

    def changed(self) -> None:
        """A look is another one now (LooksArea's changed). Does not wait."""
        self.live.changed()

    def waiting(self) -> None:
        """A Floor was read, or its captures or their pictures are others: with the live look on, a look it lacks goes. Does not wait."""
        if self._there():
            self.live.waiting()

    def captures(self) -> tuple:
        """What the captures' pictures on the Floor go by now: another one than before can mean another look."""
        store = module("floor_store")
        return store.capture_slots(self.library, self._memory, store.has_store(self.choices.settings))

    @property
    def connected(self) -> bool:
        return self._there()

    def sums_come(self) -> None:
        """A Floor came whose sums are asked soon (preset_sums): they bring its first reading."""
        self._arrival = _Arrival()

    def gone(self) -> None:
        """The Floor went, or came."""
        if arrival := self._arrival:
            self._arrival = None
            arrival.over.set()
        self.guard.forget()
        self._told = None
        self._restart_said = module("floor_send").restart_due(self.library.folder)      # (a restart that is over is due no more)

    def close(self) -> None:
        self.cancel()
        self.live.close(self._there())

    def unfinished(self) -> bool:
        """The end needs a moment for a look."""
        return self._there() and self.live.unfinished()

    def cancel(self) -> None:
        """A send stops after the piece it is on; the next one goes on there."""
        if module("floor_send").window_work() == "send":
            self._stop = True
            self._tell_stop()

    def _tell_stop(self) -> None:
        Path(str(self.record) + ".cancel").write_text("cancel", encoding="utf-8")

    # -- the tools' runs
    def read(self, seconds: float = READ_TIME, arrived: bool = False) -> dict:
        """The Floor says what it holds. An answer that says why it could not is kept too; none in time keeps the last one. arrived: the
        first reading of a Floor that came: the one that came with the sums will do."""
        if not self._there():
            event = {"event": "error", "why": "not-connected", "message": AWAY}
            module("floor_send").keep_reading(event, self.library.folder)
            return event
        arrival = self._arrival if arrived else None
        if arrival:
            arrival.over.wait(FIRST_WAIT)
        try:
            return arrival and arrival.take() or self._alone(lambda: arrival and arrival.take() or self._status(seconds))
        finally:
            self.waiting()                              # (only now: a reading ends the live look's tool)

    def _there(self) -> bool:
        return self._transport is None or self._transport.connected

    def refusal(self, kind: str, agreed: frozenset = frozenset(), unasked: bool = False) -> tuple:
        """Before a send ("send") or a look ("apply"), as (why, found). why: the words why it cannot be done, else None.
        found: what the user has to say yes to first (question() words it), empty when all of it is agreed.
        unasked: a picture sent after its capture: like the live look it goes by what was read since the Floor came."""
        self._stop = False

        def ask() -> tuple:
            if kind == "send" and not self.record.is_file():
                if (event := self._status()).get("event") != "status":   # (its answer brings the record of what is there)
                    return not_read(event), frozenset()
            if unasked and kind == "send" and self.guard.sure:
                self._numbers()
                strange = None
            else:
                strange = self._strangers(agreed)
            if isinstance(strange, str):
                return strange, frozenset()
            found = set(strange.found if strange else ())
            send = module("floor_send")
            _, sent, look = send.paths(self.library.folder)
            seen = send.load_seen(self.library.folder) or {}
            if send.first_look(sent, look) or (seen.get("store") is not False and not look.is_file()):
                found.add(("fresh",))
            if self.guard.others_wrote():
                found.add(self.guard.others())
            return None, frozenset() if found <= agreed else frozenset(found)
        return self._alone(ask)

    def question(self, found: frozenset) -> tuple:
        """(title, text, detail, button) of the question before the found looks are replaced."""
        numbers = {int(item[1]) for item in found if item[0] in ("card", "blocks")}
        if not numbers:
            return OTHER_LOOK
        kinds = any(item[0] in ("fresh", "others") for item in found)
        return (OTHER_LOOK[0], STRANGE.format(where=self._named(numbers)), STRANGE_DETAIL + (KINDS_TOO if kinds else ""), OTHER_LOOK[3])

    def _named(self, numbers: set) -> str:
        """The presets with these numbers of the Floor's, by setlist, place and name as far as they are known."""
        presets = module("floor_presets")
        lists = presets.load(self.library.folder)
        if self._transport is not None:
            lists.update(preset_lists(self._transport)(sorted({n // presets.PER_SETLIST for n in numbers})))
        names, words = self.setlist_names(), []
        for number in sorted(numbers):
            setlist, place = divmod(number, presets.PER_SETLIST)
            where = names[setlist] if setlist < len(names) else f"setlist {setlist + 1}"
            words.append(next((f"{where} {place_word(at)} {name}" for at, (there, name) in enumerate(lists.get(setlist, ())) if there == number),
                              f"{where} {place_word(place)}"))
        return ", ".join(words[:NAMED]) + (f" and {len(words) - NAMED} more" if len(words) > NAMED else "")

    def write(self, kind: str, on_event: Callable[[dict], None], agreed: frozenset = frozenset()) -> dict:
        """STORAGE of the Floor. kind: "send" (all pictures and the look) or "apply" (the look). agreed: what the user said
        yes to, of refusal's found. The tool's last event."""
        send, settings, folder = module("floor_send"), self.choices.settings, self.library.folder

        def heard(event: dict) -> None:
            if self._stop:                              # (the tool forgets, as it starts, what it was told before)
                self._tell_stop()
            on_event(event)

        def run() -> dict:
            if (agreed or not self.guard.sure) and (strange := self._strangers(agreed)):
                return {"event": "error", "message": strange if isinstance(strange, str) else CHANGED}
            path, store = send.write_store(self.library, self.memory(), settings, with_models=kind == "send")
            if self._stop:
                return {"event": "cancelled"}
            if self._arrival:
                self._arrival.take()
            self.guard.writing(store["backgrounds"]["assign"].get("stored") or {})
            drawn = artwork(store) if kind == "send" else None
            last = send.run_tool("look" if kind == "apply" else "send", path, self.record, on_event=heard, settings=settings,
                                 timeout=LOOK_TIME if kind == "apply" else None, link="pipe")
            last = send.list_told(last, settings)
            if last.get("event") == "done":
                send.note_send(last, folder)
                self._keep_artwork(drawn)
            elif kind == "apply":
                if (missing := send.missing_slots(last, store)) is not None:
                    send.note_missing(store, folder, last)
                    last = {**last, "missing": missing}
                send.note_look(last, folder)
            if last.get("event") in ("done", "look"):
                if last.get("missing") is None:
                    send.mark_applied(store, folder, whole=last.get("event") == "done", event=last)
                self._restart_said = send.restart_due(folder)       # (for its pictures or for its captures' kinds: the Floor's NAM tabs)
                last = {**last, "restart": self._restart_said}      # (Art packs says so with the rest)
                send.note_draft(folder, None)
                self.guard.in_step()
                if send.list_waits(folder):
                    self.live.waiting()                 # (the Floor's NAM list is in use: the live look asks it again)
            return last
        with self.first():
            return self._alone(run)

    def still(self, do: Callable[[], None]) -> None:
        """do() while none of the tools' programs runs."""
        with self._turn:
            self.live.let_go()
            do()

    def says_sums(self) -> bool:
        root = module("floor_send").tools_root(self.choices.settings)
        return bool(root) and (root / SUMS).is_file()

    def preset_sums(self, gone: threading.Event) -> Optional[tuple]:
        """What the Floor says of its preset files (presetkeep.sums_of), or None. Reads only. gone: the tool is ended when it is set."""
        arrival = self._arrival
        try:
            with tempfile.TemporaryDirectory(prefix="hxu-sums-", ignore_cleanup_errors=True) as folder:
                out = Path(folder) / "presets.json"
                why = self._alone(lambda: self._run_sums(out, gone, arrival), lambda: self._turn_soon(gone))
                found = None if why else sums_of(json.loads(out.read_text(encoding="utf-8")))
        except (module("floor_send").SendError, OSError, ValueError) as error:
            why, found = str(error), None
        finally:
            if arrival:
                arrival.over.set()
        if found is None:
            log.info("the Floor did not say which presets are as they were: %s", why or "not understood")
        return found

    def _turn_soon(self, gone: threading.Event) -> bool:
        end = time.monotonic() + SUMS_WAIT
        while not (got := self._turn.acquire(timeout=0.1)) and not gone.is_set() and time.monotonic() < end:
            pass
        return got

    def _run_sums(self, out: Path, gone: threading.Event, arrival: Optional[_Arrival] = None) -> Optional[str]:
        """None, or why there is no answer."""
        send, settings = module("floor_send"), self.choices.settings
        root = send.tools_root(settings)
        if arrival and not arrival.begun and WITH_SUMS in (root / LOOK).read_text(encoding="utf-8"):
            arrival.begun = True
            return self._run_both(out, gone, arrival)
        return self._ended([str(send.python()), str(root / SUMS), str(out)], gone)[0]

    def _run_both(self, out: Path, gone: threading.Event, arrival: _Arrival) -> Optional[str]:
        """_run_sums, and the Floor's reading with it. Either may fail alone."""
        send = module("floor_send")
        why, words = self._ended([*send.status_command(self.record, self.choices.settings), WITH_SUMS, str(out)], gone)
        said = _last_event(words)
        why = None if out.is_file() else said.pop("presets_why", None) or said.get("message") or why or "no answer"
        if said.get("event") == "status":               # (else it is read by itself: read())
            reading = {key: value for key, value in said.items() if not key.startswith("presets")}
            try:
                send.keep_reading(reading, self.library.folder)
                arrival.reading = reading
            except Exception as error:
                log.warning("what the Floor holds was not kept: %s", type(error).__name__)
        return why

    def _ended(self, command: list, gone: threading.Event) -> tuple[Optional[str], str]:
        """A tool run to its end: (None or why it failed, its words)."""
        send = module("floor_send")
        process = subprocess.Popen(command, stdin=subprocess.DEVNULL,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace",
                                   env=send.tool_env(self.choices.settings, "pipe"), creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        end = time.monotonic() + SUMS_TIME
        while True:
            try:
                words = process.communicate(timeout=0.2)[0].strip()
                return f"code {process.returncode}: {words[-MOST:]}" if process.returncode else None, words
            except subprocess.TimeoutExpired:
                if gone.is_set() or time.monotonic() > end:
                    process.kill()
                    return "it was ended", process.communicate()[0].strip()

    def _alone(self, do: Callable[[], Any], turn: Optional[Callable[[], bool]] = None) -> Any:
        """turn: takes the turn, or gives up; without it another tool's end is waited for."""
        if not self._there():
            raise module("floor_send").SendError(AWAY)
        if not (turn or self._turn.acquire)():
            raise module("floor_send").SendError(BUSY)
        try:
            self.live.let_go()
            try:
                self._pipe.start()
            except OSError as error:
                raise module("floor_send").SendError(TAKEN) from error
            try:
                return do()
            finally:
                self._pipe.stop()
        finally:
            self._turn.release()

    def _status(self, seconds: float = READ_TIME) -> dict:
        send, settings = module("floor_send"), self.choices.settings
        event = send.run_tool("status", None, self.record, settings=settings, timeout=seconds, link="pipe",
                              command=send.status_command(self.record, settings))
        if not event.get("timeout"):
            send.keep_reading(event, self.library.folder)
        return event

    # -- the guard; the pipe is up
    def _live_allowed(self, end: Callable[[], Any]) -> bool:
        """The live look never replaces what is not known here: it asks, once for what it found."""
        if not self._there():                           # (it waits for one: waiting())
            return False
        if not self.guard.sure:
            end()
        self._numbers()
        send, settings = module("floor_send"), self.choices.settings
        strange = None if self.guard.sure else self._strangers()
        if isinstance(strange, str):
            if strange != self._told:
                self._told = strange
                self.say(strange)
            return False
        found = set(strange.found if strange else ())
        if self.guard.others_wrote():
            found.add(self.guard.others())
        if found:
            if found != self._asked:
                self._asked = frozenset(found)
                self.ask(self._asked)
            return False
        self._asked = None
        self.guard.writing(send.stored_scenes(settings, numbers=send.preset_numbers(self.library.folder)))
        return True

    def _live_changed(self) -> None:
        """The live look tells of itself: why it stopped is said, once for each reason, and that the Floor has to restart."""
        self._tell_restart()
        view = self.live.view()
        why = view.get("why")
        if why == "gave-up" and self.live.ending():      # (an end asked for here, counted as a failure; forgiven)
            return
        if view.get("phase") != "error" or why in self._live_said:
            return
        self._live_said.add(why)
        words = {"gave-up": LIVE_GAVE_UP, "no-developer-file": LIVE_NO_FILE}.get(why)
        if words is None:
            words = LIVE_TOLD.format(why=said(str(view.get("text") or "")))
            if not view.get("text") or len(words) > MOST:
                words = LIVE_FAILED
        self.say(words)

    def _tell_restart(self) -> None:
        """Said once for each restart: nobody asked for this look, and the page may not be open."""
        due = module("floor_send").restart_due(self.library.folder)
        if due and not self._restart_said:
            self.say(RESTART)
            self.restart_needed()
        self._restart_said = due

    def _strangers(self, agreed: frozenset = frozenset()) -> Optional[Any]:
        """Compares the looks on the Floor's card with those kept here: LooksGuard.compare's answer."""
        send, settings, numbers = module("floor_send"), self.choices.settings, self._numbers()
        return self.guard.compare(self._scenes(), send.stored_scenes(settings, numbers=numbers),
                                  send.stored_blocks(settings, numbers=numbers), agreed)

    def scenes(self) -> dict:
        """The presets' looks on the Floor's card and on its screen, by the tool's `scenes`, which writes nothing."""
        return self._alone(self._scenes)

    def _scenes(self) -> dict:
        send, settings = module("floor_send"), self.choices.settings
        command = [*send.tool_command("scenes", self.record, self.record, settings)]
        at = command.index("--input")
        del command[at:at + 2]
        event = send.run_tool("scenes", None, self.record, settings=settings, timeout=READ_TIME, command=command, link="pipe")
        if event.get("event") != "scenes":
            log.warning("the looks on the Floor were not read: %s", event.get("message"))
        return event

    def _numbers(self) -> dict:
        """The numbers the Floor gives its presets now; each look goes with its preset."""
        key, settings = module("focus_view").LOOKS_KEY, self.choices.settings
        before = settings.get(key)
        numbers = module("floor_send").fresh_numbers(settings, self.library.folder, read=preset_lists(self._transport), keep=lambda _: None)
        if settings.get(key) != before:
            self.choices.save({key: settings[key]})
        return numbers


def _last_event(words: str) -> dict:
    """The last line of a tool's --json, or {}."""
    for line in reversed(words.splitlines()):
        if line.startswith("{"):
            try:
                return json.loads(line)
            except ValueError:
                continue
    return {}
