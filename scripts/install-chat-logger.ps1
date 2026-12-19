param([string]$DeadlockPath)
$ErrorActionPreference = 'Stop'
if (-not $DeadlockPath) {
    $steamPath = (Get-ItemProperty -LiteralPath 'HKCU:\Software\Valve\Steam').SteamPath
    $libraries = @($steamPath)
    $libraries += [regex]::Matches((Get-Content -Raw -LiteralPath (Join-Path $steamPath 'steamapps\libraryfolders.vdf')), '"path"\s+"([^"]+)"') | ForEach-Object { $_.Groups[1].Value.Replace('\\', '\') }
    foreach ($library in $libraries) {
        $manifest = Join-Path $library 'steamapps\appmanifest_1422450.acf'
        if (Test-Path -LiteralPath $manifest) {
            $name = [regex]::Match((Get-Content -Raw -LiteralPath $manifest), '"installdir"\s+"([^"]+)"').Groups[1].Value
            $DeadlockPath = Join-Path $library "steamapps\common\$name"
            break
        }
    }
}
if (-not $DeadlockPath -or !(Test-Path -LiteralPath (Join-Path $DeadlockPath 'game\citadel\gameinfo.gi'))) { throw 'Deadlock not found. Supply -DeadlockPath with the game installation folder.' }
if (Get-Process deadlock -ErrorAction SilentlyContinue) { throw 'Close Deadlock before installing the HUD mod.' }
$addons = Join-Path $DeadlockPath 'game\citadel\addons'
New-Item -ItemType Directory -Path $addons -Force | Out-Null
$expected = '401BA5DE2A1695DAE6B5CF2CF20E2868AC77184C8CEB51603C90FAFD34F25450'
foreach ($file in Get-ChildItem -LiteralPath $addons -Filter '*_dir.vpk') {
    if ($file.Length -eq 7287 -and (Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash -eq $expected) {
        Write-Host "Chat logger already installed at $($file.FullName)"
        exit
    }
}
$temporary = Join-Path ([System.IO.Path]::GetTempPath()) ('deadlock-tts-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $temporary | Out-Null
try {
    $zip = Join-Path $temporary 'chatlogger.zip'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://gamebanana.com/dl/1912927' -OutFile $zip
    if ((Get-FileHash -Algorithm MD5 -LiteralPath $zip).Hash -ne '60FD22A6F6FFE96EC18B7843508C29F9') { throw 'Unexpected archive checksum.' }
    Expand-Archive -LiteralPath $zip -DestinationPath $temporary
    $mod = Join-Path $temporary 'pak91_dir.vpk'
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $mod).Hash -ne $expected) { throw 'Unexpected VPK checksum.' }
    $slot = 91
    $destination = Join-Path $addons ('pak{0:D2}_dir.vpk' -f $slot)
    while (Test-Path -LiteralPath $destination) {
        $slot++
        if ($slot -gt 99) { throw 'No available VPK slot from pak91 to pak99. Install using Deadlock Mod Manager.' }
        $destination = Join-Path $addons ('pak{0:D2}_dir.vpk' -f $slot)
    }
    [System.IO.File]::Copy($mod, $destination, $false)
    Write-Host "Installed to $destination"
    Write-Host 'In Steam, add -condebug -console to Deadlock launch options, then launch the game.'
} finally {
    # Only remove the two files created in our uniquely named temporary directory.
    foreach ($name in @('chatlogger.zip', 'pak91_dir.vpk')) {
        $file = Join-Path $temporary $name
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
    }
    Remove-Item -LiteralPath $temporary -ErrorAction SilentlyContinue
}
