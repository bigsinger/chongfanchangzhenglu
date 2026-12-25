<#
.SYNOPSIS
生成 Android 正式发布包。默认仅 arm64，指定 -TvCompatible 时另出 ARM 双架构电视包。

.DESCRIPTION
正式流程要求可追溯源码、外置签名配置和固定兼容工具版本；生成后校验 ABI、权限、
签名、压缩对齐、资源完整性与发布内容，避免调试配置进入交付产物。
#>

[CmdletBinding()]
param(
    [string]$CreatorPath,
    [string]$JavaHome,
    [string]$AndroidSdk,
    [string]$NdkPath,
    [Parameter(Mandatory)]
    [string]$SigningProperties,
    [ValidateRange(1, 2100000000)]
    [int]$VersionCode = 2026122501,
    [ValidatePattern('^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$')]
    [string]$VersionName = '1.4.0',
    [ValidatePattern('^[A-Z]$')]
    [string]$DriveLetter = 'S',
    [switch]$TvCompatible,
    [switch]$OptimizeMedia,
    [switch]$SkipGenerate,
    [switch]$SkipNative,
    [switch]$AllowDirtySource
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'resolve-toolchain.ps1')

# 仅检查压缩包目录名无法识别空库、错放架构或缺少引擎的包。
# 读取 ELF 的类别、字节序、文件类型和机器码；不解压完整原生库。
function Assert-EngineLibraries {
    param($Archive, [string]$Prefix, [string[]]$Abis)
    $found = @($Archive.Entries | Where-Object { $_.FullName -like "$Prefix*/*.so" } |
        ForEach-Object { $_.FullName.Substring($Prefix.Length).Split('/')[0] } | Sort-Object -Unique)
    if (Compare-Object $Abis $found) { throw "ABI 验证失败：$($found -join ', ')" }
    foreach ($abi in $Abis) {
        $entry = $Archive.GetEntry("$Prefix$abi/libcocos2djs.so")
        if (-not $entry) { throw "缺少 $abi 引擎库" }
        $reader = [IO.BinaryReader]::new($entry.Open())
        try { $header = $reader.ReadBytes(20) } finally { $reader.Dispose() }
        $elfClass, $machine = if ($abi -eq 'arm64-v8a') { 2, 183 } else { 1, 40 }
        if ($header.Length -ne 20 -or [BitConverter]::ToUInt32($header, 0) -ne 0x464c457f -or
            $header[4] -ne $elfClass -or $header[5] -ne 1 -or
            [BitConverter]::ToUInt16($header, 16) -ne 3 -or
            [BitConverter]::ToUInt16($header, 18) -ne $machine) {
            throw "引擎库与 $abi 不匹配：$($entry.FullName)"
        }
    }
    return $found
}

function Assert-File {
    param([string]$Path, [string]$Description)
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
        throw "$Description 不存在：$Path"
    }
}

function Set-Utf8Text {
    param([string]$Path, [string]$Text)
    $encoding = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Text, $encoding)
}

