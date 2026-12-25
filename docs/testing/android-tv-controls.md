# Android TV 及无触屏操作回归（1.4.0）

这份清单补充[完整通关流程](full-playthrough-test-process.md)。每轮记录设备、系统、版本、
输入来源和实际到达的地图。模拟器能验证信号处理，不能代替电视桌面、蓝牙配对和物理断连实测。

## 准备

1. 使用独立测试存档。选关确认会载入指定关卡，不要在玩家进度上实验。
   核对包名、签名和 ABI。旧签名与新签名不一致时，不能用覆盖安装迁移，禁止自动卸载或清数据。
2. 运行 `npm test`。其中 `npm run check:contracts` 回放菜单、八张卡片、答题、音量、
   重置确认和实际交互提示。用 JDK 在临时目录验证摇杆回中、斜推、反向和 HAT：

   ```powershell
   $padClasses = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
   javac -encoding UTF-8 -d $padClasses.FullName native/android/ControllerDirection.java tests/manual/android-game/ControllerDirectionTest.java
   java -cp $padClasses.FullName org.cocos2dx.javascript.ControllerDirectionTest
   ```

3. 通过 `adb devices` 选择测试设备。以下为 PowerShell 示例，每轮先确认目标是测试机。

   ```powershell
   $serial = 'emulator-5554'
   $game = 'com.game.longmarch.creator243'
   adb -s $serial shell getprop ro.product.cpu.abilist
   adb -s $serial shell cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -p $game
   adb -s $serial shell am start -W -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -n "$game/org.cocos2dx.javascript.AppActivity"
   function Send-GameInput([string[]]$signals) {
       $focus = adb -s $serial shell dumpsys window windows | Select-String 'mCurrentFocus='
       if (-not $focus -or "$focus" -notlike "*$game/org.cocos2dx.javascript.AppActivity*") {
           throw '游戏未置前，停止注入'
       }
       adb -s $serial shell input @signals
   }
   ```

## 安装兼容性（含错误码 -113）

电视使用 `tools/build-android-release.ps1` 的 `-TvCompatible` 参数，仍使用同一份外部签名配置。
默认构建保持 ARM64 精简版。两者输出文件名不同，电视兼容版以 `-tv-release.apk` 结尾。
首次构建电视版不要跳过原生编译。若使用缓存，必须包含同一套引擎源码的两种 Release 链接产物。

1. 设备以 `ro.product.cpu.abilist` 为准，不按 SoC 名称猜测 Android 用户空间位数。
   `-113` 对应 `INSTALL_FAILED_NO_MATCHING_ABIS`，应检查设备与 APK 支持的架构是否有交集，
   不应先卸载、清档或更换签名。系统还需满足 Android 5.0（API 21）及以上。
2. 对 APK 运行 `aapt dump badging`，确认 `native-code` 同时列出 `armeabi-v7a` 与
   `arm64-v8a`。发布脚本还检查 APK 与 AAB 内相应引擎库的 ELF 类型，不能靠改目录名模拟支持。
3. 在同时支持两种 ARM 架构的专用测试机上分别执行下列安装。每次安装后，先核对
   `primaryCpuAbi`，再从电视入口启动，查看是否到达主菜单。重新测试前先正常退出游戏。
   仅返回 `Success` 不算通过，某些模拟器强制指定不存在的 ABI 也可能返回成功。

   ```powershell
   $tvApk = (Get-Item 'dist/chongfanchangzhenglu-1.4.0-2026122503-tv-release.apk').FullName
   adb -s $serial install --no-streaming -r --abi armeabi-v7a $tvApk
   adb -s $serial shell dumpsys package $game | Select-String 'primaryCpuAbi|versionCode'
   # 先完成 32 位启动、遥控器测试并退出，再检查 64 位。
   adb -s $serial install --no-streaming -r --abi arm64-v8a $tvApk
   adb -s $serial shell dumpsys package $game | Select-String 'primaryCpuAbi|versionCode'
   ```

4. 在目标电视上直接安装兼容版，不指定 ABI；从电视桌面再次验证。若仍失败，记录系统版本、
   设备 ABI 列表、安装的文件名与完整错误，区分签名冲突、版本降级和 ABI 不匹配。

### 1.3.0（2026122002）电视兼容包安装记录

雷电 Android 9 模拟器，ADB 覆盖安装，未清数据。用同一份 APK 分别指定架构：

| 指定架构 | 安装结果及系统选择 | 解包后的引擎库 |
| --- | --- | --- |
| 32 位 ARM | Success，`primaryCpuAbi=armeabi-v7a` | `lib/arm/libcocos2djs.so`，23,082,564 字节 |
| 64 位 ARM | Success，`primaryCpuAbi=arm64-v8a` | `lib/arm64/libcocos2djs.so`，29,335,624 字节 |

