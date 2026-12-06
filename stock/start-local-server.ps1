$ErrorActionPreference = 'Stop'
$projectPath = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 4173

$listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($listener) { exit 0 }

$python = (Get-Command python -ErrorAction Stop).Source
Start-Process -FilePath $python -ArgumentList '-m', 'http.server', $port -WorkingDirectory $projectPath -WindowStyle Hidden