function Convert-ToPropertiesPath {
    param([string]$Path)
    return $Path.Replace('\', '\\').Replace(':', '\:')
}

function Stop-ProcessTree {
    param([int]$RootId)
    $all = @(Get-CimInstance Win32_Process)
    $pending = @($RootId)
    $ids = New-Object System.Collections.Generic.List[int]
    while ($pending.Count) {
        $current = [int]$pending[0]
        $pending = @($pending | Select-Object -Skip 1)
        $ids.Add($current)
        $pending += @($all | Where-Object { $_.ParentProcessId -eq $current } | ForEach-Object ProcessId)
    }
    foreach ($id in ($ids | Sort-Object -Descending)) {
        Stop-Process -Id $id -Force -ErrorAction SilentlyContinue
    }
}

$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$signingPath = [System.IO.Path]::GetFullPath($SigningProperties)
$buildRoot = Join-Path $projectRoot 'build\jsb-link'
$runtimeSource = Join-Path $buildRoot 'frameworks\runtime-src'
$androidProject = Join-Path $runtimeSource 'proj.android-studio'
$packageName = 'com.game.longmarch.creator243'
$expectedAbis = @('arm64-v8a')
$variantSuffix = ''
$generatorOptions = @()
if ($TvCompatible) {
    $expectedAbis += 'armeabi-v7a'
    $variantSuffix = '-tv'
    $generatorOptions += '--tv-compatible'
}
$toolchain = Resolve-LongMarchToolchain `
    -CreatorPath $CreatorPath `
    -JavaHome $JavaHome `
    -AndroidSdk $AndroidSdk `
    -NdkPath $NdkPath
$CreatorPath = $toolchain.CreatorPath
$JavaHome = $toolchain.JavaHome
$AndroidSdk = $toolchain.AndroidSdk
$NdkPath = $toolchain.NdkPath
$cocosEngineRoot = $toolchain.CocosEngineRoot
$sourceCommit = (& git -C $projectRoot rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0) { throw '无法读取 Git 源码版本' }
$sourceChanges = @(& git -C $projectRoot status --porcelain)
if ($sourceChanges.Count -and -not $AllowDirtySource) {
    throw '正式构建要求干净工作树；如仅做本地诊断可显式传入 -AllowDirtySource'
}

Assert-File -Path $CreatorPath -Description 'Cocos Creator 2.4.15'
Assert-File -Path (Join-Path $JavaHome 'bin\java.exe') -Description 'JDK 17'
Assert-File -Path (Join-Path $AndroidSdk 'platforms\android-36\android.jar') -Description 'Android API 36'
Assert-File -Path (Join-Path $AndroidSdk 'build-tools\35.0.0\apksigner.bat') -Description 'apksigner'
Assert-File -Path (Join-Path $NdkPath 'source.properties') -Description 'Android NDK r20b'
Assert-File -Path $signingPath -Description '签名配置'

& node (Join-Path $projectRoot 'tools\verify-build-inputs.js') `
    "--creator-root=$([System.IO.Path]::GetDirectoryName($CreatorPath))" `
    "--ndk-root=$NdkPath"
if ($LASTEXITCODE -ne 0) { throw 'Creator/NDK 构建输入哈希验证失败' }

# Java 按约定把版本写到 stderr；Windows PowerShell 5 在 Stop 模式下会把这类正常输出
# 升级成 NativeCommandError，因此只在读取版本期间降为 Continue，并单独检查退出码。
$savedErrorPreference = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$javaVersion = (& (Join-Path $JavaHome 'bin\java.exe') -version 2>&1) -join "`n"
$javaVersionExitCode = $LASTEXITCODE
$ErrorActionPreference = $savedErrorPreference
if ($javaVersionExitCode -ne 0) {
    throw "读取 Java 版本失败，退出码：$javaVersionExitCode"
}
if ($javaVersion -notmatch 'version "(17|18|19|2[0-9])') {
    throw "正式构建要求 JDK 17+，当前：$javaVersion"
}

& node (Join-Path $projectRoot 'tools\apply-runtime-fixes.js') --verify
if ($LASTEXITCODE -ne 0) { throw '运行时代码验证失败' }
& node (Join-Path $projectRoot 'tools\restore-original-resources.js') --verify
if ($LASTEXITCODE -ne 0) { throw '资源 UUID 验证失败' }
& npm test
if ($LASTEXITCODE -ne 0) { throw '自动质量门禁失败' }

$savedLibraries = @()
if (-not $SkipGenerate) {
    # Debug/Release 的现代化步骤会修改生成工程；正式全量构建必须从 Creator 原始模板
    # 开始，避免在上一次已修补工程上重复注入 Java 或 Gradle 片段。
    if (Test-Path -LiteralPath $buildRoot) {
        $resolvedGeneratedBuild = [System.IO.Path]::GetFullPath($buildRoot)
        $resolvedProject = [System.IO.Path]::GetFullPath($projectRoot)
        if (-not $resolvedGeneratedBuild.StartsWith(
            $resolvedProject + [System.IO.Path]::DirectorySeparatorChar,
            [StringComparison]::OrdinalIgnoreCase
        ) -or
            [System.IO.Path]::GetFileName($resolvedGeneratedBuild) -ne 'jsb-link' -or
            [System.IO.Path]::GetFileName(
                [System.IO.Path]::GetDirectoryName($resolvedGeneratedBuild)
            ) -ne 'build') {
            throw "拒绝清理非预期生成目录：$resolvedGeneratedBuild"
        }
        if ($SkipNative) {
            # Creator 须从空路径生成模板；只缓存上一次构建的 Release 链接产物，
            # 不把调试库、其他 ABI 或上次修改过的 Activity 带入新工程。
            foreach ($abi in $expectedAbis) {
                $linkedRelease = Join-Path $resolvedGeneratedBuild "native-release\obj\local\$abi\libcocos2djs.so"
                $cachedRelease = Join-Path $projectRoot "build\release-cache\$abi\libcocos2djs.so"
                Assert-File -Path $linkedRelease -Description "$abi Release 原生库"
                New-Item -ItemType Directory -Path (Split-Path -Parent $cachedRelease) -Force | Out-Null
                Copy-Item -LiteralPath $linkedRelease -Destination $cachedRelease -Force
                $savedLibraries += @{ From = $cachedRelease; To = $linkedRelease }
            }
        }
        Remove-Item -LiteralPath $resolvedGeneratedBuild -Recurse -Force
    }

    $buildOptions = 'platform=android;template=link;debug=false;md5Cache=true;buildPath=' +
        $projectRoot.Replace('\', '/') +
        '/build;autoCompile=false;packageName=' +
        $packageName +
        ';apiLevel=android-36;textureCompress=true;encryptJs=false;zipCompressJs=true'

    $creatorBuildStarted = Get-Date
    $creatorProcess = Start-Process -FilePath $CreatorPath `
        -ArgumentList @('--path', $projectRoot, '--build', $buildOptions) `
        -WindowStyle Hidden -PassThru

    $creatorLog = Join-Path $env:USERPROFILE '.CocosCreator\logs\CocosCreator.log'
    $settingsDirectory = Join-Path $buildRoot 'src'
    $bundleDirectory = Join-Path $buildRoot 'assets\main'
    $successMarker = 'Built to "' + $buildRoot + '" successfully'
    $failureMarker = 'Build Failed:'
    $deadline = (Get-Date).AddMinutes(20)
    $completed = $false
    try {
        do {
            $settingsFile = Get-ChildItem -LiteralPath $settingsDirectory -Filter 'settings*.js' -File -ErrorAction SilentlyContinue |
                Sort-Object LastWriteTime -Descending | Select-Object -First 1
            $bundleFile = Get-ChildItem -LiteralPath $bundleDirectory -Filter 'index*.js' -File -ErrorAction SilentlyContinue |
                Sort-Object LastWriteTime -Descending | Select-Object -First 1
            if ((Test-Path -LiteralPath $creatorLog) -and $settingsFile -and $bundleFile) {
                $recentLog = (Get-Content -LiteralPath $creatorLog -Tail 240) -join [Environment]::NewLine
                $logItem = Get-Item -LiteralPath $creatorLog
                if ($logItem.LastWriteTime -ge $creatorBuildStarted -and $recentLog.Contains($failureMarker)) {
                    throw 'Cocos Creator 正式资源构建失败，请检查日志'
                }
                if ($settingsFile.LastWriteTime -ge $creatorBuildStarted.AddSeconds(-2) -and
                    $bundleFile.LastWriteTime -ge $creatorBuildStarted.AddSeconds(-2) -and
                    $recentLog.Contains($successMarker)) {
                    $completed = $true
                    break
                }
            }
            Start-Sleep -Seconds 1
        } while ((Get-Date) -lt $deadline)
        if (-not $completed) { throw '等待 Cocos Creator 正式构建超时' }
    } finally {
        Stop-ProcessTree -RootId $creatorProcess.Id
        foreach ($library in $savedLibraries) {
            New-Item -ItemType Directory -Path (Split-Path -Parent $library.To) -Force | Out-Null
            Copy-Item -LiteralPath $library.From -Destination $library.To -Force
        }
    }
}

& node (Join-Path $projectRoot 'tools\prune-production-bundle.js')
if ($LASTEXITCODE -ne 0) { throw '生产包裁剪失败' }
& node (Join-Path $projectRoot 'tools\verify-production-bundle.js')
if ($LASTEXITCODE -ne 0) { throw '生产包裁剪验证失败' }
if ($OptimizeMedia) {
    if ($SkipGenerate) { throw '资源优化必须使用重新生成的发布副本，不能重复量化' }
    & node (Join-Path $projectRoot 'tools\optimize-release-assets.js') --apply
    if ($LASTEXITCODE -ne 0) { throw '发布图片优化失败' }
}

$env:LONGMARCH_COCOS_ENGINE = $cocosEngineRoot.Replace('\', '/')
$env:LONGMARCH_BUILD_JDK = $JavaHome
$env:LONGMARCH_VERSION_CODE = "$VersionCode"
$env:LONGMARCH_VERSION_NAME = $VersionName
& node (Join-Path $projectRoot 'tools\modernize-android-project.js') @generatorOptions
if ($LASTEXITCODE -ne 0) { throw 'Android 现代化迁移失败' }
& node (Join-Path $projectRoot 'tools\verify-android-branding.js') `
    "--generated-root=$(Join-Path $androidProject 'res')"
if ($LASTEXITCODE -ne 0) { throw '原版 Android 图标验证失败' }

$localProperties = Join-Path $androidProject 'local.properties'
Set-Utf8Text -Path $localProperties -Text (
    'sdk.dir=' + (Convert-ToPropertiesPath $AndroidSdk) + [Environment]::NewLine
)

$nativeRoot = Join-Path $buildRoot 'native-release'
$nativeObjectRoot = Join-Path $nativeRoot 'obj'
# 两种发行包独立收集原生库。切回单架构时不会混入或清掉电视版的库。
$nativeLibraryRoot = Join-Path $nativeRoot "lib$variantSuffix"
$modulePath = @($cocosEngineRoot, "$cocosEngineRoot/cocos", "$cocosEngineRoot/external") -join ';'
$nativeArguments = @(
    'NDK_PROJECT_PATH=null',
    ('APP_BUILD_SCRIPT=' + (Join-Path $androidProject 'app\jni\Android.mk').Replace('\', '/')),
    ('NDK_APPLICATION_MK=' + (Join-Path $androidProject 'app\jni\Application.mk').Replace('\', '/')),
    'APP_PLATFORM=android-21',
    ('NDK_OUT=' + $nativeObjectRoot.Replace('\', '/')),
    ('NDK_LIBS_OUT=' + $nativeLibraryRoot.Replace('\', '/')),
    ('NDK_MODULE_PATH=' + $modulePath),
    'NDK_TOOLCHAIN_VERSION=clang',
    'NDK_DEBUG=0'
)
$ndkBuild = Join-Path $NdkPath 'ndk-build.cmd'
if (-not $SkipNative) {
    $nativeJobs = [Math]::Max(2, [Math]::Floor([Environment]::ProcessorCount / 2))
    # Windows 的 ndk-build.cmd 对含空格参数处理不可靠，按架构逐个编译。
    foreach ($abi in $expectedAbis) {
        & $ndkBuild @nativeArguments "APP_ABI=$abi" clean
        if ($LASTEXITCODE -ne 0) { throw "NDK $abi 正式清理失败：$LASTEXITCODE" }
    }
    foreach ($abi in $expectedAbis) {
        & $ndkBuild @nativeArguments "APP_ABI=$abi" "-j$nativeJobs" cocos2djs
        if ($LASTEXITCODE -ne 0) { throw "NDK $abi 正式构建失败：$LASTEXITCODE" }
    }
} else {
    Write-Host "复用 Release 原生库：$($expectedAbis -join ', ')"
}
foreach ($abi in $expectedAbis) {
    $linkedLibrary = Join-Path $nativeObjectRoot "local\$abi\libcocos2djs.so"
    Assert-File -Path $linkedLibrary -Description "$abi 链接产物"
    $abiLibraryRoot = Join-Path $nativeLibraryRoot $abi
    New-Item -ItemType Directory -Path $abiLibraryRoot -Force | Out-Null
    Copy-Item -LiteralPath $linkedLibrary -Destination (Join-Path $abiLibraryRoot 'libcocos2djs.so') -Force
    Assert-File -Path (Join-Path $nativeLibraryRoot "$abi\libcocos2djs.so") -Description "$abi 原生库"
}

$drive = $DriveLetter + ':'
$mapping = (& subst) -join [Environment]::NewLine
$escapedDrive = [regex]::Escape($drive)
$existing = [regex]::Match($mapping, "(?im)^$escapedDrive\\:\s*=>\s*(.+)$")
$createdMapping = $false
if ($existing.Success) {
    if (-not $existing.Groups[1].Value.Trim().Equals($runtimeSource, [StringComparison]::OrdinalIgnoreCase)) {
        throw "$drive 已映射到其他目录"
    }
} else {
    & subst $drive $runtimeSource
    if ($LASTEXITCODE -ne 0) { throw "无法创建短路径映射 $drive" }
    $createdMapping = $true
}

$oldEnvironment = @{
    JAVA_HOME = $env:JAVA_HOME
    ANDROID_HOME = $env:ANDROID_HOME
    ANDROID_SDK_ROOT = $env:ANDROID_SDK_ROOT
    NDK_ROOT = $env:NDK_ROOT
    ANDROID_NDK_HOME = $env:ANDROID_NDK_HOME
    COCOS_JSB_SOURCE_DIR = $env:COCOS_JSB_SOURCE_DIR
    LONGMARCH_NATIVE_LIB_DIR = $env:LONGMARCH_NATIVE_LIB_DIR
    LONGMARCH_SIGNING_PROPERTIES = $env:LONGMARCH_SIGNING_PROPERTIES
}

try {
    $env:JAVA_HOME = $JavaHome
    $env:ANDROID_HOME = $AndroidSdk
    $env:ANDROID_SDK_ROOT = $AndroidSdk
    $env:NDK_ROOT = $NdkPath
    $env:ANDROID_NDK_HOME = $NdkPath
    $env:COCOS_JSB_SOURCE_DIR = $buildRoot.Replace('\', '/')
    $env:LONGMARCH_NATIVE_LIB_DIR = $nativeLibraryRoot.Replace('\', '/')
    $env:LONGMARCH_SIGNING_PROPERTIES = $signingPath

    Push-Location ($drive + '\proj.android-studio')
    try {
        & .\gradlew.bat --no-daemon clean :app:lintRelease :app:assembleRelease :app:bundleRelease
        if ($LASTEXITCODE -ne 0) { throw "Gradle 正式构建失败：$LASTEXITCODE" }
    } finally {
        Pop-Location
    }
} finally {
    $env:JAVA_HOME = $oldEnvironment.JAVA_HOME
    $env:ANDROID_HOME = $oldEnvironment.ANDROID_HOME
    $env:ANDROID_SDK_ROOT = $oldEnvironment.ANDROID_SDK_ROOT
    $env:NDK_ROOT = $oldEnvironment.NDK_ROOT
    $env:ANDROID_NDK_HOME = $oldEnvironment.ANDROID_NDK_HOME
    $env:COCOS_JSB_SOURCE_DIR = $oldEnvironment.COCOS_JSB_SOURCE_DIR
    $env:LONGMARCH_NATIVE_LIB_DIR = $oldEnvironment.LONGMARCH_NATIVE_LIB_DIR
    $env:LONGMARCH_SIGNING_PROPERTIES = $oldEnvironment.LONGMARCH_SIGNING_PROPERTIES
    if ($createdMapping) { & subst $drive /D | Out-Null }
}

$apk = Get-ChildItem (Join-Path $androidProject 'app\build\outputs\apk\release') -Filter '*.apk' -File |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
$aab = Get-ChildItem (Join-Path $androidProject 'app\build\outputs\bundle\release') -Filter '*.aab' -File |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $apk -or -not $aab) { throw '未找到正式 APK/AAB' }

$buildTools = Join-Path $AndroidSdk 'build-tools\35.0.0'
& (Join-Path $buildTools 'zipalign.exe') -c -P 16 4 $apk.FullName
if ($LASTEXITCODE -ne 0) { throw 'APK zipalign 验证失败' }
& (Join-Path $buildTools 'apksigner.bat') verify --verbose $apk.FullName
if ($LASTEXITCODE -ne 0) { throw 'APK 签名验证失败' }
$aabVerification = & (Join-Path $JavaHome 'bin\jarsigner.exe') -verify $aab.FullName 2>&1
if ($LASTEXITCODE -ne 0) { throw 'AAB 签名验证失败' }
Write-Host 'AAB JAR 签名验证：通过'

$badging = (& (Join-Path $buildTools 'aapt.exe') dump badging $apk.FullName) -join "`n"
if ($badging -notmatch "targetSdkVersion:'36'" -or
    $badging -notmatch "versionCode='$VersionCode'" -or
    $badging -notmatch "versionName='$([regex]::Escape($VersionName))'") {
    throw "APK 版本/API 验证失败：$badging"
}
# 检查合并后的成品，防止 Creator 重新生成模板后电视入口或免触摸声明丢失。
foreach ($entry in @(
    "launchable-activity: name='org.cocos2dx.javascript.AppActivity'",
    "leanback-launchable-activity: name='org.cocos2dx.javascript.AppActivity'",
    "uses-feature-not-required: name='android.hardware.touchscreen'",
    "uses-feature-not-required: name='android.hardware.gamepad'",
    "uses-feature-not-required: name='android.software.leanback'",
    "uses-feature: name='android.hardware.screen.landscape'"
)) {
    if ($badging -notmatch "(?m)^\s*$([regex]::Escape($entry))") {
        throw "手机或 Android TV 兼容性验证失败：缺少 $entry"
    }
}
if ($badging -notmatch "(?m)^application: .*banner='[^']+'") {
    throw 'Android TV 启动横幅缺失'
}
$permissions = (& (Join-Path $buildTools 'aapt.exe') dump permissions $apk.FullName) -join "`n"
if ($permissions -match 'uses-permission') {
    throw "离线 APK 不应申请系统权限：$permissions"
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::OpenRead($apk.FullName)
try {
    $actualAbis = @(Assert-EngineLibraries $archive 'lib/' $expectedAbis)
    $forbiddenRuntime = @('org/cocos2dx/okhttp', 'okhttp3/', 'okio/')
    $offlineStubFound = $false
    foreach ($dex in $archive.Entries | Where-Object { $_.FullName -like 'classes*.dex' }) {
        $stream = $dex.Open()
        try {
            $memory = New-Object System.IO.MemoryStream
            $stream.CopyTo($memory)
            $dexText = [Text.Encoding]::ASCII.GetString($memory.ToArray())
        } finally {
            if ($memory) { $memory.Dispose() }
            $stream.Dispose()
        }
        foreach ($needle in $forbiddenRuntime) {
            if ($dexText.Contains($needle)) {
                throw "正式离线包仍包含禁用网络运行时：$needle"
            }
        }
        if ($dexText.Contains('Offline build does not support download tasks')) {
            $offlineStubFound = $true
        }
    }
    if (-not $offlineStubFound) {
        throw '正式包未包含离线 Downloader 兼容桩'
    }
} finally {
    $archive.Dispose()
}
$bundleArchive = [IO.Compression.ZipFile]::OpenRead($aab.FullName)
try {
    Assert-EngineLibraries $bundleArchive 'base/lib/' $expectedAbis | Out-Null
} finally {
    $bundleArchive.Dispose()
}

$dist = Join-Path $projectRoot 'dist'
New-Item -ItemType Directory -Path $dist -Force | Out-Null
$artifactName = "chongfanchangzhenglu-$VersionName-$VersionCode$variantSuffix"
$distApk = Join-Path $dist "$artifactName-release.apk"
$distAab = Join-Path $dist "$artifactName-release.aab"
Copy-Item $apk.FullName $distApk -Force
Copy-Item $aab.FullName $distAab -Force

$generatedBundle = Get-ChildItem (Join-Path $buildRoot 'assets\main') -Filter 'index*.js' -File |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
Assert-File -Path $generatedBundle.FullName -Description 'Cocos 主代码包'
$buildManifestPath = Join-Path $dist "$artifactName-build-manifest.json"
$buildManifest = [ordered]@{
    schemaVersion = 1
    builtAt = (Get-Date).ToUniversalTime().ToString('o')
    gitCommit = $sourceCommit
    dirtySource = [bool]$sourceChanges.Count
    versionName = $VersionName
    versionCode = $VersionCode
    creator = '2.4.15'
    gradle = '8.11.1'
    agp = '8.9.2'
    java = (($javaVersion -split "`n")[0]).Trim()
    ndk = '20.1.5948944'
    targetSdk = 36
    abis = $actualAbis
}
Set-Utf8Text -Path $buildManifestPath -Text ($buildManifest | ConvertTo-Json -Depth 4)

Write-Output "APK: $distApk"
Write-Output "AAB: $distAab"
Write-Output "Build manifest: $buildManifestPath"
Write-Output "ABIs: $($actualAbis -join ', ')"
