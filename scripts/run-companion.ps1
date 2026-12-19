param([Parameter(Mandatory=$true)][string]$Node)
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$logs = Join-Path $project '.tmp'
New-Item -ItemType Directory -Path $logs -Force | Out-Null
$output = Join-Path $logs 'companion.log'
$errors = Join-Path $logs 'companion-errors.log'
# Run in the hidden task's existing console so the task owns the child process.
Set-Location -LiteralPath $project
$ErrorActionPreference = 'Continue'
& $Node '--env-file=.env' 'src/companion.js' 1> $output 2> $errors
exit $LASTEXITCODE
