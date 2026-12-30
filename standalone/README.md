# The standalone editor

An editor for the Helix Floor that talks to it directly over USB. Line 6's HX Edit does not run with it. **A test build:** keep a backup of your Floor (**Create Backup...** in the program's menu makes one).

## Start on Windows

1. Unpack the zip into a folder of your own and open `HX Unbound.exe`. Nobody has signed it, so Windows warns the first time: **More info**, then **Run anyway**.
2. If HX Edit 3.82 is installed, the editor takes the models' names, values and pictures from it. If not, a page leads you to Line 6's download of its installer (free account, their terms). The editor notices the file in Downloads and offers to read it. Nothing is installed.
3. Close HX Edit and any other editor, connect the Floor and switch it on.

A PC that never had a Line 6 editor also needs Line 6's USB driver. The first page says so where it is missing and where to get it.

## Start on Linux

1. Unpack the `.tar.gz` and run `hx-unbound` in it.
2. The first page leads you to HX Edit's installer **for Windows**: only files in it are read.
3. The system has to let you use the Floor: the window shows the one command for it (**Help > Access to the Floor**). Then pull the USB cable and plug it in again.

It was tried on Ubuntu 24.04. Measuring in Levels works on Windows only for now.

## Start on a Mac

Built for Apple's own chips, and **not tried with a Floor**. Nobody has signed it: open it with a right click, then **Open**, or allow it in System Settings > Privacy & Security.

## What else it may ask for

| For | It needs |
|---|---|
| Presets, blocks, snapshots, IRs, settings | nothing more. It was tried on a Floor with HX Unbound Floor firmware; Line 6's own firmware is provided for, but not tried |
| NAM captures and pictures on the Floor | [HX Unbound Floor](https://github.com/Suddl3/hx-unbound-floor) firmware, and the converter and Floor tools: the editor offers to download them the first time |
| Lite and Pedal versions made on the PC | the training tools: offered the first time, a large download; on Windows also Git for Windows |

## For those who build it

[PACK.md](PACK.md): the package. [CONTRACT.md](CONTRACT.md): what the host and the pages say to each other. [FILES.md](FILES.md) and [STORE.md](STORE.md): file formats and the capture store. The tests need Python 3.12: `python -m pytest tests` here, and `npm test` in `app`.
