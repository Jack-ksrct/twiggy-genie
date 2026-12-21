$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path .venv/Scripts/python.exe)) {
    py -3.12 -m venv .venv
    if ($LASTEXITCODE) { throw 'Python 3.12 required' }
}
& .venv/Scripts/python.exe -m pip install -r requirements.txt
if ($LASTEXITCODE) { throw 'Python dependencies failed' }
npm.cmd --prefix frontend ci
if ($LASTEXITCODE) { throw 'Frontend dependencies failed' }
npm.cmd --prefix runtime/deps ci --ignore-scripts
if ($LASTEXITCODE) { throw 'Runtime dependencies failed' }
& .venv/Scripts/python.exe runtime/assets.py
if ($LASTEXITCODE) { throw 'Catalog or model unavailable' }
npm.cmd --prefix frontend run build
if ($LASTEXITCODE) { throw 'Frontend build failed' }
& .venv/Scripts/python.exe runtime/launch.py
