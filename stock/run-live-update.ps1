$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $projectRoot

$logDirectory = Join-Path $projectRoot 'data\logs'
New-Item -ItemType Directory -Force $logDirectory | Out-Null
$logFile = Join-Path $logDirectory 'live-update.log'
$nodeCandidates = @(
  (Join-Path ${env:ProgramFiles} 'nodejs\node.exe'),
  'C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1117-835-0_26.1117.835.0_x64__3k8sg7r9htsxt\dependencies\node\bin\node.exe'
)
$node = $nodeCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $node) {
  $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
  if ($nodeCommand) { $node = $nodeCommand.Source }
}
if (-not $node) { throw 'Node.js 실행 파일을 찾을 수 없습니다.' }

try {
  $provider = if ([string]::IsNullOrWhiteSpace($env:TWELVE_DATA_API_KEY)) { 'Yahoo Finance public chart' } else { 'Twelve Data' }
  Add-Content -Path $logFile -Value "$(Get-Date -Format s) START provider=$provider"
  & $node (Join-Path $projectRoot 'update-live-data.js') *>> $logFile
  Add-Content -Path $logFile -Value "$(Get-Date -Format s) SUCCESS"
} catch {
  Add-Content -Path $logFile -Value "$(Get-Date -Format s) ERROR $($_.Exception.Message)"
  throw
}
