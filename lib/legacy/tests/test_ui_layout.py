"""The architecture rule: renderer files live in src/renderer; lib/legacy/src is Python API only."""
from pathlib import Path

import ui_assets

REPO = Path(__file__).resolve().parents[3]
SRC = REPO / 'lib' / 'legacy' / 'src'
UI = REPO / 'src' / 'renderer'


def test_gui_pages_scripts_and_pictures_live_in_the_renderer():
    assert ui_assets.UI == UI
    for name in ('workbench.html', 'focus_view.html', 'app.tsx',
                 'library_card.html', 'real_names.csv',
                 'shared/controls/format.ts', 'shared/controls/useParamDrag.ts', 'shared/controls/ParamControl.tsx',
                 'shared/host/useHostBridge.ts', 'shared/host/useLiveStatus.ts',
                 'shared/components/LiveBanner.tsx', 'shared/components/DemoTonePanel.tsx',
                 'shared/components/ConfirmDialog.tsx', 'shared/components/Toast.tsx',
                 'shared/components/StickyNote.tsx'):
        assert (UI / name).is_file(), name
    for name in ('ArtPacksView.tsx', 'FloorChip.tsx'):
        assert (UI / 'shared' / 'components' / 'FloorPacks' / name).is_file(), name
    for name in ('pane_controls.js', 'live-banner.js', 'demo-helpers.js'):
        assert not (UI / name).exists(), name
    assert not (UI / 'focus' / 'focus-controller.js').exists()
    assert not (UI / 'workbench' / 'workbench-controller.js').exists()
    assert not (UI / 'workbench' / 'runtime.js').exists()
    assert not (UI / 'workbench' / 'hooks' / 'useWorkbenchRuntime.js').exists()
    for name in ('FocusContext.tsx', 'FocusPage.tsx', 'hooks/useFocusLook.ts', 'hooks/useGearCutout.ts',
                 'components/FocusChainStrip.tsx', 'components/FocusStage.tsx', 'components/FocusDeck.tsx',
                 'components/FocusFloorPreview.tsx', 'components/FocusPicker.tsx', 'components/FocusLookPanel.tsx'):
        assert (UI / 'focus' / name).is_file(), name
    for name in ('WorkbenchContext.tsx', 'WorkbenchPage.tsx', 'WorkbenchFacade.ts',
                 'hooks/useChainDrag.ts', 'hooks/useSaveFlow.ts', 'hooks/useRename.ts',
                 'hooks/useSetlistBrowse.ts',
                 'components/topbar/WorkbenchHeader.tsx', 'components/topbar/PresetDropdown.tsx',
                 'components/topbar/SnapshotBar.tsx', 'components/topbar/AppMenu.tsx',
                 'components/chain/WorkbenchBoard.tsx', 'components/chain/DspPath.tsx',
                 'components/chain/BlockTile.tsx', 'components/chain/SplitJoinNode.tsx',
                 'components/chain/StageScene.tsx', 'components/inspector/WorkbenchInspector.tsx',
                 'components/inspector/BlockControls.tsx', 'components/inspector/EndpointPicker.tsx',
                 'components/inspector/BypassTab.tsx', 'components/inspector/SnapshotTab.tsx',
                 'components/inspector/ClassicEditArea.tsx', 'components/picker/ModelCapturePicker.tsx',
                 'components/drawers/WorkbenchSide.tsx', 'components/drawers/Rail.tsx',
                 'components/drawers/PresetDrawer.tsx', 'components/drawers/CaptureDrawer.tsx',
                 'components/drawers/IrDrawer.tsx', 'components/views/PresetGridView.tsx',
                 'components/views/FloorLookView.tsx', 'components/views/LevelsView.tsx',
                 'components/views/LibraryView.tsx', 'components/views/Tone3000View.tsx',
                 'components/WorkbenchFirmwareNote.tsx', 'components/WorkbenchConfirm.tsx',
                 'components/KnobDefs.tsx', 'components/WorkbenchPicturePicker.tsx',
                 'components/topbar/PresetBar.tsx', 'components/drawers/LibraryDrawer.tsx',
                 'components/drawers/DrawerContextMenu.tsx'):
        assert (UI / 'workbench' / name).is_file(), name
    domain = REPO / 'src' / 'domain' / 'workbench'
    for name in ('chain/chain.ts', 'chain/layout.ts', 'chain/selection.ts', 'history/history.ts',
                 'history/pending.ts', 'levels/levels.ts', 'library/notices.ts', 'library/slots.ts',
                 'presets/names.ts', 'presets/save-state.ts', 'presets/setlists.ts', 'index.ts'):
        assert (domain / name).is_file(), name
    for name in ('words.ts', 'cells.ts', 'connection.ts', 'packs-view.ts', 'chip-view.ts', 'dom.ts',
                 'art-packs.ts', 'floor-chip.ts', 'index.ts'):
        assert (UI / 'floor_packs' / name).is_file(), name
    for name in ('tone_card.html', 'tone_side.html', 'focus_view.js', 'tone_view.js', 'nam_view.js'):
        assert (UI / 'legacy' / name).is_file(), name
    for folder in ('helix_model_icons', 'focus_backgrounds', 'nam_capture_icons', 'nam_category_icons', 'nav_images'):
        assert (UI / 'images' / folder).is_dir(), folder


