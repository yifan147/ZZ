# FloatWin 悬浮小窗 3.3.2 · 完全按 vivo OriginOS 小窗机制 · jinsb 插件源

给 jinsb（iOS 27.0–27.2.1，Terminus 内核读写）用的**悬浮小窗**插件：贴在屏幕侧边的小白条直接往屏幕里侧滑就拉出应用面板，滑到图标上松手那个 App 就以**实时运行的真实画面**浮在当前 App 上方，按手机比例缩小显示，可触控、会刷新。

> **3.3.2 关闭 jinsb 后继续运行版（本轮，交互与 3.3.1 完全一致）** ——
> jinsb 的「**关闭 jinsb 后继续运行**」（设置页最下面一组，默认已开）本来就会把源脚本放进 **SpringBoard 自己的 JS 引擎**里跑，关掉 / 划掉 jinsb 后小窗仍在（直到 respring 或重启手机）；3.3.2 适配了这个驻留引擎，并把三个一直没存上的值真正修好：
> ① **内部状态改存 `NSUserDefaults`**（键 `fw.*`）：小白条位置 `handleY`、最近应用 `recent`、迷你小窗位置 `miniY` / 侧边 `miniSide`。原来的 `setPref` 在驻留引擎里**不存在**（只有只读 `pref`），而 jinsb 内引擎的 `setPref` 又只认设置列表里的 key（`recent / miniY / miniSide` 不在列表里，一直被拒绝）——「记住位置 / 记住最近应用」以前其实没有保存成功，现在两种引擎都能真正存住。
> ② **小白条位置**：jinsb 内引擎照常 `setPref("handleY")`（设置页滑杆跟着动），驻留引擎只写本地也能记住；设置页改 `handleY` 滑杆时以设置为准覆盖本地值，改别的设置不会把拖好的位置冲掉。
> ③ **启动日志标注当前引擎**：`[FloatWin] 3.3.2 loaded on iPhone14,7 27.0 (stay: resident)` = 跑在 SpringBoard 里、关掉 jinsb 也在；`(stay: jinsb)` = 跑在 jinsb 里、需要 jinsb 保持运行。
> ④ 其余引擎函数核对一致（`cls / hook / after / every / pref / onPrefs / onSwitch / log / device`；`whenGone` 在驻留引擎里是空函数，本来就只在 jinsb 退出清理时用，驻留模式不需要）。
> ⑤ **怎么确保关掉 jinsb 还在**：jinsb 设置最下面一组打开「关闭 jinsb 后继续运行」（默认开）→ 重新注入一次；日志出现 `(stay: resident)` 即已驻留 SpringBoard。重启手机后想自动恢复，再开「保持插件运行」+「iPhone 重新启动后也继续」（需要后台刷新，会更耗电）。
> **3.3.1 自检修复版（上一版）：全面检查 bug、修逻辑漏洞、优化流程（交互与 3.3.0 完全一致）** ——
> ① **场景重挂 / 关窗统一清理**（`detachSceneView`）：旧场景的原生视图、场景 VC、presenter、`SBSceneManager` 前台句柄集合全部先注销 / invalidate / 移除，再挂新场景 —— 之前场景失效重建时旧 VC / 视图 / 句柄会留在窗口和系统前台集合里。场景句柄只探测一次，原生视图与前台注册共用；场景管理器列表缓存。
> ② **维护循环用新设置算尺寸**：`keepSceneActive` / `pushForeground` 改写了场景设置后重新读一次 settings 再算显示尺寸 / 裁剪，不再用被改写前的旧 settings 算错一帧。
> ③ **旋转结束不重复重排**：方向切换应用后同步 `lastPhys`，0.5s 维护循环不会把刚排好的界面再重排一遍、把刚重建的选择面板再关开一次。
> ④ **选择面板手势更可靠**：条目手势名带索引（`pick.item.<idx>`），不再依赖桥里不可靠的 `gesture.view()`；面板点按后 220ms 内不会误触小窗顶部三点菜单（同一次点击 `stageTap` 也会收到）；已有静态面板时拖小白条自动切换为拖选面板；面板 / 遮罩创建失败安全退出。
> ⑤ **防黑屏更稳**：遮挡层显示期间再次收到请求改为按序号续期 0.85s（连续切 App 始终有画面盖住），锁屏时提示条也收起。
> ⑥ **状态清理与自愈**：停用 / 关窗清干净拖动状态、胶囊引用、删除区标记、旋转过渡标记；小白条缺失时 0.5s 维护循环自愈重建；prefs 变更时迷你小窗也重新贴边。
> ⑦ **缓存策略修正**：类查找失败也缓存 60s（不重复跨桥查不存在的类）；锁屏 / 前台 App 150ms 短缓存（合并相邻定时器读数）；应用列表 30s 过期（新装 / 卸载后能刷新）；图标获取失败不再缓存 `null`。
> ⑧ **方向请求重试退避**：同一方向被 App 拖延时重发间隔 4s → 最长 16s，不再每 4s 空转。
> **3.3.0 优化版（上一版）：低占用 / 更流畅 / 更稳 / 更省电（交互与 3.2.0 完全一致，不改任何功能）** ——
> ① **跨桥调用大幅减少（降 CPU）**：ObjC 类对象与系统单例（`UIApplication` / `SBApplicationController` / `FBSceneManager` / `SBLockScreenManager` / `LSApplicationWorkspace` / `NSProcessInfo`）全部缓存，不再每 0.25s 重复查找；同一个巡检周期内屏幕尺寸 / 界面方向 / 前台 App / 锁屏状态 / 安全区只读一次（`tickCache`，周期外不缓存，行为不变）；安全区按方向缓存（拖动缩放每帧不再读 `safeAreaInsets`）。
> ② **前台 App 场景方向 450ms 节流**（原来每 0.25s 查一次整个场景树）；系统界面方向已经是横屏（3/4）时不再多查前台场景（日志里 `front -` 表示这一步被省略）。
> ③ **防黑屏快照间隔 0.8s → 3.5s**；**低电量模式或机身过热（`thermalState ≥ 2`）时自动放宽到 9s** —— 快照要 GPU 离屏渲染，是常驻小窗时最大的额外开销。
> ④ **拖动 / 缩放更跟手**：小窗只移动位置时只挪 `group`，不再每次触摸重设 16 个子视图 frame 与场景视图 frame；场景视图 frame 去重；删除区置顶只在第一次显示时调用。
> ⑤ **显示状态去重**：`setHidden` 去重、宿主窗口显示状态去重（不再每 0.5s 重复 `setHidden:`）。
> ⑥ **空闲 / 锁屏省电**：空闲（没开小窗、没拖拽、面板没开）时方向巡检约 0.5s 一次，有窗口 / 面板 / 交互保持 0.25s；**锁屏时 0.5s 维护循环直接跳过宿主 / 场景维护，只做隐藏与收起**，解锁后一次性恢复。
> ⑦ **稳定性**：维护循环防重入；`FBScene updateSettings:` 先做对象比较快速放行无关场景、锁屏查询延后到匹配之后（系统每次场景更新不再都查锁屏）；`settingsIdentifier` 单次 try；遮挡请求去重（同一轮只排一个主队列回调）；时间差全部带时钟回跳保护；关窗 / 停用清理 `hiddenSeen` 去重表与快照引用，长时间运行不累积引用。
> **3.2.0 修复版**：**输入法真正显示在小窗里 + 应用没转不再误转 + 小白条更好滑出 + 窗口内容更好点 + 三点 0.3 秒可移动** ——
> ① **键盘显示在小窗里（原生场景视图）**：根因是 3.0.9 用 `uiPresentationManager` 的 `presentationView` 只投影场景图层，键盘属于独立进程 InputUI 的**另一个场景**，只有 SpringBoard 自己的场景视图才会把键盘作为场景的一部分渲染出来。3.2.0 照 MilkyWay 的做法改用 `SBSceneHandle.newSceneViewController()` 拿 SpringBoard 的 `SBAppSceneView` / `SBAppSceneInnerView` 承载 App（`vc.view` 放进小窗并 `setContentReferenceSize:withContentOrientation:andContainerOrientation:`、`setSceneResizesHostedContext:YES`、`_updateReferenceSize:andOrientation:`、`setActive/setVisible`、`setOcclusionState:0`、`setDisplayMode:4`、`_refresh`）；把场景句柄加进 `SBSceneManager` 的 `_externalApplicationSceneHandles` / `_externalForegroundApplicationSceneHandles` 并调 `_addReportedForegroundExternalApplicationSceneHandle:`（关窗时移除）；给场景挂 `_UISceneEventDeferringExtension`（`_firstResponderTrackingSelectionPath` 指向挂在宿主窗口上的 `UIViewController`）让按键/文本输入转到小窗 App；再 hook `SBKeyboardFocusCoordinator` 与 `SpringBoard` 的 keyboard focus update，触摸我们自己的宿主窗口时返回 NO，键盘焦点不会被抢回 SpringBoard。拿不到场景句柄/场景视图时自动回退旧的 presenter 方案（回退模式下旧键盘缩放仍可用）。原生场景视图下 `kbHostHook` 不再缩放键盘宿主视图（键盘已经由 App 场景托管），避免把小窗里键盘弄变形。
> ② **「应用都没转它也反转」修好**：3.0.5–3.1.0 的 `readOrientation()` 用 `UIDevice` 物理方向兜底，只要手机斜过来（哪怕前台 App 锁竖屏、系统根本没转）就跟着转。3.2.0 **彻底去掉 UIDevice 物理方向**：只看宿主窗口坐标系屏幕尺寸（`physScreen()` 是否已是 844×390）、`UIApplication.activeInterfaceOrientation`、前台 App 场景方向；窗口坐标系是竖屏时，只有系统界面或前台 App 明确已经横屏（3/4）才旋转 stage，手机单纯物理倾斜保持竖屏不动。日志改为 `orientation sources: coord WxH, ui X, front Y`。
> ③ **侧边小白条更好滑出来**：可见白色胶囊 **10×58pt**，外层透明触摸区扩大到 **26×86pt** 并贴住屏幕边缘（上下各多留 14pt 好按），往屏幕里滑 **12pt**（且比上下偏移更明显）就展开应用面板（原来 24pt）。
> ④ **小窗打开应用后更多地方能点到**：四边缩放热区从 24pt 收窄到 **14pt**（不再挡住返回键等边缘控件）；白边平时 **4pt**、按住加粗到 **9pt**；方向层点击手势 `cancelsTouchesInView = false` 且 `delaysTouchesBegan/Ended = false`（菜单没展开时不延迟、不取消 App 的点击）；顶部三点热区 **72×32pt**。
> ⑤ **三点长按 0.3 秒就能移动**：`UILongPressGestureRecognizer` 的 `minimumPressDuration` 0.16→**0.3**、`allowableMovement` 12→**40**，按住三个点 0.3 秒即可拖动窗口。
> **3.1.0 修复版**：**横一下出现黑色大块 + 切 App / 滑任务卡片小窗黑一下 + 缩放更好按 + 固定一个源链接** ——
> ① **系统旋转时先暂停整套悬浮层，不再和系统旋转动画抢窗口**。以前每 0.25s 检测到方向/窗口尺寸变化就立刻 `normalizeHost` + 旋转 `stage` + 重排小窗，正好撞上 SpringBoard 的旋转动画（0.4~0.5s），系统把我们那个全屏透明宿主窗口的快照渲染成一整块黑色并卡在动画中间（截图里的黑色大菱形）。现在检测到窗口场景尺寸从 `390x844` 变 `844x390`（或反过来）、或系统界面方向变化时：**先把宿主窗口藏起来、整套重排暂停 900ms**，等系统转完再一次性重排并显示；纯物理方向变化（锁竖屏 App，系统没转）只需方向读数稳定 300ms 后直接旋转 stage。另外宿主窗口强制 `opaque = NO` + layer 透明，旋转快照里不再发黑。
> ② **去掉小窗整体的阴影 / `shadowPath`**：`layoutWindow()` 原先把 `UIBezierPath` 的 `CGPath` 跨桥传给 `layer.setShadowPath_`，异常时会画出一块巨大的黑色多边形；现在不设整窗阴影（保留白色圆角卡片 + 白边）。
> ③ **去掉全局无差别 deactivation 拦截**：`setDeactivationReasons:` hook 以前在取不到场景标识时把所有场景的 deactivation 都改成 0，旋转 / 切 App 时会把前台 App 和系统界面一起弄黑；现在只拦明确带托管 App bundle 标识的那一个场景，其余放行。
> ④ **切 App / 滑任务卡片 / 场景被系统暂停时用最近一帧正常画面盖住小窗**：小窗内容区加了一层 `shield`，每 0.8s 给小窗正常画面留一张快照；当 `FBScene` 被切后台、激活状态组件要丢前台、或前台 App 变化时立刻把这张快照盖到内容上（没截到就是白底卡片），等场景恢复再拿掉；不再每秒无脑推 `updateSettings`（减少场景设置抖动）。
> ⑤ **缩放更好按**：四边缩放热区从 16pt 加宽到 **24pt**，白边平时 **3.5pt**、按住加粗到 **8pt**（松手恢复），热区仍然覆盖整个窗口四边，不挡中间三个点和内容点击。
> ⑥ **以后只用一个固定源链接**（见下方「源地址」），后续更新/加新插件都只改这个源里的内容，**不用再删源换地址**。
> **3.0.9 修复版**：**界面被拉变形 + 输入法（键盘）要显示在小窗里** —— ① **内容始终按窗口宽度等比缩放**。3.0.7 起为了宽高解耦，内容视图用的是 `[scaleX, 0, 0, scaleY]` 各自铺满窗口：窗口一对宽高比和 App 本身不一样（比如横屏小窗里放竖屏 App、或者手动拖过白边），文字和图标就被横向 / 纵向摊开（截图里整页界面被横着拉宽 2 倍）。现在 `layoutWindow()` 里内容统一用 `scale = 宽 / dispW`（counter 旋转画面同样只用一个 scale）：**窗口比内容高时上下留空，比内容矮时上下居中裁掉**，App 界面永远保持原始比例。② **输入法（键盘）显示在小窗里**。小窗里的 App 输入时，系统键盘（SpringBoard 的 `UIInputSetHostView`）原来整条铺在屏幕底部、在小窗外面；现在 hook 它的 `layoutSubviews`，每次键盘弹出 / 换高度 / 收起，都把键盘宿主视图按**小窗宽度等比缩放**（`s = (小窗宽 − 6) / 键盘宽`，不改 bounds 只改 transform / center），水平居中、底边贴在小窗底部内侧 3pt；小窗移动、拖白边改大小、横竖屏（stage 旋转 ±90° 时把窗口矩形换算到屏幕坐标）都会实时跟着重贴；键盘高度为 0（已收起）时不缩放，关窗 / 关插件 / 迷你时恢复原尺寸并贴回屏幕底部。
> **3.0.8 修复版**：**为什么横屏调完大小后小窗自动收起来了** —— ① **拖白边缩放的极限判定改为以「按住瞬间的窗口尺寸」为基准**。横屏里放竖屏 App 时默认窗口被屏幕高度收窄成 **173.7×355**：宽度比横屏最小宽（287pt）还窄、高度正好顶到横屏最大高（355pt）。原来 `resizeMove()` 拿这个 173.7 去和常规下限 287 比，按住白边只要一拖（哪怕 1pt）`raw` 就 ≤ 287−16 → 判为「越过最小极限」，**松手就自动变成迷你小窗（收起来）**；拖动过程中宽度还会从 173.7 直接跳到 287。现在 `lo = min(常规下限, 起点尺寸)`、`hi = max(常规上限, 起点尺寸)`：起点永远不算越界，只有相对起点再拉开 16pt 才算越过极限（挂起 / 全屏），拖动宽度也从当前值连续变化。② **自动收窄的尺寸不再写回 `rel`**：横屏里这个收窄窗口（宽度比例 0.206）原来会在转屏 / 恢复时被当成用户选的大小存下来，转回竖屏就缩成 132.6 宽；现在 `fitNarrow` 形态保存 `rel` 时保留原来的宽度比例（默认 0.56），回竖屏恢复 218.4 宽。③ **内容横竖形态切换时保持已调好的实际像素大小**：横屏里打开支持横屏的 App，它过一会儿接受横屏请求、内容从竖屏缓冲变成横屏缓冲时，原来会按旧 `hr` 和新宽高比重新换算，把刚调好的窗口高度缩掉（如 300×350 变 300×79）；现在 `resyncRelToFrame()` 先按当前实际像素重算 `rel` 再重排。
> **3.0.7 修复版**：① **缩放改成宽高解耦（不再上下左右一起放大）**——3.0.6 以窗口中心等比缩放，拖任何一条边都会让宽高同时变化、四条边一起动。3.0.7 起：**拖左 / 右边白边只改宽度**，左右两边以中心为基准同时对称变大变小，**高度与上下边完全不动**；**拖上 / 下边白边只改高度**，上下两边同时对称变大变小，**宽度与左右边完全不动**。内容按新宽 / 高各自缩放铺满窗口（不再强制等比）；自由高度会记住（`rel.hr` 拉伸比例），挂起恢复 / 转屏时保持；最小 / 最大极限与停顿全屏规则不变（竖向按高度判定）。② **菜单展开后点别的地方没回到三个点 —— 改成方向层统一监听点击**：去掉各个子视图各自的透明点击层 / 点击手势（真机上透明遮罩的 touch 命中不稳定），改由 `stage` 上一个 `win.stageTap` 点击手势按坐标统一判定——**点中关闭 / 放大 / 缩小某个按钮就执行；点窗口内容、白边、窗口外空白、桌面任何其它地方都只收起菜单、回到三个小点的样子**；菜单展开时空白处 `hitTest` 也拦到 `stage` 上，不会穿透给桌面。③ **打开别的 App 时小窗黑屏（游戏）加固**：`FBScene updateSettings:` 不再只靠 `isEqual_` 认场景，改为同时按场景标识（含 bundle）匹配；`UIMutableApplicationSceneSettings setDeactivationReasons:` 取不到场景标识时也直接挡掉（照 MilkyWay 兜底）；`_UISceneHostingActivationStateHostComponent setForeground:` 按 `hostScene` 标识多重匹配；前台 App 一旦切到别的 App，维护循环**立刻**（不等 0.9s 节流）把托管场景重新推回 foreground / 清 occluded / 清 deactivation；`RBSAssertion` 失效后自动重挂；**只支持横屏的 App（横屏游戏）在切回竖屏时不再硬请求它不支持的竖屏方向 1**（保持它自己的横屏方向，避免被拒 / 黑屏）。
> **3.0.6 修复版**：① **小窗四条边（左 / 右 / 上 / 下）都能直接拖拽调大小、不用长按**——按住窗口任意一条白边（16pt 热区贴着白边）立刻进入调整：**白边马上加粗（2.5pt → 6.5pt）作反馈**，拖着就能缩放，**松手白边恢复原粗细**。手势改成 `UILongPressGestureRecognizer`（`minimumPressDuration = 0`，按下即响应），并且**种类直接由手势名区分**（`win.edgeL/R/T/B`）——3.0.5 之前靠 `gesture.view().tag()` 判断方向，这个读数在脚本桥里拿不到，所以拖边一直没反应，这是「左右上下不能调」的根因。② **拖哪条边都以窗口中心为基准对称缩放**：拖左边（或右边）白边 → **左右两边一起变大 / 变小**；拖上边（或下边）白边 → **上下两边一起变大 / 变小**（宽高始终等比）。最小极限挂起成迷你、最大极限松手全屏、最大极限停顿 0.6s 全屏等规则全部保留。③ 3.0.5 的横屏不侧躺、菜单点外部即关、半透明角落单列面板全部保留。
> **3.0.5 修复版**：① **横屏整套界面侧躺 90°（图 1）彻底修好**——根因在 `physScreen()`：iOS 26/27 的 SpringBoard 窗口坐标系本身会随界面方向旋转（横屏时就是 844×390、对用户是正的），3.0.4 还把它当「物理竖屏尺寸」交换宽高，于是逻辑尺寸变回 390×844、stage 又被旋转 +90°，整套界面（小窗 + 竖着的三点指示条）就在横屏画面里侧着。现在屏幕尺寸直接取宿主窗口场景的 `screen.bounds`（横屏就是 844×390），**窗口坐标系已经是横屏时 stage 不再旋转（rot=0）直接原生排版**；只有窗口坐标系仍是竖屏（前台 App 锁竖屏但手机物理横过来了）时才旋转 ±90° 跟随手机。② **三个按钮菜单（关闭/放大/缩小）不再强制二选一**——展开后窗口内盖透明遮罩、屏幕其余地方盖全屏透明点击层，点窗口内外任意非按钮处都会收起菜单，不触发任何操作。③ **选择面板改成半透明角落小列表（图 2）**——面板加半透明深色圆角背景 + 细边框（压在聊天/键盘上也看得清）；**一行一个应用**（24pt 小图标 + 名称、行高 36pt），面板宽仅 152pt（横屏 168pt）；单击打开时贴在小白条那侧的**屏幕角落（上角）**；从侧边直接侧滑时纵向贴在小白条位置方便滑到哪行松手打开；仍然先「最近使用」后「全部应用」、可上下滑动。
> **3.0.4 修复版**：① **横屏整层方向不对（界面停在竖屏、在横屏里侧着）**——3.0.3 把设备方向读数当成唯一优先来源，遇到横屏游戏 / 强制横屏 App（或设备方向读数仍是竖屏 / 平放）时一直判成竖屏，整套悬浮界面和小窗就按竖屏排版，横着看在屏幕里转了 90°。3.0.4 把方向来源合并为三路：**设备物理方向（3/4 直接跟随手机）+ 系统界面方向 + 前台 App 自身场景方向（横屏游戏/强制横屏 App 即使设备读数竖屏也跟着横过来）**；平放/未知仍保持当前方向；每次方向变化都会把三路读数打进日志（`orientation sources: dev …, ui …, front …`）。② **选择面板改成透明、紧凑、靠边**：去掉深色卡片和压暗遮罩，背景完全透明；面板收窄为 3 列并贴在小白条所在一侧的屏幕边缘；**最上面先显示「最近使用」**（自动记住最近打开的 8 个 App 并持久化），下面是「全部应用」，可上下滑动。③ 其余 3.0.3 的横屏 counter 旋转、防黑屏 hook / RBS、vivo 小窗交互全部保留。
> **3.0.3 修复版**：① **手机横屏后界面不再消失**——修掉了两个根因：方向角表和 SpringBoard 写反了（3 应为 **+90°**、4 应为 **−90°**，3.0.2 写反后整套界面上下颠倒、小白条正好掉进顶部刘海区看不见）；以及把 iPhone App 场景（`interfaceOrientationMode = 100`，竖屏缓冲 + App 自己转内容）的 frame 硬改成横屏尺寸，导致系统不渲染/黑屏。现在按 MilkyWay 的做法：counter 模式场景**缓冲保持竖屏 390×844，只请求 `interfaceOrientation`，画面在小窗里旋转 −90°/+90° 显示**；另外每次巡检都会把被系统改过的宿主窗口（transform/frame/隐藏）自动掰回并重新挂回 stage。② **横屏自动跟随手机并自动重排**：手机物理方向优先（不管前台 App 是否锁竖屏），横过来整套界面和小窗立即按 844×390 重排；平放/未知（方向 0/5）保持当前方向，不会来回翻；只支持竖屏的 App 保持竖屏并收窄放进横屏屏幕里。③ **开小窗后点别的 App 不再时不时黑一下**：除了原有的 `FBScene updateSettings:` 拦截，照 MilkyWay 补齐了 iOS 26/27 的另外两道系统机制——`UIMutableApplicationSceneSettings setDeactivationReasons:` 与 `_UISceneHostingActivationStateHostComponent setForeground:`（渲染开关），再加 `RBSAssertion`（约 900ms 推一次前台、进程防挂起）。详细见下文「3.0.0 → 3.0.3 的变化」。
> **3.0.2 修复版**：① **关掉插件后屏幕又能滑了**——jinsb 关闭开关后所有 hook 都会直接放行，`hitTest` 不再穿透，宿主窗口留着就会吞掉全屏触摸；现在关闭 / 禁用时宿主窗口一并隐藏，重新开启再显示；② **小白条不用长按**——直接往屏幕里侧滑，应用面板跟着手指出现，滑到图标上松手即打开该 App（松在空白处取消）；单击小白条仍可打开可滚动的应用面板；③ **打开别的 App 时小窗不再自动关闭**（删掉了「系统把托管场景拉到前台 / 前台 App 变化就释放小窗」的逻辑，只在用户主动操作时关闭）；④ 小窗外圈加了**白色细边**，顶部指示条恢复成**白底三点**（放大 / 缩小都保留白边）。
> 3.0.1 是 3.0.0 的紧急修复版：全屏方向层 stage 会吞掉空白处触摸，给它加了触摸穿透；选择应用面板改成可滑动的图标网格；单击小白条打开面板。
> 3.0.0 起是**彻底重写**：删掉了 2.0.0 里所有自创规则（左下角「↙」缩放圆钮、四档尺寸吸附、`edgeHang` 开关、图标按钮 ⤢/–/× 等），**只按 vivo OriginOS 官方小窗机制**做；并新增**横屏自动旋转**——手机横过来时整套悬浮界面（小白条、小窗、迷你小窗、选择面板、删除区、提示）跟着转成横屏重排，小窗里的 App 支持横屏也会跟着横过来。
> 面向设备：iPhone 14（iPhone14,7）/ iOS 27.0（24A437），刘海屏 390×844pt，`only: "bar"`。
> 当前版本：**3.3.2**（插件 id：`com.jinsb.floatwin`）。
> 验证状态：脚本语法、压缩版语法、jinsb 源打包产物、模拟 SpringBoard 的逻辑测试（**3.3.2 共 494 项：驻留 SpringBoard 引擎（无 setPref）识别、启动日志 `stay: resident` / `stay: jinsb`、`handleY` 在驻留引擎下只写 `NSUserDefaults`（`fw.handleY`）不碰 `prefs`、`handlePrefRatio()` 从 defaults 读回、`recent` / `miniY` / `miniSide` 往返读写、设置页改 `handleY` 覆盖本地值、其它设置变化不覆盖拖好的位置、jinsb 内引擎 `saveHandlePos` 同时写 defaults + `setPref`、jinsb 内引擎 `recentIds()` 读 defaults、打开 App 记入 `fw.recent`、迷你小窗位置 / 贴边记入 `fw.miniY` / `fw.miniSide`** + **3.3.1 共 482 项：缺类查找 60s 缓存、锁屏 150ms 短缓存、应用列表 30s 过期、遮挡层续期（旧超时不提前收起 / 新超时收起）、面板条目手势名带索引且 `gesture.view()` 为 null 时也能打开对应 App、面板点按后 220ms 内不误触三点菜单 / 220ms 后正常展开、静态面板 → 小白条拖选切换、旋转重建面板后 `lastPhys` 同步 / 0.5s 维护循环不再重建面板、场景失效重挂（旧 VC / 内层 / 视图 invalidate、旧视图移出窗口、旧句柄注销并重新登记）、关窗注销前台句柄、停用清理拖动 / 胶囊 / 删除区 / 旋转过渡标记** + **3.3.0 共 445 项：`UIApplication.sharedApplication` 跨周期缓存、锁屏状态每周期只读一次、屏幕尺寸每周期只读一次、`setHidden` 稳定巡检零重复、拖动只移动位置只改 group frame（≤4 次）/ 改尺寸仍完整重排（≥5 次）、前台场景方向 450ms 节流、ui 已横屏跳过前台场景查询、快照 3.5s 节流 / 4s 后重截 / 低电量模式放宽到 9s、无关场景 `updateSettings` 不查锁屏、托管场景仍被挡回前台、空闲 320ms 内跳过方向巡检 / 320ms 后恢复、锁屏 tick 不读场景设置但仍隐藏浮层、解锁恢复** + **3.2.0 共 424 项：原生 SpringBoard 场景视图（`SBAppSceneView` / `SBAppSceneInnerView` 激活、可见、刷新、参考尺寸 390×844、`setSceneResizesHostedContext:YES`）、场景句柄加入 / 移出 `SBSceneManager` 前台集合、`_addReported/_removeReportedForegroundExternalApplicationSceneHandle:`、`_UISceneEventDeferringExtension` + `_firstResponderTrackingSelectionPath` + `sceneDidActivate:`、关窗 invalidate 场景 VC / 场景视图、键盘焦点 hook（宿主窗口返回 NO、别的窗口放行）、原生场景模式不碰键盘宿主视图、回退 presenter 模式旧键盘缩放仍正常、小白条 10×58 / 触摸区 26×86 / 滑 11pt 不开 13pt 开、四边热区 14pt / 白边 4→9pt、三点长按 0.3s / 40pt、方向层点击不取消不延迟触摸、物理倾斜而 App 未转保持竖屏、ui/front 明确横屏仍旋转 stage、方向来源日志 `coord WxH, ui X, front Y`** + **3.1.0 404 项：系统旋转 → 宿主窗口先隐藏、过渡期间不重排、900ms 后恢复并一次性排成 844×390、旋转日志、宿主窗口 opaque=false、整窗无 shadow / shadowPath、托管场景切后台触发 shield 并在下一拍显示快照、白底遮挡层覆盖整个窗口、热区 24pt / 白边 3.5pt、未知设置对象 deactivation 放行、不再每秒无脑推 settings** + **3.0.9 内容等比缩放不变形（300×360 非等比窗口内容 scaleX = scaleY = 300/390、居中裁剪、横屏 counter 同样等比）、键盘放进小窗（390×291 键盘缩到小窗宽 −6 贴窗口底、随窗口移动 / 改宽重算、横屏 stage 旋转 +90° 时按屏幕坐标 [140,100,200,300] 定位、键盘高度 0 不缩放、关窗恢复 scale=1 与屏幕底部位置）** + **3.0.8 横屏窄窗口拖白边不再被判越界（173.7 宽连续拖到 193.7 / 350，松手仍是小窗）、高度顶满 355 再下拉 5pt 不误全屏、下拉 10pt 仍能正常全屏、自动收窄不写坏 rel.wr（保留 0.56）、横屏→竖屏恢复默认 218.4 宽、内容横竖形态切换保持 300×350 不缩成 300×79** + **3.0.7 左右拖只改宽（左右对称、上下不动）、上下拖只改高（上下对称、左右不动）、内容按宽高各自缩放铺满、自由高度通过 rel.hr 记住、竖向最小/最大与松手全屏/停顿全屏、按下白边加粗 6.5pt / 松手恢复 2.5pt、点菜单按钮执行 / 点其它任何地方回到三个点（含菜单展开时空白 hitTest 落到 stage）、FBScene 按标识匹配、无标识 deact 兜底、hostScene 标识匹配、RBS 失效重挂、只支持横屏 App 不请求竖屏 1** + vivo 机制全流程 + 方向角表 + **窗口坐标系已随系统横屏（844×390）时 stage 不旋转、原生横屏排版、counter 场景缓冲保持 390×844 只旋转内容** + 窗口坐标系仍竖屏时物理横屏旋转 stage ±90° + 场景 frame 切换 / 仅竖屏 App 按方向掩码不请求 + 方向来源日志 + 宿主被旋转/挪动/隐藏后自动修复 + `RBSAssertion` 获取/失效 + `setDeactivationReasons:`/`setForeground:` 拦截 + keep-alive + **三个按钮菜单点窗口内/窗口外均收起且不触发动作** + **半透明深色角落单列小面板（一行一个应用、24pt 图标、36pt 行高、152/168pt 宽、单击贴角 / 侧滑跟小白条）** + 最近使用分区 + 触摸穿透 + 直接侧滑拖选 + 打开别的 App 不关小窗 + 关掉插件隐藏宿主窗口）全部通过；**尚未真机验证**（横屏视觉方向、RBS/保活副作用需真机确认），第一次装请先备份手机。

