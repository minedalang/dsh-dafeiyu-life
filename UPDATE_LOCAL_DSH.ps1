param(
    [string]$SourceRoot = $PSScriptRoot,
    [ValidateNotNullOrEmpty()][string]$Profile = 'desktop',
    [switch]$PackOnly
)
$ErrorActionPreference = 'Stop'
$archive = $null
$exitCode = 0
function Assert-HostStopped {
    $running = @(Get-Process -Name 'DeepSeek Harness','dsh' -ErrorAction SilentlyContinue)
    if ($running.Count -gt 0) {
        throw '检测到 DSH 进程。请从托盘彻底退出 DSH，并停止其他共享宿主，再重试。不会强制结束进程。'
    }
}
try {
    $root = (Resolve-Path -LiteralPath $SourceRoot).Path
    $manifest = Join-Path $root 'package.json'
    if (-not (Test-Path -LiteralPath $manifest -PathType Leaf)) { throw '找不到 package.json。请把脚本放在源码根目录，或指定 -SourceRoot。' }
    $pkg = Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($pkg.name -ne 'dsh-dafeiyu-life') { throw '当前目录不是 dsh-dafeiyu-life 源码仓库。' }
    foreach ($file in @('index.js','client.js','cordis.patch.yml')) {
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
        foreach ($file in @('package.json','index.js','client.js','cordis.patch.yml')) {
            if ($paths -notcontains $file) { throw ('TGZ 缺少必要文件：' + $file) }
        }
    } finally { Pop-Location }
    Write-Host ('[2/3] 已打包：' + $archive)
    Write-Host ('SHA256：' + (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash)
    if ($PackOnly) {
        Write-Host '[3/3] 仅打包模式，不修改 DSH。' -ForegroundColor Green
    } else {
        $dsh = Get-Command -Name 'dsh.exe','dsh.cmd','dsh' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if (-not $dsh) { throw '找不到 dsh CLI。TGZ 已保留；请使用支持本地 TGZ 的 DSH 安装入口，或配置 CLI PATH 后重试。' }
        Assert-HostStopped
        Write-Host ('[3/3] 使用本地 TGZ 安装到 profile：' + $Profile)
        Push-Location -LiteralPath $out
        try {
            & $dsh.Source plugin --profile $Profile add ('.\' + $fileName)
            $rc = $LASTEXITCODE
            if ($rc -ne 0) { throw ('DSH 本地安装失败，退出码：' + $rc + '。不自动卸载、重试或覆盖数据。') }
        } finally { Pop-Location }
        Write-Host 'DSH CLI 返回成功。请重新打开 DSH，核对插件实际版本与本轮修复。' -ForegroundColor Green
        Write-Host '同一 dev 版本号可能不变；若宿主仍加载旧代码，请保留输出，不要先卸载插件。'
    }
} catch {
    Write-Host ('失败：' + $_.Exception.Message) -ForegroundColor Red
    if ($archive -and (Test-Path -LiteralPath $archive -PathType Leaf)) { Write-Host ('本地包已保留：' + $archive) }
    $exitCode = 1
}
exit $exitCode
