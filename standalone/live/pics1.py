"""LIVE: a capture brings its picture. A new capture goes to a free number of the store; its picture, one the Floor has, is linked
unasked; then the capture comes again with a picture of its own, which is sent unasked; and off again.

    python live/pics1.py --data COPY --nam FILE --picture PNG [--off NUMBER]

COPY: a copy of the editor's data folder, which has to be the one the Floor's pictures were last sent from; afterwards the copy holds
the newer record (floor-sent.json and its neighbours). Close every editor first. STORAGE is written: one free number that no stored
preset plays, the picture store. Nothing is loaded. HX_UNBOUND_FLOOR: Floor tools that send only what differs."""
import argparse
import logging
import os
import shutil
import sys
import tempfile
import threading
import time
from pathlib import Path

import library as rig                                       # (first: it finds hxhost)
import oneamp1

REST = 6.0


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--nam", type=Path)
    parser.add_argument("--picture", type=Path, nargs="+")
    parser.add_argument("--look", action="store_true", help="only ask the Floor whether its pictures are the ones COPY's record names")
    parser.add_argument("--send", action="store_true", help="only Update your Floor, with COPY's library as it is")
    parser.add_argument("--off", type=int)
    parser.add_argument("--own-only", action="store_true", help="only the second part: a picture of its own")
    parser.add_argument("--hx-edit", type=Path, default=rig.HX_EDIT)
    given = parser.parse_args()
    other = Path(os.environ["LOCALAPPDATA"]) / "HX Edit NAM" / "NAM Library"       # (the other editor's, only read: whether it wrote a look)
    os.environ["LOCALAPPDATA"] = str(given.data / "editor")
    logging.basicConfig(level=logging.INFO, format="     log %(asctime)s %(name)s %(message)s", stream=sys.stdout)
    from hxhost.area_library import LibraryArea
    from hxhost.floorfacts import FloorFacts
    from hxhost.floorjobs import FloorJobs
    from hxhost.floorusb import usb_transport
    from hxhost.main import Files, make_areas
    files, transport = Files(given.hx_edit, given.data), usb_transport()
    jobs = FloorJobs(transport)
    facts = FloorFacts(transport, jobs.tools, jobs.lock)
    areas = make_areas(jobs, facts, files, given.data, other, reads=True)
    area = next(each for each in areas if isinstance(each, LibraryArea))
    pages = oneamp1.Run(transport, files, areas, 60, facts.learn)
    pages.area = area
    try:
        checks(pages, area, given)
    finally:
        for each in areas:
            if hasattr(each, "close"):
                each.close()
        pages.session.close()
    print("notices:", *pages.notices, sep="\n     ")
    print("all ok" if pages.good else "NOT all ok")
    return 0 if pages.good else 1


