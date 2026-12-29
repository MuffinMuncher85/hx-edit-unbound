#!/usr/bin/env python3
"""Regenerate the checked-in Python-oracle parity fixtures.

This is a developer-only reference generator. Run it from the repository root with the local
oracle environment: .venv/bin/python test/fixtures/parity/generate.py
The standard Node and Python test suites must never invoke the legacy tree or this script.
"""

from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parents[3]
ORACLE = ROOT / "lib" / "legacy" / "src"
OUT = Path(__file__).resolve().parent


def write_json(name: str, value: object) -> None:
    (OUT / name).write_text(json.dumps(value, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def copy(source: str, name: str) -> None:
    shutil.copy2(ROOT / source, OUT / name)


def ir_wav_fixture() -> None:
    sys.path.insert(0, str(ORACLE))
    import ir_wav

    (OUT / "ir-wav-canonical.hex").write_text(
        ir_wav.wav_from_samples([0.25, -0.5, 1.0]).hex() + "\n", encoding="utf-8"
    )


def library_rules_fixture() -> None:
    import capture_icons
    import nam_library
    import nam_modes
    import tone3000
    import tone_session

    entries = {
        "id1": {"name": "Plexi", "irName": "plexi", "added": "2024-01-02"},
        "id2": {"name": "Plexi", "irName": "Plexi", "added": "2024-01-01"},
        "id3": {"name": "Long name keeping the end", "irName": "Long name keeping the end", "added": "2024-01-01"},
        "id4": {"name": "Long name keeping the end", "irName": "Long name keeping the end", "added": "2024-01-03"},
    }
    icons = [
        "Mesa Boogie Dual Rectifier Rev F",
        "Fender Super Reverb 1965",
        "Allure_70s_WhoWatt_100",
        "Tube Screamer Gain4-d597bcaa-Lite",
        "KD-EV53-RH-D-75",
        "Zzyzx",
        "",
    ]
    write_json(
        "library-rules.json",
        {
            "slotNames": nam_library.slot_names(entries),
            "instruments": [
                nam_library.instrument_auto(entry)
                for entry in [
                    {"name": "Fender Bassman", "gear": "amp"},
                    {"name": "SVT Bass", "gear": "pedal"},
                    {"name": "Clean", "gear": "cab"},
                    {"name": "Clean", "gear": "pedal"},
                ]
            ],
            "keepEnd": [
                nam_library.keep_end("Marshall 1959BJA SUPER BOWL SETTINGS"),
                nam_library.keep_end("A very long capture name that is the same all the way through"),
            ],
            "ascii": [
                nam_library.ascii_name("LA-2A Classic – Medium"),
                nam_library.ascii_name("Plexi ünïcode"),
            ],
            "light": [
                nam_modes.light_name(Path("Fuzz Factory V-4~10 D-5 S-0.nam"), 0),
                nam_modes.light_name(Path("Plexi.nam"), 23),
            ],
            "picks": [capture_icons.pick(name, None) for name in icons],
            "models": [
                tone_session.model_name({"id": 7, "name": ""}),
                tone_session.model_name({"id": 7, "name": "CON.txt"}),
                tone_session.model_name(
                    {"id": 987654321, "name": "A very long / name: with ünïcode <chars> and a lot more to cut"}
                ),
            ],
            "toneUrls": [
                tone3000.tone_url({"id": 42, "url": "https://www.tone3000.com/tones/42"}),
                tone3000.tone_url({"id": 42, "url": "https://evil.example/tones/42"}),
            ],
        },
    )


def tone_fixture() -> None:
    import tone3000
    import tone_session

    paths = [
        ("/callback?code=abc&state=xyz&tone_id=42", "xyz"),
        ("/callback?state=xyz&code=abc&tone_id=0", "xyz"),
        ("/callback?state=xyz&canceled=true", "xyz"),
        ("/callback?state=xyz&error=access_denied", "xyz"),
        ("/callback?state=xyz&error=x", "xyz"),
        ("/callback?state=wrong&code=a&tone_id=1", "xyz"),
        ("/callback?state=xyz&code=a&code=b&tone_id=1", "xyz"),
        ("/callback?state=xyz&code=a&tone_id=1", "xyz"),
        ("/other?state=xyz", "xyz"),
    ]
    callbacks = []
    for path, state in paths:
        accepted, result = tone3000.callback_result(path, state)
        if not accepted:
            callbacks.append({"accepted": False, "result": None})
        elif result is None:
            callbacks.append({"accepted": True, "result": None})
        elif isinstance(result, tone3000.ToneError):
            callbacks.append({"accepted": True, "result": {"error": str(result)}})
        else:
            callbacks.append({"accepted": True, "result": {"code": result[0], "toneId": result[1]}})
    params = {
        "client_id": "t3k_pub_x",
        "redirect_uri": "http://127.0.0.1:1234/callback",
        "response_type": "code",
        "code_challenge": "abc",
        "code_challenge_method": "S256",
        "state": "xyz",
        "prompt": "select_tone",
        "gears": "amp_amp-cab_pedal",
        "format": "nam",
        "architecture": "2",
        "menubar": "true",
    }
    token = {
        "grant_type": "authorization_code",
        "code": "abc",
        "code_verifier": "ver",
        "redirect_uri": "http://127.0.0.1:1234/callback",
        "client_id": "t3k_pub_x",
    }
    write_json(
        "tone3000-rules.json",
        {
            "callbacks": callbacks,
            "authorize": f"{tone3000.API}/oauth/authorize?{urlencode(params)}",
            "token": urlencode(token),
            "models": urlencode({"tone_id": 42, "architecture": 2, "page": 1, "page_size": 100}),
            "urls": [
                tone3000.tone_url({"id": 42, "url": "https://www.tone3000.com/tones/42"}),
                tone3000.tone_url({"id": 42, "url": "https://evil.example/tones/42"}),
            ],
            "names": [
                tone_session.model_name({"id": 7, "name": ""}),
                tone_session.model_name({"id": 7, "name": "CON.txt"}),
                tone_session.model_name(
                    {"id": 987654321, "name": "A very long / name: with ünïcode <chars> and a lot more to cut"}
                ),
            ],
        },
    )


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    sys.path.insert(0, str(ORACLE))
    with tempfile.TemporaryDirectory(prefix="hx-parity-oracle-") as scratch:
        os.environ["LOCALAPPDATA"] = scratch
        ir_wav_fixture()
        library_rules_fixture()
        tone_fixture()
    copy("test/unit/fixtures/helix-synthetic.bin", "helix-synthetic.bin")
    copy("test/unit/fixtures/helix-synthetic.hlx", "helix-synthetic.hlx")
    copy("test/unit/fixtures/helix-synthetic-plan.json", "helix-synthetic-plan.json")
    copy("test/unit/fixtures/session-catalog.json", "session-catalog.json")
    copy("test/unit/fixtures/session-demo-oracle.json", "session-demo-oracle.json")
    print(f"wrote parity fixtures to {OUT}")


if __name__ == "__main__":
    main()
