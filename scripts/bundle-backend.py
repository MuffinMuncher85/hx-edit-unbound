#!/usr/bin/env python3
"""Bundle the slim NAM worker, Floor tools and their own Python runtime into build/backend.

The desktop app's runtime is TypeScript. Python is carried only for the NAM audio/ML worker, its
converter/training requirements and the pinned Floor tools, so the packaged app is self-contained:
no system Python, no pip, no browser and no Python session backend.

Layout (the TypeScript locator and services read the same paths under Contents/Resources/backend):

    build/backend/
      runtime/                 python-build-standalone (installed with uv): bin/python3.13 on macOS, python.exe on
                               Windows, and its lib/ or Lib/
      sidecar/nam/             the NAM stdio worker (server.py), its modules, requirements and vendored converter
                               under vendor/helix-lt-nam/ (nam2ir.py, its helpers and recips_table.json); tests excluded
      lib/hx-unbound-floor/    the HX Unbound Floor tool checkout (the helix-floor runtime, its LICENSE and NOTICE)
      manifest.json            what this bundle holds

The renderer (src/renderer) is packaged by Electron in the app asar, not with this Python bundle. Python
still reads its pictures and metadata; the Electron app passes their unpacked path in HX_EDIT_UNBOUND_RENDERER.

Usage:
    python3 scripts/bundle-backend.py                  # everything for this machine
    python3 scripts/bundle-backend.py --skip-runtime   # app files only (no uv, no network)
"""

from __future__ import annotations

import argparse
import datetime
import json
import platform
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
LIB = REPO / "lib"
BUNDLE_OUTPUT = REPO / "build" / "backend"

# The Python runtime the app carries (python-build-standalone, installed with uv).
PYTHON_VERSION = "3.13.7"
# What the audio worker and the pinned Floor tools import beyond the standard library.
RUNTIME_PACKAGES = ("msgpack==1.2.4", "pillow", "pyusb==1.3.1", "numpy", "sounddevice==0.5.6", "soundfile==0.14.0",
                    "libusb-package==1.0.30.1")
# The Windows bundle needs the same packages as macOS (the list is kept separately for its installer check).
WINDOWS_RUNTIME_PACKAGES = ("msgpack==1.2.4", "pillow", "pyusb==1.3.1", "numpy", "sounddevice==0.5.6",
                            "soundfile==0.14.0", "libusb-package==1.0.30.1")
SIDECAR_DIR = REPO / "sidecar" / "nam"       # the NAM stdio sidecar; the bundle stages it as sidecar/nam
# The converter tools the app's entry points use.
CONVERTER_FILES = (
    "LICENSE", "nam2ir.py", "hx_ctl.py", "hx_dfu_reboot.py",
    "nam_lite.py", "nam_pack.py", "sasm.py", "ssim.py", "recips_table.json",
)
CONVERTER_DIR = SIDECAR_DIR / "vendor" / "helix-lt-nam"
FLOOR_TOOLS = LIB / "hx-unbound-floor"      # the git submodule; the bundle stages it as lib/hx-unbound-floor
FLOOR_TOOL_FILES = ("LICENSE", "NOTICE")
MANAGED = ("src", "ui", "platform", "lib", "sidecar", "runtime", "art", "bin")   # ui: clean an older bundle's page copy
IGNORE = shutil.ignore_patterns("build", "legacy", "__pycache__", "*.pyc", "*.pyo", "*.exe", "*.dll", "*.pdb", ".DS_Store")
SIDECAR_IGNORE = shutil.ignore_patterns(
    "tests", "requirements-dev.txt", "helix-lt-nam-fit", "__pycache__", ".pytest_cache", "*.pyc", "*.pyo", ".DS_Store"
)


def default_arch() -> str:
    return "arm64" if platform.machine().lower() in {"arm64", "aarch64"} else "x64"


def say(text: str) -> None:
    print(f"  {text}", flush=True)


def warn(text: str) -> None:
    print(f"  !! {text}", file=sys.stderr, flush=True)


def run(*command, **options):
    say("+ " + " ".join(str(part) for part in command))
    return subprocess.run(command, check=True, **options)


def clean(output: Path) -> None:
    for name in MANAGED:
        target = output / name
        if target.is_dir():
            shutil.rmtree(target)
        elif target.exists():
            target.unlink()


def copy_requirements(output: Path) -> str:
    """The training tools' pins: nam_tools reads requirements-train.txt beside its worker modules."""
    source = SIDECAR_DIR / "requirements-train.txt"
    if not source.is_file():
        raise SystemExit(f"sidecar/nam/requirements-train.txt was not found under {REPO}.")
    target = output / "sidecar" / "nam" / "requirements-train.txt"
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, target)
    say(f"requirements: {target}")
    return "sidecar/nam/requirements-train.txt"