def checks(pages, area, given):
    from hxhost.editor import module
    send, amps, art, shelf = module("floor_send"), module("floor_amps"), area._art, area.library
    number_of = lambda: amps.number_of(shelf.entries()[identity])  # noqa: E731
    if not (pages.check("connected, the store's list read", pages.store_read) and pages.check("every IR slot read", pages.ready, pages.long)):
        return
    pages.check("the Floor was asked what pictures it holds", lambda: art._work is None and (send.load_seen(shelf.folder) or {}).get("at", 0) > time.time() - 90, 60)
    seen = send.load_seen(shelf.folder) or {}

    def state():
        found = art._actions().state(True)
        mine = next(row["mine"] for row in found["rows"] if row.get("mine"))
        return found["headline"].get("key"), {key: mine.get(key) for key in ("slots", "links", "needs_send")}
    start = state()
    print("     at first:", start, "sent from here:", seen.get("matches_record"), "index:", bool((seen.get("manifest") or {}).get("index")))
    if start[0] != "in-step" or not seen.get("matches_record"):
        pages.good = False
        print("FAIL the Floor's pictures are not in step with this copy: nothing was done")
        return
    run_tool = send.run_tool

    def timed(action, *asked, on_event=None, **more):
        begun, last = time.monotonic(), [None]

        def heard(event):
            if event.get("phase") != last[0] or event.get("event") != "progress":
                last[0] = event.get("phase")
                print(f"      {action} {time.monotonic() - begun:5.1f} s {event.get('event')} {str(event.get('message'))[:140]}", flush=True)
            if on_event:
                on_event(event)
        try:
            return run_tool(action, *asked, on_event=heard, **more)
        finally:
            print(f"      {action} {time.monotonic() - begun:5.1f} s over", flush=True)
    send.run_tool = timed
    if given.look:
        print("     made of what is here now:", area._looks.artwork_sent())
        return
    if given.send:
        pages.ask("floor", {"do": "send"})
        pages.check("the send begins", lambda: art._work == "send", 30)
        pages.check("it is over", lambda: art._work is None, 500)
        print("     ", state(), "|", art._said["text"])
        pages.check("in step", lambda: state() == start, 10)
        return
    known, before = set(shelf.entries()), oneamp1.held(area)
    pages.ask("chosen", {"kind": "nam", "paths": [str(given.nam)]})
    if not pages.check("the .nam is in the library", lambda: set(shelf.entries()) - known, 30):
        return
    [identity] = set(shelf.entries()) - known
    if given.off:
        pages.amp("taken off", "ampOff", identity)
        return
    area._players.read(pages.session.client, threading.Event())
    taken = set(before[0]) | set(area._store.live.summary or {})
    free = next((n for n in range(20, 121) if n not in taken and rig._unplayed(area, n)), None)
    if not pages.check(f"a free number that no preset plays: {free}", lambda: free, 0.01):
        return

    def put(words, job):
        """The capture is sent; then the job it brings by itself, and how long after it that is over."""
        time.sleep(REST)
        runs, real = [], art._start

        def started(kind, quiet=False, agreed=frozenset()):
            real(kind, quiet, agreed)
            runs.append((kind, quiet))
        art._start = started
        try:
            if not pages.amp(words, "ampSend", identity, {"num": free, "variants": ["original"], "replace": False}):
                return
            at = time.monotonic()
            pages.check(f"its picture follows unasked, as: {job}", lambda: runs == [(job, True)], 30)
            pages.check("that is over", lambda: art._work is None, 240)
            print(f"      {time.monotonic() - at:.1f} s after the capture; runs {runs}")
            pages.check("in step again", lambda: state() == start, 10)
            print("     ", state())
        finally:
            art._start = real

    def off():
        time.sleep(REST)
        pages.amp("taken off", "ampOff", identity)
        time.sleep(5)
        pages.check("nothing runs", lambda: art._work is None and not area._linking if hasattr(area, "_linking") else art._work is None, 60)
        print("     ", state())
    try:
        if not given.own_only:
            put("the capture is sent", "apply")
            off()
        for nth, file in enumerate(given.picture or []):
            picture = Path(tempfile.gettempdir()) / "workbench-picture-pics1.png"     # (as the app puts it there; it is taken away once it is read)
            shutil.copy(file, picture)
            pages.ask("chosen", {"kind": "picture", "id": identity, "paths": [str(picture)]})
            time.sleep(5)
            print("      with a picture of its own:", state())
            if area._looks.artwork_sent():
                put("the capture is sent again, with a picture of its own", "send")
            else:
                time.sleep(REST)
                pages.amp("the capture is sent, the artwork here is not what was sent last", "ampSend", identity,
                          {"num": free, "variants": ["original"], "replace": False})
                if pages.check("it is asked first", lambda: pages.questions, 30):
                    print("     ", pages.questions[-1].get("title"), "|", pages.questions[-1].get("text"))
                    pages.check("nothing runs before the answer", lambda: art._work is None, 0.01)
                    pages.ask("chosen", {"kind": "answer", "id": pages.questions[-1]["id"], "button": 0})
                    pages.check("the send begins", lambda: art._work == "send", 30)
                    pages.check("it is over", lambda: art._work is None, 400)
                    pages.check("in step again", lambda: state() == start, 10)
                    pages.check("the artwork is known now", area._looks.artwork_sent, 5)
            if nth + 1 < len(given.picture or []):
                off()
    finally:
        if number_of() is not None:
            off()
        rig._list(pages)
        pages.check("the store is as it was", lambda: oneamp1.held(area) == before, 20)
        print("      at the end:", state())


if __name__ == "__main__":
    sys.exit(main())