两次库大小均与压缩包中的对应条目一致。系统能查询到电视启动入口。最终包的输入脚本回放通过。
这里记录的是模拟器安装验证，不等同于 32 位游戏启动、实体电视验证或完整通关。

## 1.3.1 移动与交互回归

在空旷直路按住方向键，按 60 个游戏帧核对位移：步行 348、跑步 696、遮脸或满桶 252、
空桶 480、蹲行和拖拽 216（设计单位）。平地轻点最低 4 帧，反向轻点也要能移动，松手不漂移。
不要用脚步动画快慢、系统按键重复周期或模拟器墙钟时间判断位移。

站在任务物品旁等它解锁，不离开接触区直接按 OK；刚进图时也要能确认。对照触屏防连点、
剧情锁、计时中的二次确认、拾取卡入场时确认、超出接触范围等边界。脚本按八关配置逐条检查
94 条手动事件的实际分发，不执行其剧情结果，不能代替设备通关。用火堆复测宽碰撞体：
在边缘停半秒，向中心靠近，不离开再进入也应出现泼水提示；空桶不能直接灭火。
村屋长梯两端已超出中心 300，必须与梯身接触后才能按 OK 上下梯；离开梯口不能再触发。

## 仅用遥控器

方向上、下、左、右的键码依次为 19、20、21、22，OK 为 23（也测 Enter 66），返回为 4。
单步示例：`Send-GameInput dpad,keyevent,23`。每步以实际画面为准，禁止盲发整串确认。

| 场景 | 操作及预期 |
| --- | --- |
| 启动 | TV 桌面显示横幅；横屏，OK 跳过开场。非电视设备按首键后出现金色焦点。 |
| 主菜单 | 默认选开始或继续。左或下到章节，右回到开始，上下遍历侧栏。 |
| 章节 | 从首卡按左到末卡，路线滚动，右栏同步；OK 后返回不载入。选 1-2，两次 OK 载入。 |
| 过场 | 等待“点击或按 OK 继续”。提前按键不应跳过资源加载。长按不应连续提交两次。 |
| 取水支路 | 向右到空桶，OK 拾取。下、返回应保留空桶；下、OK 放下，再 OK 拾起。 |
| 过门 | 持桶向左回到门口，操作提示随目标改变。OK 切换主路，人物、地面和桶仍完整。 |
| 暂停 | 行走中按返回，默认选继续。再次返回后角色不自行移动。进入设置、收藏再逐层返回。 |
| 收藏与设置 | 检查无藏品的分页也能继续翻页。左右调音量，OK 开关。重置和返回主页默认取消，绝不确认重置。 |
| 余下主线 | 按通关流程检查对话翻页和跳过、烤红薯二次确认、答题选项、物资交付、兑换员与结局返回。 |

## 手柄、生命周期和触屏

- A/B、X/Y、Start 键码依次为 96/97、99/100、108。示例：`Send-GameInput gamepad,keyevent,96`。
  A/B 等于 OK/返回；X 准备放下物品，Y 提示，Start 暂停或恢复。不要用方向键事件冒充轴测试。
- 支持该命令的系统可用 `Send-GameInput joystick,roll,1,0` 发右推，随后立即用
  `Send-GameInput joystick,roll,0,0` 回中。检查回中后场景不再滚动，轻微漂移不能切换选项。
- 真机分别检查 USB、蓝牙、十字键和左摇杆；保持方向时断开、切后台、返回前台，角色必须停下。
  只用遥控器仍可操作。音量、主页键应交给系统处理。
- 手机上触摸时焦点和提示应隐藏，再用方向键恢复。核查控件命中范围和触摸走路未变化。
- 仅在游戏置前时通过 ADB 截取设备画面，本地 OCR，必要时只保留压缩预览。日志按游戏进程筛选，
  重点检查未捕获脚本异常、重复跳转和输入穿透。记录未覆盖的场景，勿把菜单自动测试计为通关。

## 不占用设备时复查 Release

只对本项目本机构建的可信 APK 运行。下面直接读取安装包内的主脚本，回放实际发布的模块。
测试替代了渲染、物理和平台接口，可检查按键分发、空收藏页和过场的一次性回调，不能验证画面。

```powershell
$OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.IO.Compression.FileSystem
$package = Get-Item 'dist/chongfanchangzhenglu-1.3.1-2026122103-tv-release.apk'
$archive = [IO.Compression.ZipFile]::OpenRead($package.FullName)
try {
    $mainScript = $archive.Entries | Where-Object { $_.FullName -like 'assets/assets/main/index*.js' }
    $reader = [IO.StreamReader]::new($mainScript.Open())
    try {
        $reader.ReadToEnd() | node tests/manual/android-game/controller-replay.js --bundle-stdin
        if ($LASTEXITCODE -ne 0) { throw '电视控制回放失败' }
    } finally { $reader.Dispose() }
} finally { $archive.Dispose() }
```
