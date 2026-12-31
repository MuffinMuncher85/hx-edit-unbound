"""The NAM worker tests import their modules directly and never touch the player's data folders."""

import atexit
import os
from pathlib import Path
import shutil
import sys
import tempfile

import pytest

WORKER = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WORKER))

LOCAL = Path(tempfile.mkdtemp(prefix="hx-nam-worker-tests-"))
os.environ["LOCALAPPDATA"] = str(LOCAL)
atexit.register(shutil.rmtree, LOCAL, True)


@pytest.fixture(autouse=True)
def no_user_data(monkeypatch, tmp_path):
    for name in (
        "HX_EDIT_NAM_LAYERS",
        "HX_EDIT_NAM_PEDAL",
        "HX_EDIT_NAM_FIRMWARE",
        "HX_EDIT_NAM_TRAIN_PYTHON",
    ):
        monkeypatch.delenv(name, raising=False)
    local = tmp_path / "LocalAppData"
    local.mkdir()
    monkeypatch.setenv("LOCALAPPDATA", str(local))
    yield
