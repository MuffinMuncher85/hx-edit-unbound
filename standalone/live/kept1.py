"""The stored presets known after a connection to the real Floor: how long it takes, how many are read, and whether they are right.
Reads only; writes the copies in DATA_FOLDER on this PC.

    python kept1.py DATA_FOLDER HX_EDIT_FOLDER [--compare]

Close HX Edit first. Run it twice with the same DATA_FOLDER: the first time every preset is read, then only those that changed.
--compare: afterwards every place is read from the Floor in the ordinary way and compared (about 90 s more).
"""
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from desk import Desk, ok                                   # noqa: E402  (first: it finds hxhost)


def main() -> int:
    data = Path(sys.argv[1]).resolve()
    data.mkdir(parents=True, exist_ok=True)
    os.environ["LOCALAPPDATA"] = str(data / "editor")       # (before any of the editor's modules is loaded)
    from hxhost.area_library import LibraryArea
    from hxhost.client import FloorClient
    from hxhost.floorfacts import FloorFacts
    from hxhost.floorjobs import FloorJobs
    from hxhost.main import Files, _transport, make_areas
    reads, ordinary = [], FloorClient._read_stored

    def counted(self, where):
        reads.append(where)
        return ordinary(self, where)
    FloorClient._read_stored = counted
    link = _transport(None)
    jobs = FloorJobs(link)
    facts = FloorFacts(link, jobs.tools, jobs.lock)
    areas = make_areas(jobs, facts, Files(Path(sys.argv[2]), data), data, library=data / "library", reads=True)
    use = next(area for area in areas if isinstance(area, LibraryArea))._use
    desk, bad = Desk(link, Files(Path(sys.argv[2]), data), areas, ask_firmware=facts.learn), 0
    start, shown = time.monotonic(), 0
    try:
        desk.start()
        print(f"     connected after {time.monotonic() - start:.1f} s", flush=True)
        while not use.complete and time.monotonic() - start < 200:
            if time.monotonic() - shown > 5:
                shown = time.monotonic()
                print(f"     {shown - start:5.1f} s: {use.progress()}, {len(reads)} read over the link", flush=True)
            time.sleep(0.05)
        bad += not ok(f"every preset is known {time.monotonic() - start:.1f} s after the start, {len(reads)} read over the link", use.complete)
        if "--compare" in sys.argv and use.complete:
            held, other, filled = dict(use._blobs), [], 0
            for setlist in range(8):
                for entry in desk.client.preset_names(setlist):
                    with jobs.turn(60):
                        blob = desk.client.read_stored_preset(setlist, entry.index, entry.name)
                    filled += blob is not None
                    if held.get((setlist, entry.index)) != blob:
                        other.append((setlist, entry.index))
            bad += not ok(f"1024 places read in the ordinary way, {filled} filled: {len(other)} differ {other[:5]}", not other)
    finally:
        desk.session.close()
    print(f"{bad} FAILED" if bad else "all ok")
    return bad


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    sys.exit(1 if main() else 0)
