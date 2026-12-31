"""The settings of a backup restored on the real Floor, there and back. WRITES STORAGE (settings only).

    python settings3.py DATA_FOLDER [--hx-edit FOLDER]

Close HX Edit first; no unsaved changes. A backup is made, a copy of it gets another value for each setting in OTHERS (none that
changes a level, a pedal's direction, the tempo or the paths), its settings are restored, then those of the first one. After each
the Floor's own answers are compared: the changed ones and no other, then all as at the start. If it stops in between: restore the
settings of DATA_FOLDER/before.hxb in the editor (File menu).
"""
import argparse
import os
import sys
import time
from dataclasses import replace
from pathlib import Path

from files1 import HX_EDIT, Run

OTHERS = (17, 18, 19, 20, 22, 23, 24, 25, 26, 27, 65, 66, 73, 84, 86, 88, 89, 90, 91, 92, 93, 102, 103, 104, 117, 126, 127, 133, 134, 136)
REST = 8                                                    # s after a setting's change until stored presets are read


def other(setting, value):
    if setting.switch:
        return not value
    step = 1 if setting.whole else 1.0
    return value + step if value + step <= setting.hi else value - step


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("data", type=Path)
    parser.add_argument("--hx-edit", type=Path, default=HX_EDIT)
    given = parser.parse_args()
    data = given.data.resolve()
    os.environ["LOCALAPPDATA"] = str(data / "editor")       # (before any of the editor's modules is loaded)
    from hxhost import globalsettings, hxbackup
    from hxhost.area_files import FilesArea
    from hxhost.floorfacts import FloorFacts
    from hxhost.floorjobs import FloorJobs
    from hxhost.floorusb import usb_transport
    from hxhost.kept import Kept
    from hxhost.main import Files, _Models
    data.mkdir(parents=True, exist_ok=True)
    before, changed = data / "before.hxb", data / "changed.hxb"
    files, transport = Files(given.hx_edit, data), usb_transport()
    jobs = FloorJobs(transport)
    facts = FloorFacts(transport, jobs.tools, jobs.lock)
    run = Run(transport, files, FilesArea(jobs, _Models(files), facts, data, Kept(data / "replaced presets")), facts.learn, 60)
    client = run.session.client

    def floor() -> dict:
        return {(group, number): value for group, all in client.all_settings().items() for number, value in all.items()
                if not (group in (0, 2) and number in globalsettings.NOT_THE_PLAYERS)}

    def choose(question: dict) -> int:
        if question["text"].startswith("What of the backup"):
            return question["buttons"].index("Settings")
        print("ASKED " + question["text"] + "\n" + question["detail"], flush=True)
        return 0

    def differ(a: dict, b: dict) -> dict:
        return {place: (a.get(place), b.get(place)) for place in a.keys() | b.keys()
                if a.get(place) != b.get(place) or type(a.get(place)) is not type(b.get(place))}
    try:
        if not run.check("connected", lambda: run.session.view.connected and run.session.view.preset and run.session.view.names):
            return 1
        if not run.check("nothing unsaved on the Floor", lambda: not client.current().edited, 1):
            return 1
        start = floor()
        if not run.job("a backup made", "backup", before, 900) or not run.check("  its file is there", before.is_file, 0.1):
            return 1
        held = hxbackup.read(before.read_bytes())
        to = {number: other(globalsettings.RESTORED[number], start[2, number]) for number in OTHERS if (2, number) in start}
        whole = {part: {name: to[number] if group == 2 and (group, number) != (2, 92) and number in to and name in hxbackup.SETTINGS[part] else value
                        for name, value in names.items() for group, number in [hxbackup.SETTINGS[part].get(name, (None, None))]}
                 for part, names in held.settings.items()}
        changed.write_bytes(hxbackup.write(replace(held, settings=whole, numbers={n: to.get(n, v) for n, v in held.numbers.items()})))
        run.answer = choose
        run.job("the changed settings restored", "restoreBackup", changed, 900)
        time.sleep(2)
        now = differ(start, floor())
        run.check(f"  {len(to)} settings and no other are as in that backup", lambda: {place[1]: pair[1] for place, pair in now.items() if place[0] == 2} == to, 0.1)
        print("     not as asked:", {n: (to[n], now.get((2, n))) for n in to if now.get((2, n), (0, None))[1] != to[n]},
              " others:", {place: pair for place, pair in now.items() if place[0] != 2 or place[1] not in to}, flush=True)
        time.sleep(REST)
        run.job("the settings of before restored", "restoreBackup", before, 900)
        time.sleep(2)
        left = differ(start, floor())
        run.check("  every setting is as at the start", lambda: not left, 0.1)
        print("     left:", left, "\n     " + "\n     ".join(run.notices), flush=True)
        time.sleep(REST)
        return 0 if run.good else 1
    finally:
        run.close()


if __name__ == "__main__":
    sys.exit(main())
