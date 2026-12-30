# SPDX-License-Identifier: GPL-3.0-only

param([ValidateSet('install','stop','hooks')][string]$Action='install')
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$node = (Get-Command node.exe).Source
$startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'CodexDiscordPresence.lnk'
$scriptPath = Join-Path $PSScriptRoot 'launch.vbs'
$arguments = '//B //Nologo "' + $scriptPath + '" "' + $node + '"'
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($startup)
if ($Action -eq 'hooks') {
    $hooks = [ordered]@{}
    foreach ($event in 'UserPromptSubmit','PreToolUse','PostToolUse','Stop','SessionEnd') {
        $hooks[$event] = @(@{ hooks = @(@{type='command'; command=('"'+$node+'" "' + (Join-Path $PSScriptRoot 'hook.mjs') + '"'); timeout=4}) })
    }
    @{hooks=$hooks} | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8NoBOM hooks.local.json
    return
}
if ((Test-Path $startup) -and !$link.Arguments.Contains('"' + $scriptPath + '"')) { throw 'Startup name already in use' }
if ($Action -eq 'stop') {
    if (Test-Path $startup) { Remove-Item -LiteralPath $startup }
    if (Test-Path runtime\enabled) { Remove-Item -LiteralPath runtime\enabled }
    return
}
$check = & $node main.mjs --check | ConvertFrom-Json
if (!$check.configured) { throw 'Set applicationId in config.json before installing' }
New-Item -Type Directory -Force runtime | Out-Null
New-Item -Type File -Force runtime\enabled | Out-Null
$link.TargetPath = "$env:SystemRoot\System32\wscript.exe"
$link.Arguments = $arguments
$link.WorkingDirectory = $PSScriptRoot
$link.WindowStyle = 7
$link.Save()
Start-Process -FilePath $link.TargetPath -ArgumentList $arguments -WindowStyle Hidden