## 交互（3.3.2 · 对照 vivo 官方小窗机制）

| 操作 | 效果（vivo 机制） |
|---|---|
| 屏幕侧边的**白色小白条**（默认贴右，可见胶囊 10×58pt，外层透明触摸区 26×86pt 贴边，3.2.0） | 上下拖动移动位置，位置会记住 |
| **按住小白条直接往屏幕里侧滑**（不用长按，往里滑 ≥12pt 面板就出现，3.2.0） | **vivo 侧边栏方式**：应用面板跟着手指出现（变暗、不滚动），继续滑到某个图标上会高亮；**松手即打开该 App 的小窗**；松在空白处取消并收起面板 |
| **单击小白条** | 打开可滚动的应用面板（网格，竖屏 4 列 / 横屏 5 列），点图标打开小窗，点面板外空白或 × 关闭 |
| 侧滑选择时手指接近网格上下边缘 | 网格自动滚动，方便选到下面的 App |
| 屏幕空白处（没有小白条/小窗/面板的地方） | **触摸穿透**，照常点桌面和下面的 App |
| 小窗**内容铺满圆角窗口**（白底、22pt 圆角），**四周一圈 4pt 白色细边**（放大 / 缩小都保留），顶部状态栏区域裁掉 | 真实运行中的 App 画面，无标题栏；可点、可滑、可打字；**按住白边时白边会加粗到 9pt 提示，松手恢复 4pt**（3.2.0）；**四边缩放热区 14pt**（3.2.0，不再挡住返回键等边缘控件）；**方向层点击手势不取消、不延迟触摸**（3.2.0）；**内容始终按窗口宽度等比缩放，窗口被拖成非等比也不会把界面拉变形；窗口比内容高时上下留空、比内容矮时上下居中裁掉**（3.0.9） |
| 在小窗里**点输入框打字** | **输入法（键盘）真正显示在小窗里（3.2.0）**：改用 SpringBoard 原生场景视图承载 App + 场景句柄加入前台列表 + 事件延迟扩展 + 键盘焦点保护，InputUI 键盘作为场景的一部分画在小窗内容里（同 MilkyWay 原理）；拿不到场景视图时回退 3.0.9 的键盘等比缩放贴窗口底部方案 |
| 小窗**顶部正中三个小点**（40×18pt **白底胶囊**、深色三点） | **点一下**展开三个白底胶囊按钮：**关闭**（红字）/ **放大** / **缩小**；再点小点或点窗口内容收起 |
| **按住三个点（0.3 秒）拖动** | 自由移动小窗（限制在安全区）；3.2.0 起长按 0.3 秒即可移动、允许 40pt 抖动 |
| 拖到**底部**（靠近底部 190pt 内出现红色「松手关闭小窗」条，进入底部 90pt 内变亮）松手 | **关闭**小窗，App 回后台 |
| 拖到**屏幕左 / 右边缘**松手 | **侧边挂起**：收成迷你小窗吸在那一边（恒开，没有开关） |
| **迷你小窗**（54pt 白圆 + App 图标，贴边） | **单击 → 放大恢复**原大小小窗；**双击 → 全屏打开 App**；按住可拖动、松手自动吸到最近的左右边，位置会记住 |
| 按住小窗**任意一条白边**（左 / 右 / 上 / 下，不用长按，热区 24pt）拖动 | 白边立刻变粗（8pt）作反馈，松手恢复（3.5pt）；**宽高解耦**：拖左 / 右边 → **只改宽度，左右两边对称变大变小，上下不动**；拖上 / 下边 → **只改高度，上下两边对称变大变小，左右不动**；极限以按住瞬间的尺寸为基准——横屏里较窄的默认窗口拖动**不会一松手就变迷你小窗**（3.0.8 / 3.1.0） |
| 缩到**最小极限**（34% 屏宽）后继续往里拉超过 16pt 松手 | 变成**迷你小窗**（挂起；恢复时回到缩放前的位置与大小） |
| 放到**最大极限**（93% 屏宽，且不超过可用宽度）后继续往外拉超过 16pt 松手 | **全屏**打开 App（释放小窗） |
| 放到最大极限后**继续外拉并停顿约 0.6s**（vivo 独有） | 不用松手，直接**全屏** |
| 顶部「关闭」按钮 | 关闭小窗，App 回后台 |
| 顶部「放大」按钮 | 全屏打开 App（释放小窗） |
| 顶部「缩小」按钮 | 收成迷你小窗（贴边） |
| 面板 / 小窗之外的空白点一下 | 收起按钮 / 关闭面板 |
| 在桌面 / 别的 App 里打开另一个 App | **小窗保持不动、不会自动关闭**（3.0.2），且持续被推回前台、不黑屏（3.0.3；3.0.7 加固场景标识匹配 / 无标识兜底 / 切换立刻推回前台 / RBS 自动重挂 / 横屏专用 App 不硬请求竖屏） |
| 单击小白条打开选择面板 | **半透明深色背景、一行一个应用、小巧贴屏幕角落**，**先「最近使用」后「全部应用」**，可上下滑动（3.0.5） |
| 点三个小点展开「关闭 / 放大 / 缩小」 | **点任意非按钮处（窗口内容 / 白边 / 窗口外空白 / 桌面）只收起菜单、回到三个小点的样子**，不必强行选一个；点按钮才执行（3.0.7 方向层统一点击判定） |
| 关掉 jinsb 里的插件总开关 | 清理全部悬浮 UI **并隐藏宿主窗口**，桌面和 App 照常滑动（3.0.2 修复） |