def check_converter() -> list[str]:
    source = CONVERTER_DIR
    missing = [name for name in CONVERTER_FILES if not (source / name).is_file()]
    if missing:
        raise SystemExit(f"the converter files are missing from {source}: {', '.join(missing)}")
    say(f"converter: {len(CONVERTER_FILES)} files from {source}")
    return list(CONVERTER_FILES)


def copy_sidecar(output: Path) -> list[str]:
    """Copy the NAM worker and vendored converter without developer tests or requirements."""
    if not (SIDECAR_DIR / "server.py").is_file():
        raise SystemExit(f"the NAM sidecar is missing from {SIDECAR_DIR}: server.py was not found.")
    target = output / "sidecar" / "nam"
    shutil.copytree(SIDECAR_DIR, target, ignore=SIDECAR_IGNORE)
    files = sorted(path.relative_to(output).as_posix() for path in target.rglob("*") if path.is_file())
    say(f"sidecar: {target}")
    return files


def copy_floor_tools(output: Path) -> str:
    """Copy the HX Unbound Floor checkout (the git submodule) into lib/hx-unbound-floor.

    The Floor look / Art packs window runs its helix-floor/floor/auto/floor_look.py. A checkout that did not initialise
    the submodule has no tools: fail the build rather than ship an Art packs page that cannot send."""
    source = FLOOR_TOOLS
    if not (source / "helix-floor" / "floor" / "auto" / "floor_look.py").is_file():
        raise SystemExit(f"the hx-unbound-floor submodule is missing from {source}; run: git submodule update --init")
    target = output / "lib" / "hx-unbound-floor"
    target.mkdir(parents=True, exist_ok=True)
    shutil.copytree(source / "helix-floor", target / "helix-floor", ignore=IGNORE)
    for name in FLOOR_TOOL_FILES:
        if (source / name).is_file():
            shutil.copy2(source / name, target / name)
    say(f"Floor tools: {target}")
    return "lib/hx-unbound-floor"


def install_runtime(output: Path, arch: str) -> Path:
    uv = shutil.which("uv")
    if not uv:
        raise SystemExit("uv was not found: it installs the self-contained Python runtime.\n"
                         "Install it (curl -LsSf https://astral.sh/uv/install.sh | sh) or pass --skip-runtime to bundle\n"
                         "the worker and Floor tools only (the checkout must then provide HX_EDIT_NAM_PYTHON or .venv).")
    if sys.platform not in ("darwin", "win32", "linux"):
        raise SystemExit("bundle-backend.py builds a macOS, Windows or Linux runtime; use --skip-runtime on other systems.")
    host = "arm64" if default_arch() == "arm64" else "x64"
    if arch != host:
        raise SystemExit(f"uv installs a runtime for this machine ({host}); build the {arch} app on a {arch} machine.")
    if sys.platform == "win32" and host != "x64":
        raise SystemExit("The Windows build is x64 only (electron-builder --win --x64).")
    cache = REPO / ".cache" / "python"
    cache.mkdir(parents=True, exist_ok=True)
    run(uv, "python", "install", PYTHON_VERSION, "--install-dir", str(cache))
    if sys.platform == "win32":
        return _install_windows_runtime(output, cache)
    if sys.platform == "linux":
        return _install_linux_runtime(output, cache, host)
    machine = "aarch64" if host == "arm64" else "x86_64"
    source = cache / f"cpython-{PYTHON_VERSION}-macos-{machine}-none"
    if not source.is_dir():
        raise SystemExit(f"The uv runtime was not found at {source}.")
    runtime = output / "runtime"
    (runtime / "bin").mkdir(parents=True, exist_ok=True)
    binary = next(path for path in sorted(source.glob("bin/python3*")) if path.is_file() and not path.is_symlink())
    shutil.copy2(binary, runtime / "bin")
    shutil.copytree(source / "lib", runtime / "lib", symlinks=True)
    python = runtime / "bin" / binary.name
    for package in RUNTIME_PACKAGES:
        try:
            run(python, "-m", "pip", "install", "--disable-pip-version-check", "--only-binary=:all:", "--retries", "0",
                "--no-compile", "--break-system-packages", package)
        except subprocess.CalledProcessError:
            if package.startswith(("msgpack", "pillow")):
                raise
                warn(f"{package} could not be installed; the NAM worker or the Floor tool may not start.")
    run(python, "-c", "import msgpack, PIL")
    say(f"runtime: {python} (Python {PYTHON_VERSION}, {arch})")
    return python


