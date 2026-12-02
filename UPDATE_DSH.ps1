# One-time repository updater for trusted DSH incremental delivery ZIP files.
# Compatible with Windows PowerShell 5.1: ASCII-only source, no UTF-8 BOM needed.
# Usage: .\UPDATE_DSH.ps1 [-ZipPath 'C:\...\DSH-...zip']
# Without a path, proposes newest DSH-*.zip in Downloads, with confirmation.
param(
  [Parameter(Position = 0)]
  [string]$ZipPath = ''
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repo = Split-Path -Parent $MyInvocation.MyCommand.Path
$tempDir = $null

function Select-UpdateZip {
  $downloads = Join-Path $env:USERPROFILE 'Downloads'
  $found = @()
  if (Test-Path -LiteralPath $downloads -PathType Container) {
    $found = @(Get-ChildItem -LiteralPath $downloads -Filter 'DSH-*.zip' -File |
      Sort-Object LastWriteTime -Descending)
  }

  if ($found.Count -gt 0) {
    # Only suggest the newest matching ZIP; the final confirmation is mandatory.
    return $found[0].FullName
  }

  try {
    Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    $dialog.Title = 'Select a trusted DSH incremental ZIP'
    $dialog.Filter = 'DSH ZIP (*.zip)|*.zip'
    $dialog.CheckFileExists = $true
    if (Test-Path -LiteralPath $downloads -PathType Container) {
      $dialog.InitialDirectory = $downloads
    }
    if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
      $result = $dialog.FileName
      $dialog.Dispose()
      return $result
    }
    $dialog.Dispose()
  } catch {
    Write-Host 'File picker unavailable; enter the ZIP path.'
    $inputPath = Read-Host 'ZIP path'
    if (-not [string]::IsNullOrWhiteSpace($inputPath)) { return $inputPath.Trim('"') }
  }
  throw 'No ZIP selected.'
}

function Assert-SafeArchive([string]$archivePath) {
  Add-Type -AssemblyName System.IO.Compression -ErrorAction SilentlyContinue
  Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction SilentlyContinue
  $archive = [System.IO.Compression.ZipFile]::OpenRead($archivePath)
  try {
    if ($archive.Entries.Count -gt 500) { throw 'Too many ZIP entries.' }
    [long]$total = 0
    foreach ($entry in $archive.Entries) {
      $relative = $entry.FullName.Replace('\', '/')
      $components = @($relative.Split('/'))
      if ([string]::IsNullOrWhiteSpace($relative) -or
          $relative.StartsWith('/') -or $relative.StartsWith('//') -or
          $relative.Contains(':') -or
          ($components -contains '..')) {
        throw ('Unsafe ZIP entry: ' + $entry.FullName)
      }
      # Reject UNIX symlink entries. This package never needs ZIP symlinks.
      $unixType = ($entry.ExternalAttributes -shr 16) -band 0xF000
      if ($unixType -eq 0xA000) { throw ('ZIP symlink not allowed: ' + $entry.FullName) }
      $total += [long]$entry.Length
      if ($total -gt 134217728) { throw 'Expanded ZIP exceeds 128 MiB safety limit.' }
    }
  } finally {
    $archive.Dispose()
  }
}

try {
  if (-not (Test-Path -LiteralPath (Join-Path $repo 'scripts/test-governance.mjs') -PathType Leaf)) {
    throw 'Place UPDATE_DSH.ps1 in the DSH plugin Git repository root.'
  }
  Push-Location -LiteralPath $repo
  try {
    $gitRoot = (& git rev-parse --show-toplevel)
    if ($LASTEXITCODE -ne 0) { throw 'Not a Git repository.' }
    $expected = [System.IO.Path]::GetFullPath($repo).TrimEnd('\', '/')
    $actual = [System.IO.Path]::GetFullPath([string]$gitRoot).TrimEnd('\', '/')
    if (-not [string]::Equals($expected, $actual, [System.StringComparison]::OrdinalIgnoreCase)) {
      throw 'Run from the plugin repository root, not a subfolder.'
    }
    $staged = @(& git diff --cached --name-only)
    if ($LASTEXITCODE -ne 0) { throw 'Could not inspect Git index.' }
    if ($staged.Count -gt 0) {
      throw 'Git index is not empty. Commit or review existing staged changes first.'
    }

    if ([string]::IsNullOrWhiteSpace($ZipPath)) { $ZipPath = Select-UpdateZip }
    $ZipPath = [System.IO.Path]::GetFullPath($ZipPath)
    if (-not (Test-Path -LiteralPath $ZipPath -PathType Leaf)) { throw ('ZIP not found: ' + $ZipPath) }
    if (-not $ZipPath.EndsWith('.zip', [System.StringComparison]::OrdinalIgnoreCase)) {
      throw 'Select a ZIP file, not an unpacked folder or patch.'
    }
    Write-Host ('Selected: ' + $ZipPath)
    Write-Host ('SHA256: ' + (Get-FileHash -LiteralPath $ZipPath -Algorithm SHA256).Hash)
    Write-Host 'Only apply ZIP packages you trust. No automatic commit or reset.'
    $approve = Read-Host 'Apply this delivery now? [Y/N]'
    if ($approve -notmatch '^(y|yes)$') { throw 'Cancelled by user.' }

    Assert-SafeArchive $ZipPath
    $tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ('dsh-incremental-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tempDir | Out-Null
    Expand-Archive -LiteralPath $ZipPath -DestinationPath $tempDir

    $installers = @(Get-ChildItem -LiteralPath $tempDir -File -Recurse |
      Where-Object { $_.Name -match '^APPLY_DEV[0-9]+\.ps1$' })
    if ($installers.Count -ne 1) {
      throw ('Expected exactly one APPLY_DEV<number>.ps1 in ZIP; found ' + $installers.Count)
    }
    $installer = $installers[0]
    $installerDir = Split-Path -Parent $installer.FullName
    $patches = @(Get-ChildItem -LiteralPath $installerDir -Filter '*.patch' -File)
    if ($patches.Count -lt 1) { throw 'Delivery has no patch beside its installer.' }
    Write-Host ('Installer: ' + $installer.Name)
    Write-Host 'Running delivery preflight, patch, test registration and Git governance...'
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installer.FullName -Repo $repo
    if ($LASTEXITCODE -ne 0) { throw ('Delivery installer failed (exit ' + $LASTEXITCODE + ').') }

    $commitFile = Join-Path $installerDir 'COMMIT_MESSAGE.txt'
    Write-Host ''
    Write-Host 'Done. No git commit was performed. Review the staged diff.'
    & git status --short
    if (Test-Path -LiteralPath $commitFile -PathType Leaf) {
      Write-Host ''
      Write-Host 'Suggested commit message:'
      Get-Content -LiteralPath $commitFile -Encoding UTF8 | Select-Object -First 8 |
        ForEach-Object { Write-Host $_ }
    }
    Write-Host 'Commit only after reviewing changes and running required Windows tests.'
  } finally {
    Pop-Location
  }
} catch {
  Write-Host ('UPDATE FAILED: ' + $_.Exception.Message) -ForegroundColor Red
  exit 1
} finally {
  if ($null -ne $tempDir -and (Test-Path -LiteralPath $tempDir)) {
    try { Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction Stop }
    catch { Write-Warning 'Temporary extraction directory could not be removed.' }
  }
}