小窗是真实运行中的 App 场景（3.2.0 起用 SpringBoard 自己的场景视图 `SBSceneHandle.newSceneViewController` 承载，键盘等外部场景一起显示；拿不到时回退 `uiPresentationManager` presenter），不是截图；默认把键盘焦点锁定给小窗 App（设置里可关）。

## 3.0.0 → 3.3.2 的变化

**3.3.2 关闭 jinsb 后继续运行（两种引擎兼容，不改交互）：**
- **驻留引擎差异**：「关闭 jinsb 后继续运行」下脚本跑在 SpringBoard 的独立 JS 引擎（jinsb 的 `resident.js`）里，**没有 `setPref`**（只有只读 `pref`）；jinsb 内引擎的 `setPref` 只认设置列表（`package.json` 的 `prefs`）里的 key，`recent / miniY / miniSide` 一直被拒绝。3.3.2 新增 `storeGet / storeSet`：通过 `NSUserDefaults.standardUserDefaults` 的 `fw.<key>` 保存（驻留模式写 SpringBoard 的 defaults，jinsb 内模式写 jinsb 的 defaults；读不到再回退 `pref()` / 默认值）。
- **改动的值**：`handleY`（小白条位置；jinsb 内引擎仍同步 `setPref`，设置页滑杆联动）、`recent`（最近应用）、`miniY` / `miniSide`（迷你小窗位置 / 贴边）。
- **设置同步**：`syncHandleSetting()` 记录设置页 `handleY` 的基值，只有滑杆值真的变化时才覆盖本地值（改别的设置不会把拖好的小白条位置冲掉）；启动日志带引擎标记 `(stay: resident)` / `(stay: jinsb)`。
- **源地址**：版本标签地址，当前 3.3.2：`https://cdn.jsdelivr.net/gh/yifan147/ZZ@floatwin-3.3.2/jinsb/floatwin.json`。

