# Notes techniques — le runtime Python du sidecar NAM

Cette note décrit le runtime Python de l'application Electron actuelle. Elle remplace les anciennes notes sur les
installeurs SFX/Inno et les lanceurs `start.ps1` : ces scripts n'existent plus dans le dépôt. Le runtime de session et
l'interface sont en TypeScript ; Python est limité au sidecar NAM/audio et à l'outil Floor épinglé.

## Ce que contient un paquet

L'application installée contient deux parties distinctes :

- **Electron** : la fenêtre, les menus, les dialogues de fichiers, les hôtes de session TypeScript et le protocole
  `hxapp://app/` qui sert le renderer construit ;
- **le runtime Python du sidecar** : les modules de `sidecar/nam/`, les neuf fichiers convertisseurs de `lib/nam/`, les
  outils HX Unbound Floor de `lib/hx-unbound-floor/` (sous-module git) et, dans un paquet normal, un interpréteur
  Python autonome.

Il n'y a pas de backend Python de session ou HTTP. `lib/legacy/src/` n'est plus copié dans le paquet ni utilisé par
l'application, la construction ou les tests standard ; il reste une référence de développement non livrée.

`scripts/bundle-backend.py` prépare `build/backend/` :

```text
build/backend/
  runtime/       Python 3.13.7 (python-build-standalone, installé par uv)
                msgpack, Pillow, pyusb, numpy, sounddevice, soundfile, libusb-package
  lib/nam/       nam2ir.py, hx_ctl.py, hx_dfu_reboot.py, nam_lite.py, nam_pack.py,
                 sasm.py, ssim.py, recips_table.json, LICENSE
  sidecar/nam/   server.py, les modules du worker et requirements-train.txt
  lib/hx-unbound-floor/  le sous-module HX Unbound Floor (helix-floor, LICENSE, NOTICE)
  manifest.json
```

Le renderer n'est **pas** copié dans le paquet Python. Electron l'extrait de son `app.asar` vers
`app.asar.unpacked/src/renderer/` et transmet ce chemin comme racine d'assets via `HX_EDIT_UNBOUND_RENDERER` ; ce
n'est pas un chemin de runtime Python.

Dans l'application installée, le paquet Python est une ressource externe :

- macOS : `Contents/Resources/backend/` ;
- Windows : `resources\backend\`.

Le script `scripts/bundle-backend.py` gère les entrées qu'il possède (`src`, `ui`, `platform`, `lib`, `sidecar`,
`runtime`, `art`, `bin`) et commence par les supprimer. Enchaîner un build complet puis un build `--skip-runtime`
**retire le runtime** du premier : l'application devra alors utiliser le `.venv` du dépôt ou un interpréteur
explicite (`HX_EDIT_NAM_PYTHON`/`HX_EDIT_UNBOUND_PYTHON`), jamais un Python du `PATH`.

## Pourquoi un runtime autonome, pas un `.venv` copié

Un `.venv` Windows contient des lanceurs qui lisent `pyvenv.cfg`; leur champ `home` pointe vers l'installation Python
qui a servi à créer le venv. Copier ce dossier sur une autre machine ne le rend pas autonome. Un paquet ne doit donc
jamais embarquer le `.venv` du poste de développement.

Le paquet utilise un interpréteur `python-build-standalone` placé dans `runtime/` et installe directement les paquets
dedans avec `uv`. C'est ce runtime qui est préféré au démarrage. Un `--skip-runtime` produit volontairement un paquet
plus léger qui dépend d'un `.venv` ou d'un interpréteur fourni ; ce n'est pas la configuration distribuée aux joueurs.

`numpy`, `sounddevice` et `soundfile` servent à la mesure des niveaux et à l'écoute A/B ; ils sont dans le runtime du
paquet. PyTorch, Neural Amp Modeler et les scripts helix-lt-nam ne sont **pas** dans ce runtime : l'optimisation et les
versions Light les téléchargent à la première utilisation dans `<HX Edit NAM>/train-venv` (environ 1,4 Go).
`HX_EDIT_NAM_TRAIN_PYTHON` peut pointer vers un Python d'entraînement déjà installé.

## Ordre de recherche du Python (développement)

`src/main/services/PythonRuntimeLocator.ts` cherche le Python du sidecar NAM et de l'outil Floor dans cet ordre :

1. `HX_EDIT_NAM_PYTHON` ou `HX_EDIT_UNBOUND_PYTHON` ;
2. le runtime du paquet installé (ou `build/backend/runtime` dans une copie de travail) ;
3. le `.venv` du dépôt.

Le `PATH` n'est jamais inspecté. Le Python choisi doit avoir les paquets du worker (`msgpack`, `Pillow`, `numpy`,
`sounddevice`, `soundfile`, `pyusb`, `libusb-package`) ; sans eux le sidecar ou l'outil Floor signale ce qui manque.
Le Workbench USB en direct utilise le paquet Node `usb` ; `pyusb` et la DLL `libusb-package` servent aux outils Floor.

## Variables utiles

| Variable                     | Effet                                                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `HX_EDIT_NAM_PYTHON`         | Interpréteur Python du sidecar NAM et de l'outil Floor, essayé en premier                                  |
| `HX_EDIT_UNBOUND_PYTHON`     | Autre nom pour le même interpréteur explicite                                                              |
| `HX_EDIT_UNBOUND_RESOURCES`  | Dossier `res` de HX Edit 3.82 ; prioritaire sur le choix mémorisé                                          |
| `HX_EDIT_UNBOUND_BACKEND`    | Racine du paquet backend (`sidecar/nam`, `lib/nam`, `lib/hx-unbound-floor`, `runtime`)                     |
| `HX_EDIT_UNBOUND_RENDERER`   | Racine d'assets du renderer, posée par le processus principal Electron ; ce n'est pas un chemin de runtime |
| `HX_EDIT_UNBOUND_DEVTOOLS=1` | Outils de développement et Recharger dans un build empaqueté                                               |

## Reconstruire et vérifier

```bash
# dépendances et environnement de développement
npm install

# les deux suites
.venv/bin/python -m pytest -q --tb=no
npm test
npm run test:unit

# paquets (sur la machine cible)
bash scripts/build-macos.sh
python scripts/build-windows.py
```

La suite Python standard est `sidecar/nam/tests` ; `lib/legacy/tests/test_floor_capture_set_contract.py` est un
contrôle développeur facultatif qui demande `HX_EDIT_RES`. Il n'y a pas de mode de session Python forcé ni de backend
HTTP à démarrer.

Un build sans runtime, utile pour un poste de développement sans `uv` ou sans réseau :

```bash
python3 scripts/bundle-backend.py --skip-runtime
```

Ne commitez jamais `build/backend/`, `node_modules`, un instalteur, un firmware ou une clé personnelle.
Les gros instalteurs sont publiés dans les GitHub Releases ; le dépôt ne contient que le code et les ressources de
l'application.
