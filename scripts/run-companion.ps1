param([Parameter(Mandatory=$true)][string]$Node)
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$logs = Join-Path $project '.tmp'
New-Item -ItemType Directory -Path $logs -Force | Out-Null
$output = Join-Path $logs 'companion.log'
$errors = Join-Path $logs 'companion-errors.log'
$process = Start-Process -FilePath $Node -ArgumentList '--env-file=.env','src/companion.js' -WorkingDirectory $project -WindowStyle Hidden -RedirectStandardOutput $output -RedirectStandardError $errors -Wait -PassThru
exit $process.ExitCode
