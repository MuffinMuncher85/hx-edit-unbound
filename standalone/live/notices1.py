"""LIVE: does the Floor send notices that cannot be read, with a preset's metronome changed, saved and presets changed to and fro?

    python live/notices1.py FILE --go

WRITES STORAGE at setlist 2 number 127 only (a New Preset; FILE keeps it, and it is written back). Nothing unsaved may be on the Floor.
Every warning of the transport is printed with its bytes. No stored place is touched within 6 s of a load. About a minute and a half."""
import json
import logging
import os
import sys
import tempfile
import threading
import time
from pathlib import Path

import metro_save as base                                  # (first: it finds hxhost)

PLACE, REST = (2, 127), 6.0


class Kept(logging.Handler):
    def __init__(self):
        super().__init__(logging.WARNING)
        self.lines = []

    def emit(self, record):
        self.lines.append((round(time.monotonic(), 3), record.getMessage()))


def main():
    if sys.argv[2:] != ["--go"]:
        sys.exit(__doc__)
    from hxhost.floorusb import usb_transport
    file, kept = Path(sys.argv[1]), Kept()
    logging.getLogger("hxhost").addHandler(kept)
    with tempfile.TemporaryDirectory(prefix="hxu-live-", ignore_cleanup_errors=True) as folder:
        transport = usb_transport()
        shown, facts = base.host.Files(Path(os.environ["HX_EDIT_DIR"]), Path(folder)), base.FloorFacts(transport)
        page, client = base.Page(), base.FloorClient(transport)
        page.lines.put(json.dumps({"type": "ready", "page": "workbench"}))
        thread = threading.Thread(target=base.host.serve, daemon=True, args=(transport, shown, iter(page.lines.get, None), page), kwargs={
            "areas": [base.SettingsArea(facts, shown.choices), base.MetronomeArea(facts), base.SaveArea()], "ask_firmware": facts.learn})
        state, tile = lambda: page.get("state") or {}, lambda: page.get("metronome") or {}  # noqa: E731
        where = lambda: (state()["preset"]["setlist"], state()["preset"]["number"])  # noqa: E731

        def load(setlist, number):
            if where() == (setlist, number):
                return
            if where()[0] != setlist:
                page.ask("setlist", {"setlist": setlist})
                page.until(lambda: (state().get("looking") or {}).get("setlist") == setlist and state()["looking"]["state"] == "ok")
            page.ask("preset", {"setlist": setlist, "number": number})
            page.until(lambda: where() == (setlist, number), 30)
        thread.start()
        good, old, first = False, None, None
        try:
            page.until(lambda: state().get("preset") and page.get("options"), 15)
            first = where()
            time.sleep(REST)
            name = client.preset_names(PLACE[0])[PLACE[1]].name
            assert name == base.EMPTY, "the place is not an empty one"
            old = client.read_stored_preset(*PLACE)
            file.write_text(json.dumps({"old": old.hex(), "name": name}))
            for turn, to in enumerate((7, 9, 11)):
                load(*PLACE)
                page.until(lambda: tile().get("state") == "read", 20)
                time.sleep(REST)
                page.ask("metronome", {"epoch": tile()["epoch"], "to": to})
                page.until(lambda: base.code(tile()["own"]) == to and not tile()["busy"])
                page.ask("save")
                page.until(lambda: not state().get("metronomeUnsaved") and not state()["changed"], 15)
                for number in (126, 127, 125, 127, 124, 127):
                    load(PLACE[0], number)
                    time.sleep((1.5, .6, .3)[turn])
                print(f"round {turn + 1}: saved, 6 loads; warnings so far {len(kept.lines)}", flush=True)
            good = True
        except Exception as error:
            print(f"FAIL {type(error).__name__}: {str(error)[:300]}")
        finally:
            if old:
                load(PLACE[0], 126)
                time.sleep(REST)
                client.write_stored_preset(*PLACE, name, old)
                time.sleep(1)
                print("the place is as it was:", client.read_stored_preset(*PLACE) == old and client.preset_names(PLACE[0])[PLACE[1]].name == name)
            if first:
                time.sleep(REST)
                load(*first)
                print("loaded again:", where() == first)
            page.lines.put(None)
            thread.join(5)
    for at, line in kept.lines:
        print("    ", at, line[:400])
    print("all ok" if good else "NOT all ok", len(kept.lines), "warnings")
    return 0 if good else 1


if __name__ == "__main__":
    sys.exit(main())
