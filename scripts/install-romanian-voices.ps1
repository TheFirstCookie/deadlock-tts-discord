$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$runtime = Join-Path $project '.tmp\piper-venv'
$models = Join-Path $project '.tmp\piper-voices'
New-Item -ItemType Directory -Path $models -Force | Out-Null
if (!(Test-Path -LiteralPath (Join-Path $runtime 'Scripts\python.exe'))) {
    & py -m venv $runtime
    if ($LASTEXITCODE -ne 0) { throw 'Python environment creation failed.' }
}
$python = Join-Path $runtime 'Scripts\python.exe'
& $python -m pip install --disable-pip-version-check piper-tts==1.9.2
if ($LASTEXITCODE -ne 0) { throw 'Piper installation failed.' }
$voices = @(
    @{ Base = 'https://huggingface.co/eduardem/piper-liana-romanian/resolve/acfc14ae87bb4c124947f0cb7ee0023ffceb0005/voices/liana-medium'; Name = 'ro_RO-liana-medium' },
    @{ Base = 'https://huggingface.co/rhasspy/piper-voices/resolve/c6f97394e50f7b497d4c739188a49a0f1b532767/ro/ro_RO/mihai/medium'; Name = 'ro_RO-mihai-medium' }
)
foreach ($voice in $voices) {
    foreach ($suffix in @('.onnx', '.onnx.json')) {
        $name = $voice.Name + $suffix
        $destination = Join-Path $models $name
        if (!(Test-Path -LiteralPath $destination)) {
            $partial = $destination + '.partial'
            & curl.exe --fail --location --silent --show-error --output $partial ($voice.Base + '/' + $name)
            if ($LASTEXITCODE -ne 0) { throw "Download failed for $name" }
            Move-Item -LiteralPath $partial -Destination $destination
        }
    }
}
# Keep the modified Romanian loanword dictionary inside this project's runtime.
$source = Join-Path $runtime 'Lib\site-packages\piper_tts\espeak-ng-data'
if (!(Test-Path -LiteralPath $source)) { throw 'Piper dictionary directory was not found.' }
$dictionary = Join-Path $models 'espeak-ng-data'
if (!(Test-Path -LiteralPath $dictionary)) { Copy-Item -LiteralPath $source -Destination $dictionary -Recurse }
$dictFile = Join-Path $dictionary 'ro_dict'
$partial = $dictFile + '.partial'
& curl.exe --fail --location --silent --show-error --output $partial 'https://huggingface.co/eduardem/piper-liana-romanian/resolve/acfc14ae87bb4c124947f0cb7ee0023ffceb0005/espeak/ro_dict'
if ($LASTEXITCODE -ne 0) { throw 'Romanian dictionary download failed.' }
Move-Item -LiteralPath $partial -Destination $dictFile -Force
Write-Host 'Romanian Liana and Mihai are installed. Restart the Windows companion to make them available in /voice.'
