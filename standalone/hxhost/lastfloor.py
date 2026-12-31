"""What the Floor said of itself at the last connection, kept from one start to the next: the models and the pages' catalog are made for it at
once, while the Floor is still being asked. Another answer has them made again, as at every change.

Only what is drawn may go by it. What is sent to a Floor goes by its own answer of this connection (floorfacts.py), never by this one."""
from __future__ import annotations

import json
import logging
from dataclasses import asdict
from pathlib import Path
from typing import Any, Optional

from .editor import module
from .whole import patiently, put_in_place

log = logging.getLogger(__name__)
FILE = "last-floor.json"


class LastFloor:
    def __init__(self, folder: Path):
        self._file, self._known = Path(folder) / FILE, ""

    def read(self) -> tuple[Any, Optional[str]]:
        """(floor_firmware.FloorFirmware or None, the names it showed: "helix", "real" or None); (None, None) where nothing is kept, or not for
        this version of the program."""
        try:
            text = patiently(self._file.read_bytes).decode("utf-8")
            kept = json.loads(text)
            firmware, names = _made(kept["firmware"]), kept["names"]
            if repr(firmware) != kept["word"] or names not in ("helix", "real", None):
                return None, None
        except FileNotFoundError:
            return None, None
        except (OSError, ValueError, TypeError, KeyError) as error:
            log.info("the last Floor is not known: %r", error)
            return None, None
        self._known = text
        return firmware, names

    def keep(self, firmware: Any, names: Optional[str]) -> None:
        text = json.dumps({"word": repr(firmware), "names": names, "firmware": None if firmware is None else asdict(firmware)})
        if text == self._known:
            return
        try:
            self._file.parent.mkdir(parents=True, exist_ok=True)
            part = self._file.with_suffix(".part")
            part.write_bytes(text.encode("utf-8"))
            put_in_place(part, self._file)
            self._known = text
        except OSError as error:                        # (the next start takes a little longer)
            log.info("the Floor's answer is not kept: %s", error)


def _made(fields: Optional[dict]) -> Any:
    if fields is None:
        return None
    facts, store = module("floor_firmware"), fields["store"]
    return facts.FloorFirmware(**{**fields, "store": store and facts.FloorStore(**{**store, "kinds": tuple(store["kinds"])})})