**3.3.1 自检修复（逻辑漏洞 + 流程优化，不改交互）：**
- **场景生命周期**：新增 `detachSceneView()`（`attachScene()` 开头与 `teardownWindow()` 共用）：`unregisterSceneForeground()`（移出前台集合）→ 旧原生 `sceneInner` / `sceneVC` / `pview` invalidate → `removeView(pview)` → 清 `presenter / sceneVC / sceneInner / sceneHandle / sceneMgr / deferComp / _svRef`；`attachScene()` 复用同一次 `sceneHandleInfo()` 结果给 `createNativeSceneView()` 与 `registerSceneForeground()`；`sceneManagers()` 列表缓存。
- **维护循环**：`maintainWindow()` 记录 `kept = keepSceneActive(...)` 与 `pushed = pushForeground(...)`，任一改写过设置时 `refreshSceneMetrics(w, null)` 重新读 settings；`checkOrientation()` 完整重排后 `lastPhys = physScreen()`；`every(0.5)` 的物理尺寸分支改为调用 `checkOrientation()` 后检查 `rotHoldUntil`，不再重复做面板重建 / 窗口重排。
- **选择面板**：`fillPickerGrid()` 每个 cell 用手势名 `fw.pick.item.<idx>`，`pickerGesture()` 解析索引（旧名回退 `g.view().tag()`）；`pickerGesture()` 点按（blank / close / item）记 `lastPickerTapAt`，`stageTap()` 220ms 内直接返回；`openPicker()` 在已有静态面板且 `interactive` 请求时 `closePicker()` 后重建；`overlay / dismiss / panel` 创建全部 `safe` + 判空。
- **防黑屏**：`showShield()` 显示中再次请求按 `shieldSeq` 续期（token 带序号，旧超时失效；<60ms 内重复合并）；锁屏分支隐藏提示条。
- **状态清理**：`disableAll()` 额外清 `handleDrag / handlePill / delShown / rotHidHost / rotHoldUntil`；`ensureHandle()` 关闭小白条时清 `handlePill / handleDrag`；`every(0.5)` 在 `!handleView` 时 `ensureHandle()` 自愈；`onPrefs` 迷你模式 `layoutMini()`。
- **缓存 / 节能**：`C()` 缓存失败 60s（`clsMissAt`）；`isLockScreen()` 150ms 短缓存（`lockAt/lockVal/lockKnown`）；`frontAppBundle()` 150ms 短缓存（`frontAt/frontVal/frontKnown`，`openWindow()` 打开前清缓存强制读最新）；`allApps()` 30s 过期（`appsAt`）；`iconFor()` 失败不写缓存；`applySceneOrientation()` 的 `pendingAsk` 窗口随 `reqTries` 4s → 最长 16s 退避，`curO === want` 时清零。
- **源地址**：从 3.3.1 起改用版本标签地址 `https://cdn.jsdelivr.net/gh/yifan147/ZZ@floatwin-3.3.1/jinsb/floatwin.json`（分支别名 `@floatwin` 的解析缓存约 12 小时，本次发布时四个节点仍停在 3.3.0；同一文件走标签路径四个节点立刻都是 3.3.1 且脚本逐字节一致，详见下方「固定源地址」）。

**3.3.0 优化（低占用 / 高流畅 / 稳定 / 省电，不改交互）：**
- **缓存层**：`C()`（类对象）与 `shared()`（系统单例）缓存结果；新增 `tickCached()` / `beginTick()` / `endTick()`：两个巡检定时器各自在回调开始建一个 `tickCache`、`finally` 里清掉，同一周期内的 `physScreen()` / `uiInterfaceOrientation()` / `frontAppBundle()` / `isLockScreen()` 只跨桥读一次（回调外不缓存，直接调用仍然是实时读数）；`baseInsets()` 按 `orientation.iface|rot|w x h` 缓存。
- **方向读取**：`frontSceneOrientation()` 450ms 节流（`FR_ORIENT_TTL`）；`readOrientation()` 在 `ui === 3 || 4` 时不再查前台场景（日志显示 `front -`）。
- **快照省电**：`refreshSnap()` 间隔 `SNAP_GAP_MS = 3500`；新增 `lowPower()`（5s 缓存 `NSProcessInfo.isLowPowerModeEnabled` / `thermalState >= 2`）时用 `SNAP_GAP_LOWPOWER_MS = 9000`。
- **流畅**：`layoutWindow()` 新增布局指纹 `layKey`（宽高 / dispW/H / sceneSize / rot / crop），指纹没变只 `setFrame(w.group)` + `kbReposition()` 后直接返回，拖动窗口不再重设所有子视图 frame；`setSceneViewFrames()` 按 `pview / sz` 去重；`showDelZone()` 只在第一次显示时 `bringSubviewToFront_`；`setHidden()` 用 `hiddenSeen` Map 去重；`setHostVisible()` 用 `hostShown` 标志去重。
- **巡检与锁屏**：`every(0.25)` 在空闲（无窗口 / 无面板 / 无拖拽 / 非旋转过渡）且距上次不足 320ms 时直接返回；`checkOrientation()` 的 `normalizeHost + ensureStageAttached` 节流 300ms（`force` 时立即执行）；`every(0.5)` 先查锁屏，锁屏时只隐藏 / 收起 / 关菜单然后返回，不做 `ensureHost`、`ensureStageAttached`、方向重排、`maintainWindow`。
- **稳定性**：`maintainWindow()` 加 `inMaintain` 防重入；场景 `settings` 只取一次共用给 `keepSceneActive` / `refreshSceneMetrics`（方向重试分支在 `applySceneOrientation` 后重新读取）；`acquireAssertion()` 的 `isValid` 约 1 秒一次；`sceneHook` 先 `scene === w.scene` 对象比较再查标识、匹配后才查锁屏；`settingsIdentifier()` 整个探测过程只包一层 `safe`；`requestShield()` 已有待处理请求就不再排回调；所有时间差判断加 `dt >= 0` 防止时钟回跳导致节流永久卡住；`teardownWindow()` 移除快照并清空 `hiddenSeen`，`disableAll()` 清空 `hiddenSeen` 与 `tickCache`。
- **固定源链接不变**：`https://cdn.jsdelivr.net/gh/yifan147/ZZ@floatwin/jinsb/floatwin.json`。

**3.2.0 修复（键盘进小窗 + 应用没转不误转 + 小白条更好滑 + 更好点 + 三点 0.3 秒可移动）：**
- **原生场景视图（键盘进小窗）**：`createNativeSceneView()` 通过 `SBSceneManager.existingSceneHandleForScene:` 拿场景句柄 → `newSceneViewController` → `vc.view`（`SBAppSceneView`）/ `vc._sceneView`（`SBAppSceneInnerView`）；设置参考尺寸、`setSceneResizesHostedContext:YES`、`setActive/setVisible`、`setOcclusionState:0`、`_updateReferenceSize:andOrientation:`、`setDisplayMode:4`、`_refresh`。`addHandleToSets()` / `removeHandleFromSets()` 把句柄加入 / 移出 `externalApplicationSceneHandles` / `externalForegroundApplicationSceneHandles`（含下划线 ivar 键）并调 `_addReported/_removeReportedForegroundExternalApplicationSceneHandle:`；`attachEventDeferring()` 给场景 `addExtension:_UISceneEventDeferringExtension`、`componentForExtension:ofClass:`、`setValue:forKey:@"_firstResponderTrackingSelectionPath"`（宿主窗口上的 `UIViewController`）、`sceneDidActivate:`；新增 `isOwnHostWindow()` 与两个键盘焦点 hook（`SBKeyboardFocusCoordinator -shouldAllowInteractionTrackingKeyboardFocusUpdateForWindow:`、`SpringBoard -_systemShellAllowsInteractionTrackingKeyboardFocusUpdateForWindow:`）；`teardownWindow()` 关窗时 `invalidate` 场景视图 / VC 并移除句柄。`attachScene()` 失败时回退 presenter，日志分别打印 `native scene view attached for ...` / `scene handle foreground registered for ...` / `presenter attached for ...` / `no scene handle for ...`。原生场景模式下 `kbHostHook` / `kbReposition` 跳过旧键盘缩放。
- **方向只跟真实系统旋转**：`readOrientation()` 删除 UIDevice 物理方向；`coordLand`（宿主窗口坐标系 844×390）时取系统界面方向 3/4 → 前台场景方向 3/4 → 沿用当前横屏侧；坐标系竖屏时，系统界面或前台场景任一明确为 3/4 才旋转 stage，否则保持竖屏。`infoFor()` / `checkOrientation()` 同步调整；日志改为 `orientation sources: coord WxH, ui X, front Y`。
- **小白条**：`HANDLE_W/H=10/58`、`HANDLE_HIT_W/H=26/86`、`HANDLE_PULL=12`；`ensureHandle()` 改成外层透明触摸区 `handleView` + 内层可见胶囊 `handlePill`（不拦截触摸）；`layoutHandle()` 按胶囊居中排触摸区。
- **更好点**：`EDGE` 24→14、`RIM_W` 3.5→4、`RIM_W_ACTIVE` 8→9、`NAV_W/H=72/32`、`NAV_TOP=2`；`stageTap` 手势设 `cancelsTouchesInView=false`、`delaysTouchesBegan/Ended=false`；`win.nav.drag` 长按 0.3s、40pt。
- **固定源链接不变**：`https://cdn.jsdelivr.net/gh/yifan147/ZZ@floatwin/jinsb/floatwin.json`。

