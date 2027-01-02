param(
    [string]$SourceRoot = $PSScriptRoot,
    [ValidateNotNullOrEmpty()][string]$Profile = 'desktop',
    [switch]$PackOnly,
    [string]$DshCliPath,
    [switch]$UseShellProfile
)
$ErrorActionPreference = 'Stop'
$archive = $null
$exitCode = 0
$manualRecovery = $false
$lifeFiles = @('lib/management-appearance.mjs','lib/management-console.html','lib/management-console.js','lib/autonomous-planner.mjs','lib/life-study.mjs','lib/life-skill-learning.mjs','lib/study-in-life.mjs','lib/study-art-space.mjs','lib/study-workspace.mjs','lib/study-project.mjs','lib/study-native-host.mjs','lib/study-native-diagnostic.mjs','lib/study-native-scratch.mjs','lib/study-shell-data.mjs','lib/study-dsh-command.mjs','lib/study-shell.mjs','lib/study-shell-worker.mjs','vendor/study-runtime/shell.mjs','vendor/study-runtime/js.mjs','vendor/study-runtime/lua.mjs','vendor/study-runtime/LICENSES.txt','lib/study-native-window.mjs','lib/study-native-practice.mjs','lib/study-native-workspace.mjs','lib/study-native-transfer.mjs','lib/study-python.mjs','lib/study-python.py','lib/study-capabilities.mjs','lib/study-composition.mjs','lib/study-image-crop.mjs','lib/study-image-crop.py','lib/study-plot.mjs','lib/study-understanding.mjs','tools/study-space.mjs','lib/life-prompt-budget.mjs','lib/life-interests.mjs','lib/life-continuation.mjs','lib/skill-directory.mjs','lib/life-decision-trace.mjs','lib/study-encounters.mjs','lib/dshm-runtime.mjs','lib/dshm-embedding.mjs','lib/dshm_embedding.py','lib/embedding-runtime-manager.mjs','lib/python-runtime-health.mjs','lib/management-host-auth.mjs','lib/first-start.mjs','lib/main-session-bridge.mjs','lib/life-video-gallery.mjs','lib/life-study-vision.mjs','lib/life-study-studio.mjs','lib/meme-memory-admin.py')
function Assert-HostStopped {
    $running = @(Get-Process -Name 'DeepSeek Harness','dsh' -ErrorAction SilentlyContinue)
    if ($running.Count -gt 0) {
        throw '检测到 DSH 进程。请从托盘彻底退出 DSH，并停止其他共享宿主，再重试。不会强制结束进程。'
    }
}
function Resolve-DshCommand {
    if ($DshCliPath) {
        $path = (Resolve-Path -LiteralPath $DshCliPath).Path
        if (-not (Test-Path -LiteralPath $path -PathType Leaf) -or [IO.Path]::GetExtension($path).ToLowerInvariant() -notin @('.exe','.cmd','.bat','.ps1')) {
            throw '-DshCliPath 必须是本机可信的 dsh.exe、.cmd、.bat 或 .ps1 入口文件。'
        }
        return $path
    }
    # Use the exact command PowerShell would resolve in this shell. A shim can
    # be an ExternalScript, Alias or Function, not only an Application.
    $command = Get-Command -Name dsh -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { return $command }
    return (Get-Command -Name 'dsh.exe','dsh.cmd','dsh.bat','dsh.ps1' -CommandType Application,ExternalScript -ErrorAction SilentlyContinue | Select-Object -First 1)
}
function Quote-PowerShellArgument([string]$Value) {
    return "'" + $Value.Replace("'", "''") + "'"
}
function Write-ManualInstall {
    if (-not $archive -or -not (Test-Path -LiteralPath $archive -PathType Leaf)) { return }
    $parent = [IO.Path]::GetDirectoryName($archive)
    $leaf = [IO.Path]::GetFileName($archive)
    Write-Host '若原 PowerShell 窗口中 dsh 可用，请保持宿主退出，在该窗口逐条运行：'
    Write-Host ('Set-Location -LiteralPath ' + (Quote-PowerShellArgument $parent))
    Write-Host ('dsh plugin --profile ' + (Quote-PowerShellArgument $Profile) + ' add ' + (Quote-PowerShellArgument ('.\' + $leaf)))
    Write-Host '仅在安装命令返回成功后重启并检查实际加载版本；不需重新打包。'
}
function Assert-InstalledPackage {
    # DSH_HOME is the same optional root override used by the CLI; do not
    # guess another Profile or accept a successful exit as installation proof.
    $homePath = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }
    $installed = Join-Path (Join-Path (Join-Path $homePath 'profiles') $Profile) 'node_modules\dsh-dafeiyu-life'
    $manifestPath = Join-Path $installed 'package.json'
    if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { throw '安装命令已结束，但找不到目标 Profile 的包，不能确认安装成功。请核对 DSH_HOME 和实际 Profile。' }
    $actual = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($actual.name -ne $pkg.name -or $actual.version -ne $pkg.version) { throw ('安装版本未核验：当前磁盘 ' + $actual.version + '，目标 ' + $pkg.version + '。') }
    # Same-version development fix needs code verification as well. Compare
    # the shipped bytes of the current entrypoints and upgrade implementation, management UI and study pipeline.
    foreach ($file in @('index.js','client.js','lib\plugin-upgrade.mjs','lib\dsh-upgrade-process.mjs') + $lifeFiles) {
        $actualFile = Join-Path $installed $file
        $sourceFile = Join-Path $root $file
        if (-not (Test-Path -LiteralPath $actualFile -PathType Leaf) -or (Get-FileHash -LiteralPath $actualFile -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $sourceFile -Algorithm SHA256).Hash) {
            throw ('安装代码未核验：' + $file + ' 与本地包源码不同。请不要卸载或反复重装。')
        }
    }
}

try {
    if ($Profile -in @('.','..') -or [IO.Path]::GetFileName($Profile) -ne $Profile -or $Profile.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0) {
        throw 'Profile 必须是实际宿主 Profile 名称，不能是路径。'
    }
    if ($UseShellProfile -and $env:DSH_LOCAL_INSTALL_WITH_PROFILE -ne '1') { throw '通过 CMD 加载配置时，请将 -UseShellProfile 放在第一个参数；或直接在已有 dsh 的 PowerShell 窗口运行 .\UPDATE_LOCAL_DSH.ps1。' }
    $root = (Resolve-Path -LiteralPath $SourceRoot).Path
    $manifest = Join-Path $root 'package.json'
    if (-not (Test-Path -LiteralPath $manifest -PathType Leaf)) { throw '找不到 package.json。请把脚本放在源码根目录，或指定 -SourceRoot。' }
    $pkg = Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($pkg.name -ne 'dsh-dafeiyu-life') { throw '当前目录不是 dsh-dafeiyu-life 源码仓库。' }
    foreach ($file in @('index.js','client.js','cordis.patch.yml','lib/plugin-upgrade.mjs','lib/dsh-upgrade-process.mjs') + $lifeFiles) {
        if (-not (Test-Path -LiteralPath (Join-Path $root $file) -PathType Leaf)) { throw ('源码缺少：' + $file) }
    }
    $npm = Get-Command -Name 'npm.cmd','npm.exe','npm' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $npm) { throw '找不到 npm，请安装 Node.js 并确保 npm 在 PATH 中。' }
    if (-not $PackOnly) {
        Assert-HostStopped
    }
    $out = Join-Path $env:LOCALAPPDATA ('DSH-Local-Packages\' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0,8))
    New-Item -ItemType Directory -Path $out | Out-Null
    Write-Host ('[1/3] 本地打包：' + $pkg.name + '@' + $pkg.version)
    Push-Location -LiteralPath $root
    try {
        $json = & $npm.Source pack --ignore-scripts --json --pack-destination $out
        $rc = $LASTEXITCODE
        if ($rc -ne 0) { throw ('npm pack 失败，退出码：' + $rc) }
        $records = @((($json -join "`n") | ConvertFrom-Json))
        if ($records.Count -ne 1) { throw '打包结果异常：预期仅有一个包。' }
        $packed = $records[0]
        if ($packed.name -ne $pkg.name -or $packed.version -ne $pkg.version) { throw '打包名称或版本与源码不一致。' }
        $fileName = [string]$packed.filename
        if ([string]::IsNullOrWhiteSpace($fileName) -or [IO.Path]::GetFileName($fileName) -ne $fileName -or -not $fileName.EndsWith('.tgz')) { throw '打包文件名异常。' }
        $archive = Join-Path $out $fileName
        if (-not (Test-Path -LiteralPath $archive -PathType Leaf)) { throw 'npm 未生成预期 TGZ。' }
        $paths = @($packed.files | ForEach-Object { $_.path })
        foreach ($file in @('package.json','index.js','client.js','cordis.patch.yml','lib/plugin-upgrade.mjs','lib/dsh-upgrade-process.mjs') + $lifeFiles) {
            if ($paths -notcontains $file) { throw ('TGZ 缺少必要文件：' + $file) }
        }
    } finally { Pop-Location }
    Write-Host ('[2/3] 已打包：' + $archive)
    Write-Host ('SHA256：' + (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash)
    if ($PackOnly) {
        Write-Host '[3/3] 仅打包模式，不修改 DSH。' -ForegroundColor Green
    } else {
        $dsh = Resolve-DshCommand
        if (-not $dsh) {
            $manualRecovery = $true
            throw '当前子进程找不到 dsh CLI（原终端的函数或别名不会继承）。TGZ 已保留。'
        }
        Assert-HostStopped
        Write-Host ('[3/3] 使用本地 TGZ 安装到 profile：' + $Profile)
        Push-Location -LiteralPath $out
        try {
            # Reset any stale exit code before a PowerShell function/alias.
            $global:LASTEXITCODE = $null
            & $dsh plugin --profile $Profile add ('.\' + $fileName)
            $invoked = $?
            $rc = $LASTEXITCODE
            if (-not $invoked -or ($null -ne $rc -and $rc -ne 0)) { throw ('DSH 本地安装失败，退出码：' + $rc + '。不自动卸载、重试或覆盖数据。') }
            Assert-InstalledPackage
        } finally { Pop-Location }
        Write-Host '已核验目标 Profile 的版本与本轮关键代码。请重新打开 DSH，核对实际加载版本。' -ForegroundColor Green
        Write-Host '同一 dev 版本号可能不变；若宿主仍加载旧代码，请保留输出，不要先卸载插件。'
    }
} catch {
    Write-Host ('失败：' + $_.Exception.Message) -ForegroundColor Red
    if ($archive -and (Test-Path -LiteralPath $archive -PathType Leaf)) { Write-Host ('本地包已保留：' + $archive) }
    if ($manualRecovery) { Write-ManualInstall }
    $exitCode = 1
}
exit $exitCode
