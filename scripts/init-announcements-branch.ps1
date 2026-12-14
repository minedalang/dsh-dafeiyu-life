# Prepare a separate orphan worktree; never commit, push or change the source checkout.
param([Parameter(Mandatory=$true)][string]$Path)
$ErrorActionPreference = 'Stop'
$repo = (git -C $PSScriptRoot rev-parse --show-toplevel)
if ($LASTEXITCODE -ne 0) { throw 'Not in a Git repository.' }
$target = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
if (Test-Path -LiteralPath $target) { throw 'Target must be a new, unused directory.' }
# Refuse a known branch; an existing remote branch should be checked out, not recreated.
foreach ($ref in @('refs/heads/announcements','refs/remotes/origin/announcements')) {
    git -C $repo show-ref --verify --quiet $ref
    if ($LASTEXITCODE -eq 0) { throw 'announcements already exists. Use the existing branch.' }
    if ($LASTEXITCODE -ne 1) { throw 'Cannot inspect branch refs.' }
}
$seed = Join-Path $repo 'docs/announcements'
$validator = Join-Path $repo 'scripts/validate-announcements.mjs'
node $validator (Join-Path $seed 'emergency.json')
if ($LASTEXITCODE -ne 0) { throw 'Invalid announcement seed.' }
git -C $repo worktree add --detach $target HEAD
if ($LASTEXITCODE -ne 0) { throw 'Cannot create isolated worktree.' }
git -C $target switch --orphan announcements
if ($LASTEXITCODE -ne 0) { throw "Cannot create orphan branch. Inspect isolated worktree: $target" }
Copy-Item -LiteralPath (Join-Path $seed 'emergency.json') -Destination $target
Copy-Item -LiteralPath (Join-Path $seed 'README.md') -Destination $target
Copy-Item -LiteralPath (Join-Path $seed 'examples') -Destination $target -Recurse
Write-Host "Prepared orphan worktree: $target"
Write-Host 'Review the files, check the remote branch is absent, then commit and push manually. Never force push.'