**3.1.0 修复（横屏黑色大块 + 切 App 小窗黑一下 + 缩放更好按 + 固定源链接）：**
- **旋转黑块根因**：SpringBoard 旋转时窗口场景整体旋转，`every(0.25)` 的方向巡检在动画中途就改 `host.frame/transform`、旋 `stage`、重排窗口，和系统旋转动画打架；同时宿主窗口未显式 `opaque = NO`，系统旋转快照把它当成不透明窗口画成整块黑色。**改法**：`checkOrientation()` 发现窗口场景尺寸变化（`390x844 ↔ 844x390`）或系统界面方向变化 → **隐藏宿主窗口 + `rotHoldUntil = now + 900ms` 暂停重排**；`normalizeHost()` / `maintainWindow()` / 窗口布局 / 键盘重贴 / `every(0.5)` 巡检在过渡期内全部跳过（`every(0.5)` 也不会把临时隐藏的窗口提前显示）；过渡结束一次性 `normalizeHost → applySceneOrientation → refreshSceneMetrics → layoutWindow → 显示宿主窗口`。锁竖屏 App 的纯物理横屏没有系统旋转动画，只需 300ms 方向稳定判定后直接旋转 stage。
- **去掉整窗阴影 / shadowPath**：`createWindow()` 不再给 `group` 设阴影，`layoutWindow()` 不再调用 `setShadowPath_`（跨桥 CGPath 异常会画出黑色大块）；宿主窗口显式 `setOpaque_(NO)` + layer 透明。
- **deactivation 兜底收紧**：`UIMutableApplicationSceneSettings setDeactivationReasons:` 只在标识明确包含托管 App bundle 时挡回 0，取不到标识时原样放行（之前全局挡 0 会连带弄黑前台 App / 系统界面）。
- **切 App / 滑任务卡片防黑**：新增 `sceneHealthy()` / `refreshSnap()` / `showShield()` / `hideShield()` / `requestShield()`；小窗 `clip` 里加 `shield` 遮挡层（在 App 画面之上，默认隐藏），每 0.8s 正常时截一张小窗快照；`FBScene updateSettings:` 拦截后台、`ActivationState setForeground:NO` 拦截、`keepSceneActive`、前台 App 切换时通过 `after(0)` 把快照盖出来，0.85s 后或场景恢复后撤掉。`maintainWindow()` 去掉每秒无脑 `pushForeground`，只在场景不健康或前台 App 变化时推。
- **缩放热区**：`EDGE` 16→24、`RIM_W` 2.5→3.5、`RIM_W_ACTIVE` 6.5→8；白边视觉更明显，四周 24pt 内按住即拖。
- **固定源地址**：`https://cdn.jsdelivr.net/gh/yifan147/ZZ@floatwin/jinsb/floatwin.json`（指向仓库 `floatwin` 分支，发版时更新该分支并清一次缓存），jinsb 里这一个源一直不用换；`repo.json` 的 `packages` 数组以后可以继续加别的插件。

**3.0.9 修复（界面拉变形 + 输入法显示在小窗里）：**
- **界面变形根因**：3.0.7 起 `layoutWindow()` 把内容视图 `box` 的 transform 写成 `[scaleX, 0, 0, scaleY]`（`scaleX = 宽 / dispW`、`scaleY = 高 / dispH`），两个方向分别拉伸铺满窗口；窗口宽高比一和 App 不同（横屏里放竖屏 App、或拖过白边把窗口拖成非等比），字和图标就被横向摊开。**改法**：统一 `scale = 宽 / dispW`（counter 旋转画面 `[0, ±scale, ∓scale, 0]`），内容等比缩放到窗口宽、垂直居中，窗口比内容高时上下留空、比内容矮时上下居中裁掉；默认等比窗口（宽高比 = 内容宽高比）与之前完全一样。
- **输入法**：新增 `logicalPointToPhys()` / `physWindowRect()`（小窗逻辑坐标 → 宿主窗口屏幕坐标，处理 stage 旋转 ±90°）、`kbMetricsOf()`（读键盘宿主视图尺寸；宿主铺满整屏时取里面最高的子视图）、`kbReposition()`（`s = (小窗宽 − 6) / 键盘宽`，只设 `transform` 与 `center`，键盘水平居中、底边贴小窗底部内侧 3pt；参数没变不重复设置，换了键盘视图实例会强制重设）、`kbRestore()`（恢复 `transform = identity` 并把键盘贴回屏幕底部正中）。
- **触发点**：`safe("kbHostHook")` hook `UIInputSetHostView -layoutSubviews`（键盘每次弹出 / 变高度 / 换 emoji 面板 / 收起）；`layoutWindow()` 末尾（小窗移动、缩放、转屏后重贴）；`maintainWindow()` 巡检；`teardownWindow()` 与 `disableAll()` 时 `kbRestore()`。搜索 `keyboard host hook ready` / `keyboard placed in window ...` / `keyboard restored` 可确认是否生效。

**3.0.8 修复（横屏调完大小小窗自动收起来）：**
- **根因**：`resizeMove()` 的极限范围直接用 `widthLimits().min`（横屏 287pt）/ `heightLimits().max`（横屏 355pt），而「横屏 + 竖屏 App」的默认窗口被屏幕高度收窄成 **173.7×355**（宽 < 最小宽、高 = 最大高）。按住白边一拖，`raw` 立刻落进 `minL − 16` 以下（或 `maxL + 16` 以上）→ 松手 `resizeEnd()` 走 `over === "mini"` → `minimizeWindow()`，窗口自动挂起成迷你小窗；拖动时宽度还会突然跳到 287。
- **改法**：`resizeStart()` 记录按住瞬间的尺寸 `base`；`resizeMove()` 用 `lo = Math.min(最小极限, base)`、`hi = Math.max(最大极限, base)` 作为本次拖动的极限与显示夹取范围：起点永远不越界，只有相对起点再往外 / 往里拉超 16pt 才判 `over=full / mini`；最大极限停顿判定也跟着 `hi` 算。宽度 / 高度从当前值连续变化，不再跳。
- **自动收窄不再写坏比例**：`layoutWindow()` / `frameFromRel()` 在默认等比窗口因高度放不下被收窄时标记 `w.fitNarrow = true`；`saveRel()` 遇到该标记时保留原 `rel.wr / rel.hr`（新窗口默认 0.56 / 1），不把收窄后的 0.206 写回；`resizeStart()` 清掉标记（用户手动调过就按实际保存）。这样横屏→竖屏能恢复默认 218.4 宽，而不是缩成 132.6。
- **内容形态切换保持像素大小**：新增 `resyncRelToFrame(w)`，在 `refreshSceneMetrics()` 发生变化（App 自己切了方向 / 缓冲尺寸变了）且窗口不是自动收窄形态时，按当前 `frame` 实际像素重算 `rel`，再 `frameFromRel()` 重排 —— 刚调好的 300×350 不会因内容从竖屏缓冲转横屏缓冲被算成 300×79。
- `frameFromRel()` 的 `custom`（手动拉伸）判定容差从 0.001 放宽到 0.02，避免自动收窄的舍入误差被当成手动拉伸。
- 3.0.7 的全部内容保留：宽高解耦缩放、方向层统一点击菜单、打开别的 App 黑屏加固。

**3.0.7 修复（宽高解耦缩放 + 菜单点任意非按钮处回到三个点 + 打开别的 App 黑屏加固）：**
- **缩放宽高解耦**：`resizeMove()` 不再按宽高比联动。拖左 / 右边：`raw = 原宽 ± 2 × dx`，只改宽度，中心 x 不变（左右两边各扩 dx）、y 与原高度不变；拖上 / 下边：`raw = 原高 ± 2 × dy`，只改高度，中心 y 不变（上下两边各扩 dy）、x 与原宽度不变。高度上下限 `heightLimits()`：最小 `max(120, 屏幕短边 × 0.34)`（竖屏 132.6pt），最大为安全区可用高度（竖屏 755pt）；宽度上下限沿用（竖屏 132.6 ~ 362.7pt）。竖向越过最小 / 最大极限 16pt 松手 → 迷你 / 全屏，最大极限外拉停顿 0.6s → 全屏，判定按高度 `raw` 计算。
- **内容按新尺寸各自铺满**：`layoutWindow()` 的 `frame[3] > 0` 表示显式高度；内容视图 transform 由「统一 scale」改为 `[scaleX, 0, 0, scaleY]`（counter 旋转画面为 `[0, scaleY, -scaleX, 0]` / `[0, -scaleY, scaleX, 0]`），`scaleX = 宽 / dispW`、`scaleY = 高 / dispH`；因此拖宽只横向拉伸、拖高只纵向拉伸。`saveRel()` 新增 `hr = 高 / 按内容比例的自然高`（默认 1，表示用户手动拉伸比例），`frameFromRel()` 按 `自然高 × hr` 还原并保持默认窗口在转屏时按屏内高度收窄（如横屏里放竖屏 App）。
- **菜单改为方向层统一点击**：删掉 `clip` / `navCover` / `navBlank` / 三个按钮 / 三个小点各自的 `UITapGestureRecognizer`，只在 `stage` 上保留一个 `win.stageTap`（`cancelsTouchesInView = false`，不影响 App 内点击）。`stageTap()` 在菜单展开时按坐标判定：命中「关闭 / 放大 / 缩小」矩形就执行对应动作；其它任何点（窗口内容、白边、窗口外、桌面）都只 `closeNav()` 回到三个小点；菜单未展开时只有点在顶部三个小点区域才展开（并避开小白条 / 选择面板）。`hitTest` hook 在菜单展开时把 stage / 宿主窗口的空白命中返回到 `stage`，保证点空白也落到 `win.stageTap` 上；`navCover` / `navBlank` 仍保留为透明阻挡层（挡住宿主 App 与下面的窗口），只是不再带点击手势。
- **黑屏加固**：`sceneMatches()` 先比 `isEqual_`，再按 `sceneIdOf()`（`identifier` / `persistentIdentifier` / KVC `_identifier`）里是否含 bundle 匹配；`sceneIdOf()` 用 `typeof === "function"` 保护避免脚本桥报错；`setDeactivationReasons:` 在 `settingsIdentifier()` 返回空时直接改成 0；`activationMatches()` 独立成函数并多重匹配 `hostScene`（`isEqual_` / 标识含 bundle / `identityToken.identifier`）；`acquireAssertion()` 每轮维护检查 `isValid()`，失效自动重挂；`pushForeground(w, force)` 在 `frontAppBundle()` 变化且不是托管 App 时立刻强制推送一次（不节流），同时 `keepSceneActive()` 仍每 0.5s 检查；`applySceneOrientation()` 增加「只支持横屏的 App 不请求竖屏 1」的掩码检查（保持其横屏方向），横屏请求不支持时回退到 1 或它支持的横屏方向。
- 3.0.6 的交互保留并加强：四边白边热区 **24pt**、`UILongPressGestureRecognizer(minimumDuration 0)` 按下即加粗 **8pt** / 松手 **3.5pt**、按名字分发方向不依赖 `view()`；3.0.5 的横屏不侧躺、半透明角落单列面板、方向三路日志、counter 旋转、防黑屏 hook / RBS 保留。

**3.0.6 修复（四边白边直接拖动调大小 + 按下变粗 + 中心对称缩放）：**
- **拖边没反应的根因**：`edgeDrag()` 原来用 `gesture.view().tag()` 判断按的是哪条边（1 左 / 2 右 / 3 下），`UIGestureRecognizer.view()` 在 jinsb 脚本桥里拿不到有效对象 → `kind` 一直是 null → 直接 return，既不进缩放也没有任何日志，看起来就是「左右上下不能调」。现在四条边各自注册独立手势名（`win.edgeL` / `win.edgeR` / `win.edgeT` / `win.edgeB`），`dispatchGesture()` 按名字直接分发方向，完全不依赖 `view()`。
- **不用长按，按下即响应**：四边热区（`edgeZone()`，透明，厚 16pt，贴白边）改用 `UILongPressGestureRecognizer` 并设 `minimumPressDuration = 0`、`allowableMovement = 10000`：手指一按到白边就 `began`（立即加粗白边），移动就 `changed`（连续缩放），松手 `ended`（恢复白边）。之前用 `UIPanGestureRecognizer` 要划过约 10pt 才 began，既慢也没有按下反馈；现在还补上了**上边沿**（之前只有左/右/下）。
- **白边加粗反馈**：`RIM_W = 3.5pt`、`RIM_W_ACTIVE = 8pt`（3.1.0 加粗，更显眼）；`resizeStart()` 里 `setRimWidth(w, true)` 加粗，`resizeEnd()` / 手势取消（state 4/5）/ 转屏重排 / 停顿全屏前都 `setRimWidth(w, false)` 恢复。只在白边点一下不拖：白边加粗一下就恢复，窗口大小和位置不变（日志 `edge pressed (no move)`）。
- **中心对称缩放**：`resizeMove()` 不再锚定对边，而是记录按下那一刻的窗口中心 `(cx, cy)` 与原宽高，按拖动量算目标宽度：左/右 `raw = 原宽 ± 2 × dx`，上/下 `raw = 原宽 ± 2 × dy × (宽/高)`，再按 `[cx - 新宽/2, cy - 新高/2]` 布局 —— **拖左边或右边，左右两边一起变大变小；拖上边或下边，上下两边一起变大变小**，中心基本不动（贴屏幕边时 `layoutWindow()` 会夹回安全区）。宽高比保持，最小/最大极限、越过 16pt 松手迷你/全屏、最大极限外拉停顿 0.6s 全屏等判定不变（`raw` 用目标宽度计算）。
- 3.0.5 的全部内容保留：横屏窗口坐标系随系统旋转时不叠加旋转、三个按钮菜单点外部即关、半透明角落单列面板、方向三路来源日志、counter 旋转、防黑屏 hook / RBS / keep-alive。

