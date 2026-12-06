# Native Windows PowerShell script to build pdd-backend.exe with PyInstaller
$ErrorActionPreference = "Stop"

python -m venv .venv-winbuild
.\.venv-winbuild\Scripts\Activate.ps1
pip install --upgrade pip
pip install -r requirements-backend.txt

if (Test-Path dist-backend) { Remove-Item -Recurse -Force dist-backend }
if (Test-Path build\backend_pyinstaller) { Remove-Item -Recurse -Force build\backend_pyinstaller }

pyinstaller --noconfirm --clean `
  --distpath dist-backend `
  --workpath build\backend_pyinstaller `
  backend.spec

.\dist-backend\pdd-backend\pdd-backend.exe --check
Write-Host "Built dist-backend\pdd-backend\pdd-backend.exe successfully."
