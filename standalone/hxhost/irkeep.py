"""Copies on this PC of the IRs a Floor's slots held, so that a backup reads only those that are not here yet.

A copy is found by the hash of its samples, worked out anew from the copy each time the file is read: whatever slot the IR is in, and
under whatever name. A damaged copy has another hash, so nothing asks for it. These are the player's own IRs: nothing of them, not
even a hash, is for a log.
"""
from __future__ import annotations

import logging
from collections.abc import Iterable, Mapping
from pathlib import Path

from . import irfile
from .client import ListEntry
from .protocol import K
from .whole import put_in_place

log = logging.getLogger(__name__)

FIRST = b"HX Unbound IRs 1\n"                           # the samples of one IR after the other follow
LIMIT = 256                                             # copies, 2 MB: all of a full Floor, and of another one that was here before


def marked(entry: ListEntry) -> bool:
    """Whether the list has something else than usual in the fields of unknown meaning. (Seen once, on a slot before others that were
    empty after each start.)"""
    return any(entry.raw.get(key) for key in (K.ENTRY_7B, K.ENTRY_7C, K.ENTRY_7D))


class IrKeep:
    """One file with all the copies, those the last Floor's slots hold first. Without it, or with a damaged one, there are none, or fewer."""

    def __init__(self, file: Path):
        self._file = Path(file)

    def read(self) -> dict[bytes, bytes]:
        """{hash as in the Floor's list: samples}"""
        try:
            data = self._file.read_bytes()
        except FileNotFoundError:
            return {}
        except OSError as error:
            log.warning("the IRs kept here were not read: %s", type(error).__name__)
            return {}
        if not data.startswith(FIRST) or (len(data) - len(FIRST)) % irfile.BYTES:
            log.warning("the file of the IRs kept here is damaged, or of another version")
        if not data.startswith(FIRST):
            return {}
        parts = (data[at:at + irfile.BYTES] for at in range(len(FIRST), len(data) - irfile.BYTES + 1, irfile.BYTES))
        return {irfile.digest(samples): samples for samples in parts}

    def write(self, copies: Mapping[bytes, bytes], held: Iterable) -> None:
        """held: the hashes in the Floor's list now. Those come first; of the others, the ones that were named last stay, up to LIMIT."""
        order = dict.fromkeys(word for word in [*held, *copies] if word in copies)
        data, part = FIRST + b"".join([copies[word] for word in order][:LIMIT]), self._file.with_suffix(".part")
        try:
            if self._file.exists() and self._file.read_bytes() == data:
                return
            self._file.parent.mkdir(parents=True, exist_ok=True)
            part.write_bytes(data)
            put_in_place(part, self._file)
        except OSError as error:                        # (then they are read again next time)
            log.warning("the IRs were not kept here: %s", type(error).__name__)