**3.0.5 修复（横屏整层侧躺 + 菜单点外部即关 + 半透明角落单列面板）：**
- **横屏侧躺 90° 根因**：`physScreen()` 读取 `UIScreen.mainScreen().bounds()`，在 iOS 26/27 的 SpringBoard 里这个值会随界面方向变成 844×390（窗口坐标系已经横过来、对用户是正的）。旧 `infoFor()` 又把它当物理竖屏尺寸交换宽高（得到 390×844），再给 stage 套 +90° 旋转 → 整套界面在横屏里侧躺 90°（指示条竖在窗口右侧、小窗内容是竖屏画面）。
- **新几何规则**：`physScreen()` 改为优先取宿主窗口场景 `scene.screen.bounds`（当前坐标系尺寸，横屏即 844×390）；`infoFor()` 只在「想要的界面方向」和「当前窗口坐标系方向」不一致时才旋转 stage（例如前台 App 锁竖屏、窗口坐标系仍是 390×844 但手机物理横过来 → 逻辑 844×390、stage 转 ±90°）。横屏且坐标系已是 844×390 时 rot=0，逻辑尺寸 = 屏幕尺寸，原生排版。`applySceneOrientation()` 的横屏 frame 尺寸也改成短边/长边取值；0.5s 巡检发现坐标系尺寸变化会先 `checkOrientation()` 再重排；`checkOrientation()` 除了 iface 变化，也会在 rot / 逻辑宽高变化时重排。
- **方向优先级调整**：系统界面方向（`activeInterfaceOrientation` 3/4）> 前台 App 场景方向 > 设备物理方向（3/4）> 设备竖屏；平放/未知保持当前方向。系统已横屏时以系统方向为准（避免设备方向读数滞后把房子转到反方向）。
- **三个按钮菜单点外部即关**：小窗内新增 `navCover`（盖住窗口内容、位于按钮下方）接收点击 → `win.blank`；stage 新增全屏 `navBlank`（位于小窗下方）接收窗口外点击 → `win.nav.outside`；两者只在菜单展开时显示并置顶小窗，任意一处点击都只是 `closeNav()`，不会误触按钮或 App。打开选择面板、转屏、锁屏、关窗/开关关闭时都会自动收起。
- **选择面板重做（3.0.5）**：overlay 遮罩保持透明；面板本身 `rgba(0.09,0.10,0.13,0.80)` 半透明深色 + 圆角 16 + 0.5pt 浅色边框；单列 `cols=1`，行高 36pt、图标 24pt、名称 12pt 左对齐在图标右侧；面板宽 152pt（横屏 168pt）、标题 28pt；单击打开时贴小白条一侧的屏幕上角（横屏在刘海安全区内侧，距边 8pt）；侧滑打开时纵向居中于小白条当前位置，方便直接滑到某行松手打开；高度上限为可用高度的 62%，内部滚动；最近使用 / 全部应用分区保留。
- 3.0.4 的全部内容保留：方向三路来源日志（`orientation sources: dev …, ui …, front …`）、最近使用持久化、3.0.3 的 counter 场景旋转 / 防黑屏 hook / RBS / keep-alive、直接侧滑拖选、打开别的 App 不关窗、关窗隐藏宿主窗口等。

**3.0.4 修复（横屏方向判定 + 透明靠边最近使用面板）：**
- **横屏方向三路合并**：`readOrientation()` 原来只要 `UIDevice.orientation()` 返回 1 就直接判竖屏。横屏游戏 / 强制横屏 App 在 SpringBoard 进程里设备方向读数可能仍是竖屏（或平放 0），脚本就一直保持竖屏排版，整套悬浮界面和小窗在横屏画面里侧着 90°。现在按优先级合并：
  1. 设备物理方向 3/4 → 直接跟随手机（不管前台 App 是否锁竖屏）；
  2. `UIApplication.activeInterfaceOrientation` 3/4 → 跟随系统当前界面方向；
  3. 前台 App 自己的 `FBScene` 方向（`clientSettings.interfaceOrientation` / `settings.interfaceOrientation`）3/4 → 跟随横屏画面（小窗里托管的 App 本身会被忽略，不代表整块屏幕方向）；
  4. 设备竖屏 1 → 竖屏；平放 / 未知 0/5 → 只要收到过有效方向就保持当前方向，不来回翻。
- **方向排查日志（3.3.1）**：读数变化时打印 `orientation sources: coord 390x844, ui 1, front 1`（窗口坐标系尺寸、系统界面方向、前台 App 场景方向）；3.3.0 起系统界面方向已经是横屏时省掉前台场景查询，此时显示 `ui 3, front -`。不再打印设备物理方向。真机若方向仍不对，把这几行发我即可定位是哪一路读数的问题。
- **选择面板重做**：`openPicker()` 的 overlay 和面板背景都改成完全透明（不再压暗屏幕，也不再用深色大卡片）；面板宽 244pt（横屏 236pt）、3 列、紧贴小白条所在一侧（`handleLeft` 决定左/右，距边 4pt），高度不够时在内部滚动；标题行「小窗应用」+ 小 ×。
- **最近使用**：新增 `recentIds()` / `rememberRecent()`，每次成功打开小窗把 bundle id 记到插件偏好 `recent`（最多 8 个，`|` 分隔，跨重启保留），面板先画「最近使用」章节，再画「全部应用」（不含已出现在最近里的 App，所以每个 App 只出现一次）。没有最近记录时不显示「最近使用」标题。
- 3.0.3 的全部内容保留：方向角表 3→+90°/4→−90°、counter 场景缓冲保持 390×844 并反向旋转显示、非 counter 场景 frame 切换、仅竖屏 App 按方向掩码不请求、宿主窗口自动修复 / stage 重挂、平放保持方向、`setDeactivationReasons:` / `setForeground:` 拦截、`RBSAssertion`、每约 900ms keep-alive、打开别的 App 不关窗。

**3.0.3 修复（横屏消失 + 横屏跟随 + 黑一下）：**
- **横屏消失根因 ① 方向角写反**：`infoFor()` 原来 3 → −90°、4 → +90°，与 SpringBoard 的 `SBFTransformFromOrientationToOrientation` / MilkyWay 的 `MWPassthroughWindow` 表相反（3 → **+90°**、4 → **−90°**）。写反后整套 stage 上下颠倒，小白条落到刘海那一边看不见，看起来就是「横屏自动消失」。现已改正。
- **横屏消失根因 ② 把 counter 场景 frame 硬改横屏**：iPhone App 的托管场景是 `interfaceOrientationMode = 100`（竖屏缓冲 390×844 + App 自己在里面转内容），SpringBoard 的 `SBDeviceApplicationSceneView` 会对它做 counter rotation。3.0.2 直接 `setFrame:` 成 844×390 会让这种场景不渲染/黑屏。现在照 MilkyWay：**counter 模式不改场景缓冲尺寸**，只把 `interfaceOrientation` 请求成 3/4，再在小窗里把 390×844 的缓冲反向旋转（3 → −90°、4 → +90°）并缩放显示；非 counter 场景才把 frame 调成 844×390。
- **只请求 App 支持的方向**：请求前先读 `clientSettings.supportedInterfaceOrientations` 位掩码，不支持就不去请求（例如只支持竖屏的 App 日志只出现一次 `scene unsupported orientation 3 for ...`，画面保持竖屏缩进横屏里）；请求是异步的，不立刻判「被拒」，实际画的方向每次巡检按 `clientSettings.interfaceOrientation` 读取，约 1 秒没跟上再重试（同 MilkyWay 的 `followContentOrientation`）。
- **宿主窗口自动修复**：每次 0.25s / 0.5s 巡检都 `normalizeHost()`：宿主窗口被系统加了 transform、改了 frame 或被隐藏，立刻掰回单位矩阵 + 全屏物理尺寸 + 显示，日志 `host geometry repaired`；stage 被从宿主窗口摘掉会 `holder.addSubview_(stage)` 重新挂回，日志 `stage reattached`。
- **平放不来回翻**：`readOrientation()` 一旦收到过有效设备方向（1–4），之后方向为 0/5（平放/未知）时保持当前方向，不再被系统界面方向拉回竖屏；只有从未收到过有效方向时才退回 `UIApplication.activeInterfaceOrientation` / 宿主场景方向。
- **黑一下的另外两道系统机制**：
  - `UIMutableApplicationSceneSettings setDeactivationReasons:` hook：iOS 26/27 会直接给设置对象写非 0 的失活原因；匹配到托管 App 的场景标识就把 `reasons` 改成 0（其它场景原样放行）。
  - `_UISceneHostingActivationStateHostComponent setForeground:` hook：这个组件用 `_foregroundAssertionCount` 单独决定场景是否渲染，即使 `FBScene.foreground = YES`、失活原因为 0，它 `setForeground:NO` 也会让画面停掉/黑一下；匹配到托管场景（`hostScene` 同一对象或标识包含 bundle id）就挡回 `YES`。
  - `RBSAssertion`：打开小窗时给托管 App 进程挂 `RBSLegacyAttribute`（reason 7，flags `1<<0|1<<1|1<<3|1<<5`，同 MilkyWay），防内核挂起/降频；关窗 / 全屏 / 插件总开关关闭时 `invalidate()`。
  - keep-alive：`maintainWindow()` 每约 900ms 把托管场景的 settings 复制一份、强制 `foreground = YES / occluded = NO / deactivationReasons = 0` 再 `updateSettings:`（同 MilkyWay 的 1s 定时）。
- **场景指标刷新**：`maintainWindow()` 用 `refreshSceneMetrics()` 检测缓冲尺寸 / 方向 / 裁剪 / 显示尺寸 / 旋转角是否变化，变化才重排并打印 `scene metrics 844x390 rot -90 (bundle)`。
- 3.0.2 的功能全部保留：直接侧滑拖选松手即开、开别的 App 不自动关窗、白边 + 白底三点、关掉插件隐藏宿主窗口、触摸穿透等。

**3.0.2 修复：**
- 关掉插件后屏幕滑不动：jinsb 关闭开关时会跳过脚本里的 hook（`hitTest` 不再返回 nil 穿透），而宿主窗口还盖在最上层 → 全屏触摸被吞。现在 `disableAll()` 里把宿主窗口 `setHidden:YES`，重新开启时 `ensureHost()` 再显示；每次 `ensureHost()` 命中已有宿主窗口也会重新显示一次。
- 小白条改成**直接侧滑拖选**：删掉长按手势（`handle.pull`）与原来的「只上下移动」pan，合成一个 pan（`handle.drag`）：横向位移 ≥24pt 且大于纵向 → 拉出面板进入拖选模式（面板禁止滚动，手指所在图标高亮），松手在高亮图标上 → `openWindow` 直接打开，松在空白 → 取消；纵向位移为主 → 移动小白条。单击仍打开可滚动面板。
- 打开别的 App 时小窗不再自动关闭：删掉 `SpringBoard frontDisplayDidChange:` hook、`checkFrontApp()` 轮询和 `FBScene updateSettings:` 里的「全屏接管就释放」判定（托管场景的 frame 本来就是全屏尺寸，任何前台更新都会误判成接管 → 打开别的 App 就把小窗关掉）；只保留把后台更新改回前台的逻辑。
- 外观：窗口加 3.5pt 白色圆角细边（`rim`，随窗口尺寸更新，放大 / 缩小都在）；顶部指示条恢复为白底（`white 0.94`）+ 深色三点，带阴影（只有指示条 / 小按钮保留小阴影，**整个小窗不再加阴影 / shadowPath**，避免黑块，见 3.1.0）。
- 关掉插件后日志会多 `disabled`，重新开启会重新出现 `host ready` / `handle ready`（宿主窗口复用，不重新建）。

**删掉的 2.0.0 自创规则：**
- 左下角「↙」缩放圆钮 —— 删除；缩放只靠托左/右/下边沿（vivo 方式）。
- 四档尺寸吸附（`SIZE_LEVELS`）—— 删除；缩放改为连续自由尺寸。
- `edgeHang` 开关 —— 删除；边缘挂起恒开。
- 图标按钮（⤢ 全屏 / – 最小化 / × 关闭）—— 换成 vivo 的「三个小点 → 关闭 / 放大 / 缩小」白底胶囊文字按钮。
- 旧的标题栏、菜单与相关逻辑一并清掉。