def test_electron_serves_the_renderer_and_python_only_has_the_api():
    assert not (REPO / 'ui').exists()
    assert not (SRC / 'workbench_page.py').exists()
    assert not (UI / 'offline-host.js').exists()
    assert not (UI / 'embedded-host.js').exists()


def test_backend_src_is_python_only():
    files = [path for path in SRC.iterdir() if path.is_file() and not path.name.startswith('.')]
    assert files
    assert {path.suffix for path in files} <= {'.py', '.pyw'}


def test_there_is_no_native_platform_layer():
    assert not hasattr(ui_assets, 'PLATFORM')
    assert not (REPO / 'platform').exists()
    assert not (REPO / 'backend').exists()
    assert not (REPO / 'lib' / 'legacy' / 'platform').exists()
    # the legacy HX Edit launchers and native pane drivers are gone
    for name in ('start-hx-edit-nam.pyw', 'start-hx-edit-nam-macos.py', 'tone_browser.py', 'tone_preview.py'):
        assert not (SRC / name).exists(), name


def test_lib_holds_the_converter_in_nam_and_the_floor_tool_submodule():
    converter = {'LICENSE', 'hx_ctl.py', 'hx_dfu_reboot.py', 'nam2ir.py', 'nam_lite.py', 'nam_pack.py',
                 'recips_table.json', 'sasm.py', 'ssim.py'}
    lib = REPO / 'lib'
    assert {path.name for path in lib.iterdir() if path.is_file()} == set()
    assert {path.name for path in (lib / 'nam').iterdir() if path.is_file()} == converter
    assert not (REPO / 'lib' / 'legacy' / 'lib').exists()
    assert not (lib / 'helix-lt-nam').exists() and not (lib / 'nam' / 'helix-lt-nam').exists()
    tools = lib / 'hx-unbound-floor'
    assert (tools / 'helix-floor' / 'floor' / 'auto' / 'floor_look.py').is_file()
    assert (tools / 'LICENSE').is_file()
    submodules = (REPO / '.gitmodules').read_text(encoding='utf-8')
    assert 'path = lib/hx-unbound-floor' in submodules
    assert 'url = https://github.com/Suddl3/hx-unbound-floor' in submodules


def test_the_bundler_stages_the_converter_under_lib_nam(tmp_path):
    import importlib.util
    spec = importlib.util.spec_from_file_location('bundle_backend_flat_lib_test',
                                                  REPO / 'scripts' / 'bundle-backend.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    copied = module.copy_converter(tmp_path)
    assert set(copied) == {'LICENSE', 'hx_ctl.py', 'hx_dfu_reboot.py', 'nam2ir.py', 'nam_lite.py', 'nam_pack.py',
                           'recips_table.json', 'sasm.py', 'ssim.py'}
    assert {path.name for path in (tmp_path / 'lib' / 'nam').iterdir()} == set(copied)
    assert not (tmp_path / 'lib' / 'helix-lt-nam').exists()
    assert not (tmp_path / 'lib' / 'nam' / 'helix-lt-nam').exists()


def test_the_bundler_stages_the_floor_tools_submodule(tmp_path):
    import importlib.util
    spec = importlib.util.spec_from_file_location('bundle_backend_floor_tools_test',
                                                  REPO / 'scripts' / 'bundle-backend.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    staged = module.copy_floor_tools(tmp_path)
    assert staged == 'lib/hx-unbound-floor'
    tools = tmp_path / staged
    assert (tools / 'helix-floor' / 'floor' / 'auto' / 'floor_look.py').is_file()
    assert (tools / 'LICENSE').is_file()
    assert not (tools / '.git').exists()


def test_the_build_bundle_lives_under_root_build():
    import importlib.util
    import json

    spec = importlib.util.spec_from_file_location('bundle_backend_output_test',
                                                  REPO / 'scripts' / 'bundle-backend.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    assert module.BACKEND == REPO / 'lib' / 'legacy'
    assert (module.BACKEND / 'src' / 'workbench_demo.py').is_file()
    assert module.BUNDLE_OUTPUT == REPO / 'build' / 'backend'
    assert not hasattr(module, 'copy_hxconv')
    assert not (REPO / 'tools' / 'hxconv').exists()
    assert not (REPO / 'scripts' / 'build-hxconv.py').exists()
    assert not (REPO / 'vendor').exists()
    assert not (REPO / 'frontend').exists()
    package = json.loads((REPO / 'package.json').read_text(encoding='utf-8'))
    assert {'from': 'build/backend', 'to': 'backend'} in package['build']['extraResources']
    assert '/build/backend/' in (REPO / '.gitignore').read_text(encoding='utf-8')
