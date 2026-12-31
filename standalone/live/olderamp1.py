"""An amp whose older Lite 16 lies at file n of its number, as v0.10.0 left it, on the real Floor: made again and sent, moved, and a Full sent there.

    python olderamp1.py --nam FILE --light16 FILE --blank SETLIST NUMBER [--tone FILE] [--hx-edit FOLDER]

Close HX Edit first. As oneamp1.py, which this goes on from: STORAGE is written (free numbers that no stored preset plays, free again at the end),
blocks go in the edit buffer only. --light16: a Lite 16 .nam, which stands for the capture's own.
"""
import argparse
import importlib.util
import shutil
import sys
import threading
import time
from pathlib import Path

import oneamp1 as one

L16 = 1 << 2                                                # (its place in the version region)


def older(pages, area, shelf, identity, number, **more):
    """The Lite 16 at file n with no amp said, and the library's record of it."""
    from hxhost.editor import module
    raw, meta = module("floor_amps").default_convert(shelf, identity, "light16")
    result, why = area._store.live.run_job(area._store.firmware, lambda client: client.upload(raw, meta, at=number))
    if not pages.check(f"an older Lite 16 at file {number}", lambda: result is not None and result.ok and result.idx == number, 0.01):
        print("     ", why, result)
        return False
    entries = shelf._read()
    entries[identity]["floorLite"] = {"light16": {"state": "on-floor", "idx": number, "crc": meta.get("crc32"), "cid": bytes(result.cid).hex()
                                                  if getattr(result, "cid", None) else meta["cid"] if isinstance(meta["cid"], str) else bytes(meta["cid"]).hex(), **more}}
    shelf._write(entries)
    shelf.change_amp(identity, lambda _: {"num": number, "versions": {}, "todo": {}})
    one.rig._list(pages)
    return pages.check("it is there, no version beside it", lambda: number in one.held(area)[0] and number not in one.held(area)[1], 0.01)


def there(pages, area, words, number, full, versions, *gone):
    one.rig._list(pages)
    files, region = one.held(area)
    if not pages.check(words, lambda: (files.get(number, (0,))[0] == 1) == full and (full or number not in files) and region.get(number, 0) == versions
                       and not any(n in files or n in region for n in gone), 0.01):
        print("     ", number, files.get(number, (None,))[0], region.get(number), [(n, n in files, n in region) for n in gone])


def checks(pages, area, shelf, given):
    session, sound = pages.session, None
    if given.tone:
        spec = importlib.util.spec_from_file_location("tone_file", given.tone)
        sound = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(sound)
    if not (pages.check("connected, the store's list read", pages.store_read) and pages.check("every IR slot read", pages.ready, pages.long)):
        return
    if session.view.changed:
        pages.good = False
        print("FAIL the loaded preset has unsaved changes: nothing was done")
        return
    before, start = one.held(area), session.view.place
    pages.ask("chosen", {"kind": "nam", "paths": [str(given.nam)]})
    if not pages.check("the .nam is in the library", shelf.entries):
        return
    [identity] = shelf.entries()
    one.rig._list(pages)
    if shelf.amp_record(identity) and shelf.amp_record(identity).get("num"):
        pages.good = False
        print("FAIL this amp is on the Floor already: give another")
        return
    source = Path(shelf._source(identity, shelf.entries()[identity])[0])
    shutil.copyfile(given.light16, source.with_name(f"{identity}.light16.nam"))
    entries = shelf._read()
    entries[identity]["gear"] = "amp"                       # (a pedal has no Lite 16)
    entries[identity]["versions"] = {"light16": {"added": "2026-01-01", "size": given.light16.stat().st_size, "converter": "check", "error": 0.01}}
    shelf._write(entries)
    area._players.read(session.client, threading.Event())
    taken = set(before[0]) | set(area._store.live.summary or {})
    free = [n for n in range(20, 121) if n not in taken and one.rig._unplayed(area, n)][:2]
    if not pages.check(f"two free numbers that no preset plays: {free}", lambda: len(free) == 2, 0.01):
        return
    first, second = free

    def off():
        time.sleep(one.REST)
        pages.amp("taken off", "ampOff", identity)
        one.rig._list(pages)
        return pages.check("the store is as it was", lambda: one.held(area) == before, 20)

    try:
        if older(pages, area, shelf, identity, first, stale=True):
            pages.amp("the Lite 16 made again is sent", "ampSend", identity, {"num": first, "variants": ["light16"], "replace": False})
            there(pages, area, "it is in its place, the older copy is off", first, False, L16)
            if not off():
                return
        if older(pages, area, shelf, identity, first, stale=True):
            pages.amp("the amp moved", "ampMove", identity, {"num": second, "replace": False})
            there(pages, area, "its Lite 16 is at the new number, nothing at the old", second, False, L16, first)
            if not off():
                return
        if older(pages, area, shelf, identity, first):
            time.sleep(one.REST)
            was = one.play(pages, sound, given, "HD2_AmpNAMLite16", first)
            session.ask(lambda: session.load(start.setlist, start.number))
            pages.check("back on the first preset", lambda: session.view.place.number == start.number and not session.view.changed, 20)
            time.sleep(one.REST)
            pages.amp("a Full sent there", "ampSend", identity, {"num": first, "variants": ["full"], "replace": False})
            there(pages, area, "the Full is file n, the Lite 16 in its place", first, True, L16)
            time.sleep(one.REST)
            now, full, dry = (one.play(pages, sound, given, symbol, first) for symbol in ("HD2_AmpNAMLite16", one.FULL, None))
            print("      1 kHz out, dB, quiet and loud: empty chain", dry, "Lite 16 block before", was, "after", now, "Full block", full)
            session.ask(lambda: session.load(start.setlist, start.number))
            pages.check("back on the first preset", lambda: session.view.place.number == start.number and not session.view.changed, 20)
    finally:
        one.rig._list(pages)
        if one.held(area) != before:
            off()
        pages.check("the store is as it was", lambda: one.held(area) == before, 20)


if __name__ == "__main__":
    at = sys.argv.index("--light16")
    light16 = Path(sys.argv[at + 1])
    del sys.argv[at:at + 2]
    mine, one.checks = checks, lambda pages, area, shelf, given: mine(pages, area, shelf, argparse.Namespace(**vars(given), light16=light16))
    sys.exit(one.main())