**3.0.1 修复与调整（仍保留）：**
- 修复屏幕点不动：方向层 stage 是铺满全屏的普通视图，默认会把空白处触摸算成命中自己；现在 hook 宿主窗口（`SBFTouchPassThroughWindow`）的 `hitTest:withEvent:`，命中的是 stage 自身（空白）时返回 nil，触摸穿透到下面；命中控件时原样保留。
- 选择应用面板：从「4×5 网格 + 底部翻页」改为 **UIScrollView 纵向滚动网格**（竖屏 4 列 / 横屏 5 列，图标更大），点空白 / × 关闭。
- **单击小白条**直接打开面板（原有“长按后往屏幕里滑”保留；拖动仍只移动位置）。
- 触摸穿透是窗口级 hook，只在每次触摸时触发，开销很小；tweak 关闭时自动透传（3.0.2 起关闭时会同时隐藏宿主窗口，不再依赖 hook 透传）。

**新增（横屏自动旋转）：**
- 整套悬浮界面放在一个**方向层 `stage`** 上：竖屏时就是 390×844 的逻辑屏；手机横屏（界面方向 3/4）时 `stage` 变成 **844×390** 逻辑屏并绕中心旋转 ±90°，所有控件按逻辑屏坐标重新排版。
- 横屏安全区：左右各 47pt（刘海在侧边）、顶部 6pt、底部 21pt（Home 指示条）。
- 小窗位置/大小用**相对比例**（相对逻辑屏宽高）记住：竖屏 → 横屏 → 竖屏、挂起 → 恢复、关闭 → 重开，都按比例落在差不多的位置和大小。
- 小窗里的 App：支持横屏的（抖音、Safari、信息等）会尝试把托管场景切到横屏、内容 844×390 铺满小窗；只支持竖屏的（微信、Instagram 等）场景拒绝后自动回退，画面保持竖屏内容，小窗按横屏里的可用高度收窄放进屏内（最窄到 90pt）。
- 小白条、迷你小窗、删除区、选择面板（横屏卡片自适应 5×4 网格）、提示条全部跟着横屏逻辑坐标重排。
- 新设置项 `rotate`（默认开）：关掉后横屏时整套界面仍按竖屏排版。

## 文件结构

```
source.json                          源名称、描述、图标
icon.png                             源图标
tweaks/FloatWin/package.json         插件信息与设置项（v3.3.2）
tweaks/FloatWin/tweak.js             插件脚本源码（在 SpringBoard 里运行）
tweaks/FloatWin/icon.png             插件图标
public/                              打包好的源（多文件版，内嵌压缩脚本）
├── repo.json
├── icon.png
├── icons/com.jinsb.floatwin.png
└── packages/com.jinsb.floatwin-3.3.2.json
FloatWin-inline-repo.json            单文件内联源（内嵌压缩脚本）
```

## 已推送到 `yifan147/ZZ` 的 `jinsb/` 目录

仓库里：`jinsb/floatwin.json`（压缩过的单文件内联源，当前入口，3.3.2；`repo.json` 为同内容兼容文件）、`jinsb/source.json`、`jinsb/tweaks/FloatWin/`（可读源码 + package.json）、`jinsb/README.md`。

**当前源地址（3.3.2，只用这一个）：**

```
https://cdn.jsdelivr.net/gh/yifan147/ZZ@floatwin-3.3.2/jinsb/floatwin.json
```

> 从 3.3.1 起用**版本标签地址**：每版发布同时打 `3.3.2` 与 `floatwin-3.3.2` 两个标签，升级时把地址里的 `@floatwin-3.3.2` 换成新版本号即可。标签内容不可变、不会像分支地址那样被缓存卡在旧版——发布时已在 cdn / fastly / gcore / testingcf 四个节点逐一校验：返回 3.3.2，且内嵌脚本与压缩版逐字节一致（sha256 `2b22d319ecb8…`，80644 字节）。
> 为什么不用 `@floatwin` 分支地址：3.3.0 时把固定入口定在 `.../ZZ@floatwin/jinsb/floatwin.json`，但 3.3.1 发布时实测 jsDelivr 对**分支别名**的解析缓存约 12 小时——purge 了文件、分支、仓库三级并等待后，四个节点仍返回 3.3.0；同一份文件改用标签路径，四个节点立刻都是新版。`@floatwin` 分支地址在缓存过期后也会指向最新版（最长滞后约 12 小时），但升级请直接用上面的标签地址。
> raw 备用（直连仓库文件、不走 jsDelivr 缓存，网络能访问 GitHub raw 时可用）：`https://raw.githubusercontent.com/yifan147/ZZ/floatwin/jinsb/floatwin.json`
> 更早的 `@floatwin-*` 带 tag 地址（2.0.0 ~ 3.0.9b）、`/ZZ/jinsb/repo.json` 与 `@floatwin/jinsb/repo.json` 都是旧内容，统一删掉换成上面这一个。

## 升级步骤（3.3.1 → 3.3.2，或旧版直接升级）

1. 先备份（至少 iCloud / 电脑备份一次；本插件不写系统分区，但旧小窗可能还在屏幕上）。
2. 在 jinsb 里删掉所有旧源（`@floatwin-2.0.0` ~ `@floatwin-3.3.1` 的地址，以及 `/ZZ/jinsb/repo.json`、`@floatwin/jinsb/repo.json`、`@floatwin/jinsb/floatwin.json`），`+` 添加源 `https://cdn.jsdelivr.net/gh/yifan147/ZZ@floatwin-3.3.2/jinsb/floatwin.json` → 刷新，看到 **FloatWin 悬浮小窗 3.3.2**。
3. 安装 / 更新；确认设置里「启用 FloatWin 悬浮小窗」「横屏时跟随手机自动旋转」是开的。
4. 回「日志」页点「注入」。如果旧版小窗/小白条还在屏幕上（旧脚本实例没退），先重启手机再注入一次最稳；旧版残留的 hook 只有重启/注销后才彻底清掉，建议这次直接重启一次再注入。
5. 注入后日志应出现 `[FloatWin] 3.3.2 loaded on iPhone14,7 27.0 (stay: resident)`（或 `(stay: jinsb)`，见下方「关闭 jinsb 后继续运行」）、`[FloatWin] stage ready`、`[FloatWin] host ready 390x844 (portrait 390x844)`、`[FloatWin] handle ready`、`[FloatWin] orientation sources: coord 390x844, ui 1, front 1`；打开小窗时应出现 `[FloatWin] native scene view attached for ... (SBAppSceneViewController)` 与 `[FloatWin] scene handle foreground registered for ...`（不出现 `no scene handle` / `presenter attached` 才是原生场景视图模式）。

## 关闭 jinsb 后继续运行（3.3.2）

- **能**：jinsb 自带开关「**关闭 jinsb 后继续运行**」（设置页最下面一组，默认已开；源码 `rl_resident_wanted` 默认 YES）。它把脚本放进 SpringBoard 自己的 JS 引擎里运行，**关掉 / 从后台划掉 jinsb App 后小窗仍在**，直到 respring 或重启手机（这是 jinsb 的机制，不需要 jinsb 保持运行）。
- **确认是否为驻留模式**：看注入后的第一条日志——`[FloatWin] 3.3.2 loaded on iPhone14,7 27.0 (stay: resident)` = 已驻留 SpringBoard（关掉 jinsb 也在）；`(stay: jinsb)` = 目前跑在 jinsb 里（关掉 jinsb 就没了）。若是后者：
  1. 打开 jinsb → 设置最下面一组 → 打开「关闭 jinsb 后继续运行」→ 回到日志页重新点一次「注入」；
  2. 如果日志里出现 `[STAY] script tweaks cannot live there without jinsb: ...` 或 `[STAY] FloatWin 悬浮小窗 did not start there: it runs in jinsb`，把那一行发我——前者是 jinsb 的驻留引擎在这台机器 / 这个系统版本上没建起来（与插件无关，先保持 jinsb 在后台即可），后者是脚本在驻留引擎里启动失败（我按那行继续修）。
- **jinsb 也要重启后自动恢复**（可选，更耗电）：设置最下面一组打开「保持插件运行」+「iPhone 重新启动后也继续」（需要给 jinsb 开后台 App 刷新；低电量模式可能停掉它）。
- **3.3.2 修好的东西**：驻留引擎里没有 `setPref`、jinsb 内引擎的 `setPref` 又不认 `recent / miniY / miniSide`，所以在 3.3.1 及以前「小白条位置（驻留模式下）/ 最近应用 / 迷你小窗位置」其实没保存成功。3.3.2 改存 `NSUserDefaults`（键 `fw.*`），两种引擎下都能记住（重启 respring 后仍在；卸载 jinsb 重装 App 才会清掉）。
- **注意**：respring 之后（无论哪种模式）小窗都会消失，需要回 jinsb 重新注入一次（或者开上面「保持插件运行」让它自动恢复）。

## 使用步骤（真机）

1. 确认 jinsb 2.6.0 已就位：打开 jinsb → 日志页点「注入」。
2. 注入后屏幕侧边出现白色小白条（默认右侧居中）。
3. **按住小白条直接往屏幕里侧滑** → 应用面板跟着手指出现，滑到图标上松手即打开该 App；松在空白取消。**单击小白条**也能打开可滚动的应用网格；上下拖小白条可换位置。
4. 小窗出现后：
   - 点顶部中间三个小点 → **关闭 / 放大 / 缩小**；
   - 按住三个小点拖动 → 移动小窗；拖到底部红色提示条松手 → 关闭；拖到左/右边缘松手 → 迷你小窗；
   - 按住小窗**任意一条白边**（左/右/上/下，不用长按）拖动 → 白边立刻变粗，松手白边变细；**拖左/右边只改宽（左右两边对称变大变小，上下不动），拖上/下边只改高（上下两边对称变大变小，左右不动）**；缩到最小再拉超过 16pt 松手 → 迷你；放到最大再拉超过 16pt 松手 → 全屏；放到最大继续拉**停住**约 0.6s → 直接全屏；
   - 迷你小窗：单击恢复、双击全屏、拖动吸边。
5. 把手机横过来：整套界面随手机转成横屏并自动重排（小白条贴逻辑右侧、小窗保持相对位置）；小窗里的 App 支持横屏的（抖音、信息等）画面跟着横过来，只支持竖屏的（微信等）保持竖屏并自动收窄放进横屏屏幕里。转回竖屏自动恢复；手机平放时保持当前方向不来回翻。
6. 预期日志（`[FloatWin]` 前缀，节选）：

   ```
   [FloatWin] 3.1.0 loaded on iPhone14,7 27.0
   [FloatWin] stage ready
   [FloatWin] host ready 390x844 (portrait 390x844)
   [FloatWin] handle ready
   [FloatWin] app list: N
   [FloatWin] picker opened (N apps, drag select)
   [FloatWin] picker opened (N apps)
   [FloatWin] layout 218x446 at 10,53
   [FloatWin] opened com.ss.iphone.ugc.Aweme 218x446
   [FloatWin] scene orientation 1 (counter) for com.ss.iphone.ugc.Aweme
   [FloatWin] nav opened
   [FloatWin] fullscreen com.ss.iphone.ugc.Aweme (button)
   [FloatWin] minimized com.ss.iphone.ugc.Aweme -> side 1
   [FloatWin] restored com.ss.iphone.ugc.Aweme 218x446
   [FloatWin] mini moved side 0
   [FloatWin] drag start
   [FloatWin] moved to 110,195
   [FloatWin] dropped in delete zone
   [FloatWin] closed com.ss.iphone.ugc.Aweme
   [FloatWin] hung on side 0
   [FloatWin] resize start (right) w=218
   [FloatWin] resized to 262x536 (right)
   [FloatWin] resize past min -> mini
   [FloatWin] resize past max -> fullscreen
   [FloatWin] held at max -> fullscreen
   [FloatWin] orientation 3 landscape 844x390
   [FloatWin] scene orientation 3 (counter) for com.ss.iphone.ugc.Aweme
   [FloatWin] scene metrics 844x390 rot -90 (com.ss.iphone.ugc.Aweme)
   [FloatWin] scene unsupported orientation 3 for com.tencent.xin
   [FloatWin] orientation 1 portrait 390x844
   [FloatWin] scene orientation 1 (counter) for com.ss.iphone.ugc.Aweme
   [FloatWin] scene metrics 390x797 (com.ss.iphone.ugc.Aweme)
   [FloatWin] closed com.ss.iphone.ugc.Aweme (to fullscreen)
   [FloatWin] handle moved to y=451
   [FloatWin] system rotation 390x844 -> 844x390 (overlay paused)
   [FloatWin] system rotation settled
   [FloatWin] blocked background update for com.ss.iphone.ugc.Aweme
   [FloatWin] black frames covered during app switch
   [FloatWin] disabled
   ```
   若触发自动修复还会看到 `[FloatWin] host geometry repaired` 或 `[FloatWin] stage reattached`（出现说明系统动过宿主窗口，已被掰回）。

