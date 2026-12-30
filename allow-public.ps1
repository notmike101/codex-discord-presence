# SPDX-License-Identifier: GPL-3.0-only

# Run explicitly with a known public owner/repository. Never submit discovered local paths or remotes.
param(
  [Parameter(Mandatory)][string]$Directory,
  [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9-]+/[a-zA-Z0-9][a-zA-Z0-9._-]{0,39}$')][string]$Repository
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $Directory).Path.TrimEnd('\')
$checkout = git -C $root rev-parse --show-toplevel 2>$null
if ($LASTEXITCODE -ne 0 -or (Resolve-Path -LiteralPath $checkout).Path.TrimEnd('\') -ne $root) {
    throw 'Expected an exact checkout root'
}
$origin = git -C $root remote get-url origin 2>$null
if ($LASTEXITCODE -ne 0 -or $origin -notmatch ('^(https://github\.com/|git@github\.com:)' + [regex]::Escape($Repository) + '(\.git)?$')) {
    throw 'Origin does not match the explicitly named GitHub repository'
}
# Check only the supplied public name, with no GitHub credentials. Redirects are disallowed.
$repo = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repository" -MaximumRedirection 0 -TimeoutSec 10
if ($repo.full_name -ne $Repository -or $repo.visibility -ne 'public' -or $repo.private -ne $false) {
    throw 'Public ownership and visibility could not be confirmed'
}
Write-Output "Verified public origin for $Repository. This check does not persist labels."
