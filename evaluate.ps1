$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if ($env:DATABASE_URL) { throw "Unset DATABASE_URL. Evals use a dedicated local database." }
if (Get-NetTCPConnection -LocalPort 8011 -State Listen -ErrorAction SilentlyContinue) {
    throw "Port 8011 is occupied. Stop the prior evaluation server before rerunning."
}
& .venv/Scripts/python.exe runtime/database.py
if ($LASTEXITCODE) { throw 'Database startup failed' }
$oldDB=$env:TWIGGY_DB
$oldAPI=$env:TWIGGY_API
try {
    $env:TWIGGY_DB='twiggy_eval'
    $env:TWIGGY_API='http://127.0.0.1:8011'
    $api=Start-Process -WindowStyle Hidden -FilePath .venv/Scripts/python.exe -ArgumentList '-m uvicorn backend.main:app --port 8011' -PassThru
    for ($i=0;$i -lt 30;$i++){
        try {
            $check=Invoke-RestMethod "$env:TWIGGY_API/openapi.json" -TimeoutSec 2
            if ($check.info.title -like 'Twiggy Genie*') { break }
        } catch { Start-Sleep -Milliseconds 500 }
    }
    if (!$check -or $api.HasExited) { throw "Evaluation API failed to start" }
    node tests/node/mcp-smoke.mjs
    if ($LASTEXITCODE) { throw 'MCP smoke failed' }
    node evals/flow-check.mjs
    if ($LASTEXITCODE) { throw 'Multi-turn regression failed' }
    node evals/eval.mjs
    if ($LASTEXITCODE) { throw 'Eval execution failed' }
} finally {
    if ($api -and !$api.HasExited) { $api.Kill(); $api.WaitForExit() }
    $env:TWIGGY_DB=$oldDB
    $env:TWIGGY_API=$oldAPI
}