没有 `3.1.0 loaded` 就是没注入成功；出现 `presenter failed` / `gesture target unavailable` / 画面倒立 / 仍闪烁 / 卡顿 / 注销，把 `[FloatWin]` 日志整段发我。横屏方向仍不对时请特别带上 `orientation sources:` 和 `orientation N ... (dev …, ui …, front …)` 这几行。

## 设置项

| 设置 | 默认 | 说明 |
|---|---|---|
| 启用 FloatWin 悬浮小窗 | 开 | 总开关，关掉即清理全部 UI 并隐藏宿主窗口（桌面、App 照常可滑） |
| 显示侧边小白条 | 开 | 关掉后不显示小白条（已开的小窗不受影响） |
| 小白条贴在屏幕左侧 | 关 | 打开后小白条贴左，否则贴右 |
| 小白条的位置 | 50 | 0 顶部 ~ 100 底部；拖动小白条时自动写回 |
| 横屏时跟随手机自动旋转 | 开 | 整套界面与小窗一起横过来；关掉后横屏仍按竖屏排版 |
| 键盘焦点锁定给小窗 App | 开 | 在小窗里打字时把键盘焦点给小窗，并把**输入法（键盘）缩进小窗里显示**；游戏/键盘异常时可关掉试（关掉后键盘恢复整条铺在屏幕底部） |

（迷你小窗上次吸附的左右侧与高度会记在 `miniSide` / `miniY` 两个隐藏项里，不用手动改。）

## 尺寸

- 默认宽度 = 逻辑屏宽的 56%：竖屏 218.4pt（高约 446pt）；横屏 473pt（高约 218pt）。
- 缩放连续：宽度限制在 34%（竖屏 132.6pt / 横屏 287pt）到 93%（竖屏 362.7pt / 横屏最多可用宽 750pt）之间；高度单独限制在 `max(120, 屏幕短边×0.34)`（竖屏 132.6pt / 横屏 132.6pt）到安全区可用高（竖屏 755pt / 横屏 355pt）之间；宽高互不影响。
- 内容始终按窗口宽度等比缩放（3.0.9）：窗口宽 300 时内容 `scale = 300 / 内容显示宽`（竖屏 App 300/390，横屏 counter 内容 300/844）；窗口比内容高时上下留空（白底）、比内容矮时上下居中裁剪；
- 拖左/右白边只改宽度：手指沿边移动 20pt → 左右各扩 20pt、总宽变化 40pt，高度不变；拖上/下白边只改高度：手指移动 20pt → 上下各扩 20pt、总高变化 40pt，宽度不变（3.0.7）；
- 极限判定以**按住瞬间的窗口尺寸**为基准（3.0.8）：横屏里较窄的默认窗口（如 173.7×355）往大/往小拖都是相对起点算，不会一松手就被判成越过极限而变迷你小窗；
- 超过最小 / 最大极限 16pt 松手才触发「迷你 / 全屏」；最大极限再往外拉超过 6pt 并保持 0.6s 触发全屏（中途继续拉或松手会重新判定）。
- 高度超过可用区域时自动变窄，保持在安全区内（竖屏顶部 47pt、底部 34pt；横屏左右 47pt、顶 6pt、底 21pt）。

## 已知限制与排错

- **尚未真机验证**：逻辑是在模拟 SpringBoard 上跑通的；第一次装建议先备份，再逐项试。
- **小白条侧滑拖选**依赖手势持续跟踪手指：面板在拖出瞬间盖在小白条上面，但触摸仍归小白条上的 pan 手势；如果真机上松手没打开或高亮不跟手，把 `[FloatWin] picker opened (... drag select)` / `handle moved` 日志发我，可先用「单击小白条 → 点图标」的方式。
- **触摸穿透**：靠 hook 宿主窗口 `SBFTouchPassThroughWindow` 的 `hitTest:withEvent:` 实现——命中 stage 空白时返回 nil。**关闭插件 / 禁用时宿主窗口会被隐藏**（3.0.2），所以关掉后不需要 hook 也能正常滑动；如果开着插件时屏幕空白处点不动，先在设置里关掉「启用 FloatWin 悬浮小窗」应急，再在日志里搜 `hitTest` 看有没有 `[HOOK] ... hook skipped`，把日志发我。
- **横屏画面方向是靠 counter 旋转对齐的**：iPhone App 场景是竖屏缓冲 + App 自己转内容（`interfaceOrientationMode = 100`）；本插件按 MilkyWay 的结论把缓冲反向旋转（3 → −90°、4 → +90°）显示。真机上如果出现「横屏时小窗里的 App 画面倒着 / 转向反了」，或「横屏后小白条/小窗位置不对」，请把 `orientation 3 landscape 844x390`、`scene orientation ... (counter)`、`scene metrics ... rot ...` 这几行日志发我（若只是整个悬浮界面方向不对，同样发这几行）；应急可以先关掉设置里的「横屏时跟随手机自动旋转」用竖屏排版。
- **横屏让 App 跟过来是尽力而为**：请求前查 `supportedInterfaceOrientations`，只支持竖屏的 App 不会去请求（日志 `scene unsupported orientation 3 for ...`，正常现象）；App 支持但内部锁竖屏时可能保持竖屏画面（日志会显示 `(want 3)` 并在约 1 秒后重试）；极端情况下画面黑屏/卡住，请把日志发我并关掉 `rotate`。
- 横屏安全区的 47 / 6 / 21 是按 iPhone 14 刘海屏估算写死的。
- 手机平放 / 方向未知（0、5）：只要之前收到过有效方向（1–4），就保持当前方向不来回翻；只有在从未收到过有效方向时才退回系统界面方向 / 前台 App 场景方向。
- 横屏游戏 / 强制横屏 App：即使设备方向读数是竖屏，只要系统界面方向或前台 App 场景方向是 3/4，悬浮层也会跟着横过来（看日志里 `orientation sources: dev X, ui Y, front Z` 的三路读数即可确认）。
- 内容顶部裁掉了 47pt（竖屏状态栏区域），个别把内容画到屏幕最顶上的 App（全屏视频/游戏）顶部会少一小条，这是为了贴近 vivo 小窗的铺满效果。
- 四边各有 **24pt** 透明拖拽热区（贴着白边，含上边；横屏同样 24pt），会吃掉贴着边缘 24pt 内的点击（小窗里的返回手势可能被左/右边缘缩放占用，顶部热区只占边缘 24pt 高，不影响指示条和按钮）。
- **输入法在小窗里（3.0.9）**：靠 hook `UIInputSetHostView` 的 `layoutSubviews` 并把键盘宿主视图等比缩放 + 移到小窗底部实现（不改键盘尺寸，只改显示变换）。真机上如果键盘没进小窗 / 位置有偏差 / 键盘错位或按键点不准，请把 `[FloatWin]` 日志整段发我（重点看有没有 `keyboard host hook ready`、`keyboard placed in window ... scale ...`、`keyboard restored`）；临时可以先在设置里关掉「键盘焦点锁定给小窗 App」，键盘就恢复整条铺在屏幕底部。
- 白边缩放（3.0.6 → 3.1.0）：四边 24pt 热区，按住白边立刻加粗到 8pt，松手 / 取消恢复 3.5pt；按下后**完全没拖动**就松手只闪一下白边，不改大小；拖左/右边只改宽、拖上/下边只改高，各自对称（3.0.7）；极限以按住瞬间尺寸为基准，横屏较窄窗口不会一松手变迷你（3.0.8）；真机上若拖边仍没反应，请把 `[FloatWin] resize start (...)` 日志发我（有这行说明手势已触发；没有则是热区被 App 画面挡住，把日志发我）。
- 顶部正中的指示条热区（66×30pt）会盖住 App 导航栏中间的一小块；其他位置不受影响。
- 如果日志出现 `[FloatWin] presenter failed for ...`：系统拒绝了场景托管，看完整日志；重试一次或换个 App 对比。
- 如果日志出现 `gesture target unavailable`：没找到 `SBCaptureHardwareButton`，手势全部失效，把日志发我。
- 如果小白条侧滑没反应：确认 jinsb 还在运行、插件开关是开的；日志应有 `[FloatWin] handle ready`。
- 不能选当前正在用的前台 App；目标 App 已在小窗里会提示「已经在小窗中」（迷你状态下会直接恢复）。
- 选择面板（3.0.5）：半透明深色圆角小面板（不是全透明了），一行一个应用，宽 152pt；单击打开时贴屏幕角落（与小白条同侧的上角），从小白条侧滑打开时纵向贴着小白条方便直接滑选；「最近使用」记在插件偏好 `recent` 里，最多 8 个，记录的是最近用本插件打开过小窗的 App（只读列表，不会预启动 App）。
- 三个按钮菜单（3.0.5/3.0.7）：方向层统一点击判定，点窗口内容 / 白边 / 窗口外 / 桌面任何非按钮处都只收起菜单、回到三个小点的样子；要关窗 / 全屏 / 迷你分别点对应按钮。
- 打开别的 App（或系统试图把托管 App 拉到前台）时，小窗保持不动、不会自动关闭（3.0.2）；3.0.3 起用 `FBScene updateSettings:` / `setDeactivationReasons:` / `_UISceneHostingActivationStateHostComponent setForeground:` 三个 hook + `RBSAssertion` 保持托管画面。3.1.0 调整：`setDeactivationReasons:` **只在标识明确匹配托管 App 时**挡回 0，取不到标识不再全局挡（避免把前台 App / 系统界面一起弄黑）；去掉每秒无脑推 `updateSettings`，只在场景不健康或前台 App 变化时推；切 App / 滑任务卡片 / 场景被暂停时用最近一帧快照（`shield`）盖住小窗，等恢复后再撤掉，不再闪黑。真机上若仍黑屏或耗电明显增加，请把日志整段发我（看 `blocked background update for ...` / `blocked foreground drop for ...` / `black frames covered during ...` / `RBS assertion lost, re-acquiring ...`）；应急可在设置里关掉总开关（宿主窗口和 RBS 断言都会清掉）。
- **横屏瞬间整套悬浮层会短暂隐藏约 1.2 秒（3.1.0）**：系统旋转（窗口坐标系 390x844 ↔ 844x390）时，宿主窗口先藏起来、暂停重排 900ms，等系统旋转动画结束再一次性重排并显示——这是为了避免和系统旋转动画抢窗口而出现黑色大块；旋转完成后小白条 / 小窗会按新方向重新出现。锁竖屏 App 的物理横屏没有系统旋转动画，不会隐藏，直接旋转 stage。若旋转后没重新出现，请把 `system rotation ... (overlay paused)` / `system rotation settled` / `host geometry repaired` 日志发我。
- **防黑屏快照（3.1.0）**：`shield` 平时隐藏，每 0.8s 截图一次小窗正常画面（`snapshotViewAfterScreenUpdates:NO`）；切 App / 场景暂停时显示这副“静止画面”（最长 0.85~1.5 秒），所以切换瞬间可能会看到小窗画面短暂停住（不是黑屏），随后恢复实时画面。快照只是为了遮住黑色过渡帧，不改变触摸（`userInteractionEnabled = NO`）。
- 重启 / respring 后和其他 jinsb 插件一样失效，需要重新注入；继续留在 **iOS 27.0**，不要升级（27.2 beta 3 起已修复 Terminus 使用的漏洞）。
- 之前会话里那条旧的 GitHub token 建议去 GitHub → Settings → Developer settings → Personal access tokens 里 Revoke 掉，换细粒度 token。

## 改脚本后如何重新打包

```bash
npx esbuild tweaks/FloatWin/tweak.js --minify --target=es2017 --outfile=/tmp/fw.min.js
# 把压缩后的 tweak.js 放进临时源目录（不动可读源码），再生成：
python3 make_source.py /tmp/fw_src -o public                    # 生成 public/repo.json 等（多文件版，脚本用压缩版）
python3 make_source.py /tmp/fw_src --inline FloatWin-inline-repo.json   # 生成单文件内联源
# 删掉 public/packages 里旧版本的 json
```

（`make_source.py` 来自 jinsb 2.6.0 的 `tools/make_source.py`；`/tmp/fw_src` = `source.json` + `icon.png` + `tweaks/FloatWin/{package.json,icon.png,tweak.js(压缩版)}`。）