def _install_windows_runtime(output: Path, cache: Path) -> Path:
    """uv's Windows Python (python.exe, python313.dll, DLLs/, Lib/) as the app's own runtime, with the Workbench's
    packages. The Windows bundle is x64: uv's install folder is cpython-<version>-windows-x86_64-none."""
    source = cache / f"cpython-{PYTHON_VERSION}-windows-x86_64-none"
    if not source.is_dir():
        source = next((path for path in sorted(cache.iterdir())
                       if path.is_dir() and path.name.startswith(f"cpython-{PYTHON_VERSION}-windows-")), None)
    if source is None:
        raise SystemExit(f"The uv Windows runtime was not found under {cache}.")
    runtime = output / "runtime"
    shutil.copytree(source, runtime, symlinks=True)
    python = runtime / "python.exe"
    if not python.is_file():
        raise SystemExit(f"The uv Windows runtime has no python.exe ({source}).")
    for package in WINDOWS_RUNTIME_PACKAGES:
        try:
            run(python, "-m", "pip", "install", "--disable-pip-version-check", "--only-binary=:all:", "--retries", "0",
                "--no-compile", "--break-system-packages", package)
        except subprocess.CalledProcessError:
            if package.startswith(("msgpack", "pillow")):
                raise
                warn(f"{package} could not be installed; the NAM worker or the Floor tool may not start.")
    run(python, "-c", "import msgpack, PIL, usb, libusb_package")
    say(f"runtime: {python} (Python {PYTHON_VERSION}, x64)")
    return python


def _install_linux_runtime(output: Path, cache: Path, arch: str) -> Path:
    """uv's Linux Python (python-build-standalone) as the app's own runtime, with the Workbench's packages."""
    machine = "aarch64" if arch == "arm64" else "x86_64"
    source = cache / f"cpython-{PYTHON_VERSION}-linux-{machine}-gnu"
    if not source.is_dir():
        raise SystemExit(f"The uv Linux runtime was not found at {source}.")
    runtime = output / "runtime"
    shutil.copytree(source, runtime, symlinks=True)
    binary = next(path for path in sorted((runtime / "bin").glob("python3*")) if path.is_file() and not path.is_symlink())
    for package in RUNTIME_PACKAGES:
        try:
            run(binary, "-m", "pip", "install", "--disable-pip-version-check", "--only-binary=:all:", "--retries", "0",
                "--no-compile", "--break-system-packages", package)
        except subprocess.CalledProcessError:
            if package.startswith(("msgpack", "pillow")):
                raise
                warn(f"{package} could not be installed; the NAM worker or the Floor tool may not start.")
    run(binary, "-c", "import msgpack, PIL, usb, libusb_package")
    say(f"runtime: {binary} (Python {PYTHON_VERSION}, {arch})")
    return binary


def git_revision(folder: Path) -> str | None:
    """The source revision recorded in the bundle manifest, when the folder is a git checkout."""
    try:
        result = subprocess.run(
            ["git", "-C", str(folder), "rev-parse", "HEAD"],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError:
        return None
    return result.stdout.strip() if result.returncode == 0 and result.stdout.strip() else None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--output", type=Path, default=BUNDLE_OUTPUT,
                        help="bundle folder (default: build/backend)")
    parser.add_argument("--arch", choices=("arm64", "x64"), default=default_arch(), help="architecture of the app")
    parser.add_argument("--skip-runtime", action="store_true",
                        help="do not bundle a Python runtime (the checkout must then provide HX_EDIT_NAM_PYTHON or .venv)")
    args = parser.parse_args(argv)

    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    clean(output)
    converter = check_converter()
    sidecar = copy_sidecar(output)
    requirements = copy_requirements(output)
    floor_tools = copy_floor_tools(output)
    runtime = None if args.skip_runtime else install_runtime(output, args.arch)
    manifest = {
        "app": json.loads((REPO / "package.json").read_text(encoding="utf-8"))["version"],
        "builtAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "platform": sys.platform,
        "arch": args.arch,
        "runtime": str(runtime.relative_to(output)) if runtime else None,
        "python": PYTHON_VERSION if runtime else None,
        "requirements": requirements,
        "converter": converter,
        "sidecar": sidecar,
        "floorTools": floor_tools,
        "sourceRevisions": {
            "sidecar": git_revision(REPO),
            "converter": git_revision(REPO),
            "floorTools": git_revision(FLOOR_TOOLS),
        },
    }
    (output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    say(f"bundle: {output}")
    say(f"manifest: runtime={manifest['runtime']}")
    if not runtime:
        print("No Python runtime was bundled (--skip-runtime): the NAM worker and Floor tool need HX_EDIT_NAM_PYTHON or .venv.",
              flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
