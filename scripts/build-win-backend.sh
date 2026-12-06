#!/usr/bin/env bash
set -euo pipefail

WORKDIR="$(cd "$(dirname "$0")/.." && pwd)"
WINPY_DIR="/tmp/winpy"
PY_DIR="$WINPY_DIR/py"
WHEELS_DIR="$WINPY_DIR/wheels"

mkdir -p "$WINPY_DIR" "$WHEELS_DIR"

if [ ! -f "$PY_DIR/tools/python.exe" ]; then
  echo "[1/4] Downloading NuGet Windows Python 3.11.9..."
  curl -sL "https://www.nuget.org/api/v2/package/python/3.11.9" -o "$WINPY_DIR/py.zip"
  python3 -c "import zipfile; zipfile.ZipFile('$WINPY_DIR/py.zip').extractall('$PY_DIR')"
fi

if [ ! -d "$PY_DIR/tools/Lib/site-packages/PyInstaller" ]; then
  echo "[2/4] Downloading win_amd64 binary wheels..."
  python3 -m pip download -q --dest "$WHEELS_DIR" \
    --platform win_amd64 --python-version 311 --only-binary=:all: \
    "numpy==1.26.4" "scipy==1.13.1" "pandas==2.2.3" \
    "matplotlib==3.9.2" "scikit-learn==1.5.2" \
    "opencv-python-headless==4.10.0.84" "reportlab==4.2.5" \
    "pyinstaller==6.10.0" "pyinstaller-hooks-contrib" "pefile" "pywin32-ctypes"

  echo "[3/4] Extracting win_amd64 wheels into Windows Python site-packages..."
  python3 -c "
import zipfile, pathlib
sp = pathlib.Path('$PY_DIR/tools/Lib/site-packages')
sp.mkdir(parents=True, exist_ok=True)
for whl in sorted(pathlib.Path('$WHEELS_DIR').glob('*.whl')):
    with zipfile.ZipFile(whl) as z:
        z.extractall(sp)
"
fi

echo "[4/4] Building Windows pdd-backend.exe via Wine + PyInstaller..."
cd "$WORKDIR"
rm -rf dist-backend build/backend_pyinstaller
WINEDEBUG=-all wine "$PY_DIR/tools/python.exe" -m PyInstaller \
  --noconfirm --clean \
  --distpath dist-backend \
  --workpath build/backend_pyinstaller \
  backend.spec

echo "Verifying compiled pdd-backend.exe under Wine..."
WINEDEBUG=-all wine dist-backend/pdd-backend/pdd-backend.exe --check
ls -lh dist-backend/pdd-backend/pdd-backend.exe
du -sh dist-backend/pdd-backend
