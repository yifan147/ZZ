// FloatWin 3.3.2 — jinsb 悬浮小窗插件（按 vivo OriginOS 小窗机制重写 / iPhone 14 · iOS 27.0）
//
// 3.3.2（关闭 jinsb 后继续运行 / 两种引擎都可用；交互与 3.3.1 完全一致）：
//   · jinsb 有两种跑脚本的引擎：jinsb 内引擎（脚本在 jinsb App 里跑，关掉 jinsb 就没了）和
//     「关闭 jinsb 后继续运行」的驻留引擎（脚本跑在 SpringBoard 自己的 JS 里，关掉 / 划掉 jinsb 后小窗仍在，
//     直到 respring 或重启）。两个引擎的函数基本一样，区别是：驻留引擎没有 setPref（只有只读 pref），
//     且 jinsb 内引擎的 setPref 只认设置列表（package.json prefs）里的 key；
//   · 因此把「最近应用 recent」「迷你小窗位置 miniY / 侧边 miniSide」的保存从 setPref 改为
//     NSUserDefaults（键 fw.<key>，随所在进程），这两种引擎都能真正存住（之前这 3 个 key 不在设置列表里，
//     jinsb 内引擎的 setPref 拒绝写入，一直没保存成功）；
//   · 小白条位置 handleY：存进 NSUserDefaults 并照常 setPref（jinsb 内引擎的设置页滑杆同步）；驻留引擎没有
//     setPref 也能记住位置；用户在设置页改滑杆时（onPrefs）以设置为准覆盖本地值；
//   · 启动日志末尾标注当前引擎：`(stay: resident)` = 跑在 SpringBoard 里、关掉 jinsb 也在；
//     `(stay: jinsb)` = 跑在 jinsb 里、需要 jinsb 保持运行。
//
// 3.3.1（全面逻辑自检 / 稳定性修复，交互与 3.3.0 完全一致）：
//   · 场景重挂 / 关窗统一清理（detachSceneView）：旧场景的原生视图、场景 VC、presenter、前台句柄集合
//     全部先移除 / invalidate / 注销，再挂新场景，不再泄漏旧视图或把旧句柄留在 SBSceneManager 集合里；
//     场景句柄探测一次、原生视图与前台注册共用（少查一次场景管理器，管理器列表缓存）；
//   · 维护循环：keepSceneActive / pushForeground 改写了场景设置后重新读一次设置再算显示尺寸，
//     不再用被改写前的旧 settings 算出一帧错误的方向 / 裁剪；
//   · 系统旋转结束后同步记录物理尺寸（lastPhys），0.5s 维护循环不会再把刚排好的界面重复重排一遍
//     （也避免选择面板被多关开一次）；
//   · 选择面板条目手势带索引（pick.item.<idx>），不再依赖桥里不可靠的 gesture.view()；点面板收起的
//     同一拍不会误触小窗顶部三点菜单（220ms 点按防串扰）；
//   · 防黑屏遮挡层：显示期间再次收到请求改为按序号续期 0.85s（不再忽略，连续切 App 始终有画面盖住）；
//   · 状态清理：停用 / 关窗时清干净拖动状态、胶囊引用、删除区显示标记、旋转过渡标记；允许重新尝试宿主；
//     handle 缺失时 0.5s 维护循环自愈重建；prefs 变更时迷你小窗也重新贴边；
//   · 选择面板：已有静态面板时拖小白条可切换为拖选模式；面板 / 遮罩创建失败安全退出；
//   · 缓存：类查找失败也缓存 60s（不重复跨桥查不存在的类）、锁屏 / 前台 App 150ms 短缓存、
//     应用列表 30s 过期（新装 / 卸载 App 能刷新）、图标获取失败不再缓存 null（下次重试）；
//   · 方向请求重试退避：同一方向连续请求被 App 拖延时逐步拉长重发间隔（4s → 最长 16s），不再每 4s 空转。
//
// 3.3.0（低占用 / 高流畅 / 高稳定 / 省电）：
//   · 跨桥调用大幅减少：ObjC 类对象、系统单例（UIApplication / SBApplicationController / FBSceneManager /
//     SBLockScreenManager / LSApplicationWorkspace / NSProcessInfo）全部缓存，不再每 0.25s 重复查找；
//     同一个巡检周期内的屏幕尺寸 / 界面方向 / 前台 App / 锁屏状态 / 安全区只读一次（tickCache，周期外不缓存）；
//   · 前台 App 场景方向 450ms 节流（原来每 0.25s 查一次场景树）；系统界面方向已横屏时不再多查前台场景；
//   · 正常画面快照（防黑屏用）间隔 0.8s → 3.5s；低电量模式 / 机身过热（thermalState ≥ 2）时自动放宽到 9s；
//   · 小窗拖动 / 缩放：尺寸没变时只移动 group，不再每次触摸都重设 16 个子视图 frame 和场景视图 frame；
//   · setHidden 去重、宿主窗口显示状态去重、删除区置顶只在第一次显示时调用；
//   · 空闲（没开小窗 / 没拖拽）时方向巡检约 0.5s 一次，有窗口 / 交互时保持 0.25s；锁屏时 0.5s 维护循环
//     直接跳过宿主 / 场景维护，只做隐藏与收起，解锁后一次性恢复；
//   · 稳定：维护循环防重入、系统 hook 先做对象比较再查标识并减少锁屏查询、settingsIdentifier 单次 try、
//     关窗 / 停用时清理隐藏状态表与快照，避免长时间运行累积引用；
//   · 行为与 3.2.0 完全一致，不改变任何交互。
//
// 原理：在 SpringBoard 里建一个触控穿透的宿主窗口（SBFTouchPassThroughWindow，windowLevel 2001），
// 窗口里放一个 stage（方向层），所有悬浮界面（小白条、小窗、迷你小窗、选择面板、删除区、提示）都在 stage 的
// 「逻辑屏幕坐标」里排版。iOS 26/27 的 SpringBoard 窗口场景会随界面方向整体旋转（横屏时窗口坐标系本身就是
// 844×390、对用户是正的），此时 stage 不需要任何旋转（3.0.4 的「横屏整层侧着 90°」就是把已经横过来的坐标系
// 又用 90° 屏幕尺寸当逻辑尺寸、还把 stage 转了一次）。只有窗口坐标系仍是竖屏（前台 App 锁竖屏、手机物理横屏）
// 时，才把 stage 旋转 ±90°（方向表与 SBFTransformFromOrientationToOrientation 一致：3 → +90°、4 → -90°）
// 来跟随手机。横竖屏切换时换逻辑尺寸并重排，整套界面跟着方向走。
// 方向判定（3.0.5）：系统界面方向（activeInterfaceOrientation）> 前台 App 自身场景方向 > 设备物理方向（3/4）——
//   系统/前台 App 是横屏就跟随横屏；系统仍是竖屏但手机物理横过来（竖屏锁定的 App）也跟随手机横过来；
//   平放/未知（0/5）保持当前方向；每次变化把各读数打进日志（orientation sources: ...）便于排查。
// 触摸穿透：stage 是全屏普通视图，会吞掉落在空白处的触摸（屏幕就点不动了）；
// 所以 hook 宿主窗口（SBFTouchPassThroughWindow）的 hitTest：命中的是 stage 自身时返回 nil，触摸穿透到下面。
// 注意：jinsb 关闭开关时会让所有 hook 直接放行（hitTest 不再穿透），所以关闭 / 禁用时必须把宿主窗口隐藏。
// 小窗内容：把另一个 App 的 FBScene 通过 uiPresentationManager 的 presenter 托管进来，
// 再按小窗宽度等比缩放（画面真实可点、会刷新）。iPhone 类 App 的场景是「竖屏缓冲 + App 自己在里面转内容」
// （interfaceOrientationMode = 100），小窗在横屏时不去改它的缓冲尺寸，而是把画面反向转 90° 显示，
// 与 SpringBoard 自己的 SBDeviceApplicationSceneView counter rotation 一致。
// 防止黑屏：托管场景除了 FBScene.updateSettings 还要挡住 UISceneHostingActivationState 的 setForeground:NO
// 和 UIMutableApplicationSceneSettings 的 deactivationReasons，另外给 App 进程挂 RBSAssertion（失效自动重挂）防挂起。
// 3.0.7：FBScene hook 改为按场景标识（含 bundle）匹配，不再依赖 isEqual_；设置对象取不到标识时也挡掉 deactivation；
// 切到别的 App 时立刻（不等 0.9s 周期）把托管场景重新推回前台 / 清 deactivation / 清 occluded。
//
// 交互（vivo OriginOS 小窗）：
//   启动
//     · 屏幕侧边「小白条」：上下拖动移动位置（记住）；直接往屏幕里侧滑 → 应用面板跟着手指出现，
//       滑到某个图标上松手 → 直接打开该 App 的小窗（松在空白处 = 取消）
//     · 单击小白条 → 打开选择面板：3.0.5 起是**贴在屏幕角落的小巧列表**（半透明深色圆角背景，一行一个应用、小图标），
//       **先显示「最近使用」**（自动记住最近打开的 8 个 App，持久化到插件偏好），下面是「全部应用」，可上下滑动
//   小窗
//     · 内容铺满圆角白底窗口（无标题栏），窗口四周有一圈白色细边；顶部正中白色小指示条 + 三个小点
//     · 顶部正中三个小点（指示条）：按住拖动移动窗口；点按展开「关闭 / 放大 / 缩小」
//       （3.0.5 起菜单展开后点窗口内外任意非按钮处即收起，不必非得选一个；3.0.7 改为方向层统一监听点击，
//         不管点在按钮上、窗口内容、窗口外空白还是桌面，都能可靠响应——点非按钮处就回到三个小点的样子）
//     · 拖到屏幕左/右边缘松手 → 侧边挂起成迷你小窗
//     · 拖到屏幕底部删除区（出现红色「松手关闭小窗」）松手 → 关闭
//     · 按住并拖动窗口任意一条白边（左 / 右 / 上 / 下，不用长按）→ 白边立刻变粗作为反馈，松手恢复原粗细；
//       3.0.7 起宽高不再互相关联：拖左 / 右边只改宽度（左右两边同时对称变化，上下不动），
//       拖上 / 下边只改高度（上下两边同时对称变化，左右不动）；
//       3.0.8：极限判定以按住瞬间的尺寸为基准（横屏里放竖屏 App 的默认窗口 173pt 宽比横屏最小宽 287pt 小、
//       高度又正好顶到最大 355pt，原来一按一拖就会被当成越过极限，松手自动收成迷你小窗）
//     · 缩小到最小极限后继续往里拉 → 松手成迷你小窗
//     · 放大到最大极限后继续往外拉 → 松手全屏；在最大极限继续往外拉并停顿一下 → 直接全屏
//     · 关闭 / 放大(全屏) / 缩小(迷你) 三个按钮
//     · 3.0.9：App 画面始终按窗口宽度等比缩放（不再横向 / 纵向单独缩放，窗口拖成非等比后界面不会被拉变形；窗口比内容高时上下留空、比内容矮时上下居中裁掉）
//     · 3.0.9：键盘（输入法）显示在小窗里——系统键盘宿主视图按小窗宽度等比缩放并贴到小窗底部内侧（跟着窗口移动 / 缩放），收起或关窗时恢复原位
//     · 3.1.0：黑屏修复——① 系统旋转（窗口坐标系尺寸变化）时整套悬浮层暂停并隐藏宿主窗口，等系统转完再一次性重排，
//       不再和旋转动画抢窗口；② 去掉窗口阴影 / shadowPath 与全局无差别 deactivation 拦截（它们会渲染出黑色大块 / 让别的场景黑一下）；
//       ③ 切 App / 滑任务卡片 / 场景被系统暂停时用最近一帧画面盖住小窗，不再闪黑；④ 四边缩放热区加宽到 24pt、白边加粗，更好按。
//     · 3.2.0：整体修复——
//       ① 输入法真正显示在小窗里：App 画面改用 SpringBoard 自己的场景视图（SBSceneHandle.newSceneViewController），
//          并把场景句柄加入 SBSceneManager 的前台列表、给场景挂事件延迟扩展（同 MilkyWay 的做法），
//          这样 App 自己的键盘会作为场景的一部分渲染并跟着内容一起缩放，不再整条铺在屏幕底部；
//       ② 不再「应用没转它也转」：方向只跟随窗口坐标系 / 系统界面真实旋转，去掉 UIDevice 物理方向兜底；
//          前台 App 锁竖屏、手机斜过来时整套悬浮层保持竖屏不动；
//       ③ 侧边小白条更好滑出：可见小白条 10×58、透明触摸区 26×84，往屏幕里滑 12pt 就展开面板（原来 24pt）；
//       ④ 小窗内容更容易点：四边缩放热区收窄到 14pt（原来 24pt 会挡住返回键等边缘控件）、白边 4pt（按住 9pt），
//          方向层点击手势不再延迟/取消 App 的点击；顶部三点热区 72×32；
//       ⑤ 三点长按 0.3 秒即可拖动窗口（原来 0.16 秒太容易误触、也不好按）。
//   迷你小窗（贴边的小图标）
//     · 单击 → 恢复小窗；双击 → 全屏；按住拖动 → 松手吸到最近的左右边（记住位置）
//   方向
//     · 手机横屏时整套界面自动旋转到横屏逻辑尺寸（844×390）并重排；
//       小窗里的 App 场景也会请求切到横屏（App 不支持横屏时会保持竖屏比例并缩小到屏幕内）
//
// 脚本运行在 SpringBoard，重启 / respring 后失效，需要重新打开 jinsb 注入。

var FW_VERSION = "3.3.2";
var FW_ID = "com.jinsb.floatwin";
var FW_PREFIX = "fw.";
var GT_CLASS = "SBCaptureHardwareButton";
var GT_ACTION = "_captureButtonGestureRecognizerAction:";
var WIN_RADIUS = 22;
var DEFAULT_W_RATIO = 0.56;                 // 新开小窗宽度 = 逻辑屏宽 × 0.56
var MIN_W_RATIO = 0.34, MAX_W_RATIO = 0.93; // 拖边沿缩放上下限（按逻辑屏宽）
var OVER_PULL = 16;                         // 越过最小/最大极限多少 pt 生效
var HOLD_PULL = 6, HOLD_FULL_MS = 600;      // 超过最大极限再拉多少 pt 并停顿多久 → 全屏
var EDGE = 14;                              // 四边缩放热区厚度（3.2.0：14pt；24pt 会挡住返回键等边缘控件，导致「有地方点不到」）
var RIM_W = 4, RIM_W_ACTIVE = 9;            // 白边平时 4pt；按住白边调大小时加粗到 9pt，松手恢复
var HANDLE_W = 10, HANDLE_H = 58, HANDLE_PULL = 12; // 侧边小白条（可见 10×58）；HANDLE_PULL = 往屏幕里滑 12pt 就出现应用面板
var HANDLE_HIT_W = 26, HANDLE_HIT_H = 86;    // 3.2.0：小白条的透明触摸区（贴近屏幕边缘那一侧，更容易按住/滑出）
var NAV_W = 72, NAV_H = 32, NAV_TOP = 2;    // 顶部指示条热区（3.2.0 放大到 72×32，三点更好按）
var NAV_PILL_W = 40, NAV_PILL_H = 18, DOT = 4, DOT_GAP = 4; // 指示条 + 三个小点
var NAV_BTN_W = 40, NAV_BTN_H = 28, NAV_BTN_GAP = 4, NAV_BTN_TOP = 5; // 关闭/放大/缩小
var MINI = 54, MINI_ICON = 42, MINI_MARGIN = 4;
var DEL_H = 90;                             // 底部删除区高度（从逻辑屏底往上）
var DEL_WAKE = 190;                         // 窗口顶部拖到距屏底这么近就显示删除区
var HOST_TAG = 7903311, STAGE_TAG = 7903312; // 触摸穿透 hook 用：标记宿主窗口与方向层
var SCENE_COUNTER_MODE = 100;               // interfaceOrientationMode = 100：竖屏缓冲里由 App 自己转内容（iPhone 类 App）

var active = false;
var switchOn = true;
var hostFailed = false;
var host = null;          // 宿主窗口（物理竖屏坐标）
var holder = null;        // 同 host
var stage = null;         // 方向层（逻辑屏幕坐标）
var orientationReady = false;
var orientation = { iface: 1, land: false, w: 390, h: 844, rot: 0 };
var lastOrientSrc = "";
var lastPhys = null;
var handleView = null;
var handleDrag = null;
var handleYRatio = -1;
var picker = null;
var navBlank = null;       // 三个按钮展开时铺满屏幕的透明点击阻挡层（挡住宿主窗口/其它 App；点击由 stage 统一监听）
var win = null;
var gestureTargetObj = null;
var iconCache = {};
var appsCache = null;
var pendingOpen = null;
var presenterSeq = 0;
var toastView = null;
var delZone = null;
var delHot = false;
var lastDragAt = 0;
var ownSceneUpdate = 0;   // >0：这次 updateSettings 是我们自己发的，hook 原样放行
var physKey = "";         // 最近一次看到的窗口场景尺寸（"390x844" / "844x390"）
var rotHoldUntil = 0;     // 3.1.0：系统旋转过渡保护截止时间（期间不碰窗口 / 不重排 / 不推场景）
var rotHidHost = false;   // 3.1.0：旋转过渡期间是不是我们把宿主窗口临时藏起来了
var ROT_HOLD_MS = 900;    // 系统旋转动画大概 0.4~0.5s，多等一会儿再重排，避免和动画打架
var ifaceSeen = 0, ifaceSeenAt = 0; // 方向读数稳定判定（避免手机晃一下来回翻）
var shieldFrontSeen = ""; // 0.25s 巡检用：最近一次前台 App（变化时尽快盖防黑屏快照）
var handlePill = null;    // 小白条可见的白色胶囊（外层 handleView 是 26×86 透明触摸区）
var lastPickerTapAt = -1e9; // 3.3.1：选择面板里的一次点按（收起 / 选 App）后 220ms 内不触发小窗三点菜单

// ---------- 3.3.0：低占用缓存（类 / 单例 / 同一巡检周期内的读数 / 显示状态） ----------
var clsCache = {}, clsMissAt = {}; // cls(name) 结果缓存（失败也缓存 60s，不重复跨桥查找不存在的类）
var sharedCache = {};         // 系统单例缓存（sharedApplication 等）
var hostSceneRef = null;      // 宿主窗口场景（稳定对象）
var hostScreenRef = null;     // 宿主场景的屏幕对象（bounds 随方向变化，每次仍会重新读）
var tickCache = null;         // 仅在一次巡检回调内存在：同一周期内重复读数只跨桥一次
var lastHostCheckAt = -1e9;   // normalizeHost / ensureStageAttached 节流（约 2Hz）
var hostShown = false;        // 宿主窗口当前是否已显示（避免每 0.5s 重复 setHidden:NO）
var hiddenSeen = (typeof Map === "function") ? new Map() : null; // setHidden 去重表（停用 / 关窗时清空）
var frOrientAt = -1e9, frOrientVal = 0; // 前台 App 场景方向缓存（450ms）
var lowPowerAt = -1e9, lowPowerVal = false; // 低电量 / 过热状态缓存（5s）
var lockSel = "";             // 锁屏管理器实际可用的选择器
var lockAt = -1e9, lockVal = false, lockKnown = false; // 3.3.1：锁屏状态短缓存（150ms，合并相邻定时器）
var frontAt = -1e9, frontVal = null, frontKnown = false; // 3.3.1：前台 App 短缓存（150ms）
var sceneMgrsCache = null;    // 3.3.1：场景管理器列表缓存
var appsAt = 0;               // 3.3.1：应用列表缓存时间（30s 过期，新装 / 卸载后能刷新）
var lastOrientTickAt = -1e9;  // 空闲方向巡检节流
var inMaintain = false;       // 维护循环防重入
var delShown = false;         // 删除区当前是否显示（置顶只做一次）
var baseInsCacheKey = "", baseInsCacheVal = null; // 安全区缓存（随方向变化失效）
var SNAP_GAP_MS = 3500;       // 正常画面快照间隔（3.2.0 是 800ms，太费 GPU）
var SNAP_GAP_LOWPOWER_MS = 9000; // 低电量 / 过热时进一步放宽

// ---------- 基础工具 ----------
function C(name) {
  var k = String(name);
  if (Object.prototype.hasOwnProperty.call(clsCache, k)) {
    var hit = clsCache[k];
    if (hit) return hit;
    var mdt = Date.now() - (clsMissAt[k] || 0);
    if (mdt >= 0 && mdt < 60000) return null; // 3.3.1：失败缓存 60s，避免每轮跨桥重查
  }
  var v = null;
  try { v = cls(name); } catch (e) { v = null; }
  if (v) { clsCache[k] = v; clsMissAt[k] = 0; }
  else { clsCache[k] = null; clsMissAt[k] = Date.now(); }
  return v;
}
// 3.3.0：系统单例缓存（类对象本身也缓存），没拿到就下次再试
function shared(clsName, sel) {
  var k = clsName + "." + sel;
  if (Object.prototype.hasOwnProperty.call(sharedCache, k)) return sharedCache[k];
  var c = C(clsName), r = null;
  if (c) r = safe("shared:" + k, function () {
    return (typeof c[sel] === "function") ? c[sel]() : c.call(sel);
  }, null);
  if (r) sharedCache[k] = r;
  return r;
}
function tickCached(key, fn) {
  if (!tickCache) return fn();
  if (Object.prototype.hasOwnProperty.call(tickCache, key)) return tickCache[key];
  var v = fn();
  tickCache[key] = v;
  return v;
}
function beginTick() { tickCache = {}; }
function endTick() { tickCache = null; }
var errSeen = {};
function noteErr(label, e) {
  if (errSeen[label]) return;
  errSeen[label] = true;
  try { log("[FloatWin] " + label + ": " + String(e)); } catch (_) {}
}
function safe(label, fn, fallback) {
  try { return fn(); } catch (e) { noteErr(label, e); return fallback; }
}
function P(key, def) {
  try {
    var v = pref(key);
    return (v === undefined || v === null || v === "") ? def : v;
  } catch (e) { return def; }
}
function Pbool(key, def) {
  var v = P(key, def);
  if (typeof v === "string") return v === "1" || v === "true" || v === "YES";
  return !!v;
}
// 3.3.2：本地存储（NSUserDefaults，键 fw.<key>）。
// 驻留引擎（关闭 jinsb 后继续运行）里没有 setPref；jinsb 内引擎的 setPref 又只认设置列表里的 key。
// 统一用 defaults 保存插件的内部状态（recent / miniY / miniSide / handleY），两种引擎都能存住。
var residentEngine = (typeof setPref !== "function"); // 驻留引擎（脚本在 SpringBoard 里，无 setPref）
var fwDefaults = null, fwDefaultsTried = false;
function fwDefaultsObj() {
  if (fwDefaultsTried) return fwDefaults;
  fwDefaultsTried = true;
  safe("fwDefaults", function () { var D = C("NSUserDefaults"); if (D) fwDefaults = D.standardUserDefaults(); });
  return fwDefaults;
}
function storeGet(key) {
  try {
    var d = fwDefaultsObj(); if (!d) return null;
    var v = d.objectForKey_("fw." + key);
    if (v === null || v === undefined) return null;
    var s = String(v);
    return s === "" ? null : s;
  } catch (e) { return null; }
}
function storeSet(key, value) {
  try { var d = fwDefaultsObj(); if (d) d.setObject_forKey_(String(value), "fw." + key); } catch (e) {}
  if (!fwDefaultsTried) fwDefaultsTried = true; // 取不到 defaults 也不反复尝试
}
function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function toArray(ns) {
  if (!ns) return [];
  if (Array.isArray(ns)) return ns;
  var out = [];
  safe("toArray", function () {
    var n = Number(ns.count());
    for (var i = 0; i < n; i++) out.push(ns.objectAtIndex_(i));
  });
  return out;
}
function removeView(v) {
  if (v) safe("removeView", function () { v.removeFromSuperview(); });
}
function setFrame(v, f) {
  if (v) safe("setFrame", function () { v.setFrame_(f); });
}
function setHidden(v, h) {
  if (!v) return;
  h = !!h;
  if (hiddenSeen) {
    if (hiddenSeen.has(v) && hiddenSeen.get(v) === h) return; // 3.3.0：同样的显示状态不重复跨桥
    hiddenSeen.set(v, h);
  }
  safe("setHidden", function () { v.setHidden_(h); });
}
function setBg(v, c) {
  if (v) safe("setBg", function () { v.setBackgroundColor_(c); });
}
function clearColor() {
  return safe("clear", function () { return C("UIColor").clearColor(); }, null);
}
function rgba(r, g, b, a) {
  return safe("rgba", function () { return C("UIColor").colorWithRed_green_blue_alpha_(r, g, b, a); }, null);
}
function white(a) {
  return safe("white", function () { return C("UIColor").colorWithWhite_alpha_(1, a); }, null);
}
function plainView(frame, bg, radius) {
  var V = C("UIView");
  if (!V) return null;
  var v = safe("plainView", function () { return V.alloc().initWithFrame_(frame); }, null);
  if (!v) return null;
  if (bg) safe("bg", function () { v.setBackgroundColor_(bg); });
  if (radius) safe("radius", function () {
    v.layer().setCornerRadius_(radius);
    v.layer().setMasksToBounds_(true);
    v.setClipsToBounds_(true);
  });
  return v;
}
function label(frame, text, size, color, align) {
  var L = C("UILabel");
  if (!L) return null;
  var l = safe("label", function () { return L.alloc().initWithFrame_(frame); }, null);
  if (!l) return null;
  safe("labelStyle", function () {
    l.setText_(String(text));
    l.setFont_(C("UIFont").systemFontOfSize_(size));
    if (color) l.setTextColor_(color);
    l.setTextAlignment_(align || 0);
    l.setNumberOfLines_(1);
    if (l.respondsToSelector_("setAdjustsFontSizeToFitWidth:")) l.setAdjustsFontSizeToFitWidth_(true);
    l.setUserInteractionEnabled_(false);
  });
  return l;
}
function addShadow(v, opacity, radius, oy) {
  if (!v) return;
  safe("shadow", function () {
    var ly = v.layer();
    ly.setShadowColor_(rgba(0, 0, 0, 1).CGColor());
    ly.setShadowOpacity_(opacity);
    ly.setShadowRadius_(radius);
    ly.setShadowOffset_([0, oy]);
  });
}

// ---------- 物理屏幕 / 方向 / 安全区 ----------
// 屏幕尺寸：以「宿主窗口所在窗口场景」的屏幕为准，跟着界面方向走（横屏时就是 844×390）。
// 3.0.4 之前把它当成物理竖屏尺寸再交换宽高，遇到 iOS 26/27 已经横过来的窗口坐标系就换成了 390×844，
// 逻辑尺寸变回竖屏、stage 还被旋转 90° → 横屏后整套界面侧躺 90°。
function physScreen() {
  return tickCached("phys", physScreenNow);
}
function physScreenNow() {
  var b = safe("screenScene", function () {
    var sc = hostScene();
    if (!sc || !sc.respondsToSelector_("screen")) return null;
    var sn = hostScreenRef || sc.screen();
    if (!sn) return null;
    hostScreenRef = sn;
    var bb = sn.bounds();
    if (bb && Number(bb[2]) > 0 && Number(bb[3]) > 0) return [0, 0, Number(bb[2]), Number(bb[3])];
    return null;
  }, null);
  if (b) return b;
  b = safe("screenMain", function () {
    var bb = C("UIScreen").mainScreen().bounds();
    if (bb && Number(bb[2]) > 0 && Number(bb[3]) > 0) return [0, 0, Number(bb[2]), Number(bb[3])];
    return null;
  }, null);
  if (b) return b;
  b = safe("hostFrame", function () {
    var f = host.frame();
    if (f && Number(f[2]) > 0 && Number(f[3]) > 0) return [0, 0, Number(f[2]), Number(f[3])];
    return null;
  }, null);
  return b || [0, 0, 390, 844];
}
function baseInsets() {
  // 3.3.0：安全区只跟当前方向有关，按方向缓存（拖动 / 缩放每帧都会用到，不再每帧跨桥 safeAreaInsets）
  var k = orientation.iface + "|" + orientation.rot + "|" + orientation.w + "x" + orientation.h;
  if (baseInsCacheVal && baseInsCacheKey === k) return baseInsCacheVal;
  var t = 47, l = 0, b = 34, r = 0;
  if (host) safe("insets", function () {
    var v = host.safeAreaInsets();
    if (v) {
      t = Number(v[0]) || t; l = Number(v[1]) || l;
      b = Number(v[2]) || b; r = Number(v[3]) || r;
    }
  });
  if (!(t > 0)) t = 47;
  if (!(b > 0)) b = 34;
  baseInsCacheKey = k;
  baseInsCacheVal = { top: t, left: l, bottom: b, right: r };
  return baseInsCacheVal;
}
// 逻辑安全区：竖屏同真实安全区；横屏刘海在左右两侧，底部留 Home 条
function insets() {
  var b = baseInsets();
  if (!orientation.land) return b;
  var side = Math.max(47, b.top || 0);
  return { top: 6, left: side, right: side, bottom: 21 };
}
function logicalSize() { return [orientation.w, orientation.h]; }
function screenRect() { return [0, 0, orientation.w, orientation.h]; }
function targetIface() {
  if (!Pbool("rotate", true)) return 1;
  return readOrientation();
}
function angleOfIface(o) { return o === 3 ? 90 : o === 4 ? -90 : 0; }
// iface 想要的界面方向 → 逻辑尺寸 + stage 旋转角：
//   · 窗口场景坐标系已经跟着界面方向转好（横屏时 844×390、对用户是正的）→ rot = 0，逻辑尺寸 = 屏幕尺寸；
//   · 窗口场景坐标系还是竖屏（锁竖屏的 App 在前面，但手机物理横过来了）→ 逻辑尺寸取横屏 844×390，
//     stage 相对场景坐标系旋转 ±90°（3 → +90°、4 → -90°，同 SBFTransformFromOrientationToOrientation）。
function infoFor(iface) {
  var ps = physScreen();
  var coordLand = ps[2] > ps[3];
  var wantLand = (iface === 3 || iface === 4);
  var shortS = Math.min(ps[2], ps[3]), longS = Math.max(ps[2], ps[3]);
  var w = wantLand ? longS : shortS;
  var h = wantLand ? shortS : longS;
  var rot = 0;
  if (wantLand && !coordLand) {
    // 3.2.0：宿主窗口坐标系还是竖屏，但屏幕 / 前台画面确实是横屏（少数不旋转窗口的场景）→ 旋转 stage 跟随（3 → +90°、4 → -90°）
    rot = (iface === 4) ? -90 : 90;
  } else if (!wantLand && coordLand) {
    // 关闭「跟随横屏」时：坐标系已经是横屏，把 stage 反向转回物理竖屏
    var ui = uiInterfaceOrientation();
    rot = (ui === 3) ? -90 : ((ui === 4) ? 90 : 0);
  }
  return { iface: (iface === 2 ? 2 : iface), land: wantLand, w: w, h: h, rot: rot };
}
// 顺时针为 +90（UIKit 的 y 轴朝下）。3 = 手机顶边在物理左侧（Home 条在右）→ 内容顺时针 +90°。
function rotationTransform(deg) {
  if (deg === -90) return [0, -1, 1, 0, 0, 0];
  if (deg === 90) return [0, 1, -1, 0, 0, 0];
  return [1, 0, 0, 1, 0, 0];
}
function uiInterfaceOrientation() {
  return tickCached("uiO", function () {
    var o = 0;
    safe("readAppOrient", function () {
      var app = shared("UIApplication", "sharedApplication");
      if (app && app.respondsToSelector_("activeInterfaceOrientation")) o = Number(app.activeInterfaceOrientation());
    });
    if (o === 2) o = 1;
    return (o >= 1 && o <= 4) ? o : 0;
  });
}
// 前台 App 自己的场景方向：某些横屏游戏 / 强制横屏的 App 在系统界面方向读数仍是竖屏时，
// 它的场景已经是 3/4 —— 这时悬浮层要跟着屏幕里的横屏画面转，不能停在竖屏（3.0.3 横屏整层侧着就是这个原因）。
var FR_ORIENT_TTL = 450; // 3.3.0：前台 App 场景方向 450ms 查一次就够（原来每 0.25s 查一次整个场景树）
function frontSceneOrientation() {
  var now = Date.now();
  var frDt = now - frOrientAt;
  if (frDt >= 0 && frDt < FR_ORIENT_TTL) return frOrientVal;
  var o = 0;
  safe("readFrontSceneOrient", function () {
    var fb = frontAppBundle();
    if (!fb) return;
    if (win && win.bundle === fb) return; // 小窗里托管的 App 不代表整块屏幕方向
    var sc = sceneOf(fb);
    if (!sc || !sc.isValid()) return;
    var v = sceneContentOrientation(sc, sceneMode(sc) === SCENE_COUNTER_MODE);
    if (v >= 1 && v <= 4) o = v;
  });
  if (o === 2) o = 1;
  frOrientVal = o;
  frOrientAt = now;
  return o;
}
// 方向判定（3.2.0 重写）：
//   只跟随「真正发生的系统旋转」——宿主窗口场景的屏幕尺寸（physScreen：竖屏 390×844 / 横屏 844×390）
//   以及系统界面方向 activeInterfaceOrientation。**不再用 UIDevice 物理方向兜底**：前台 App 锁竖屏时
//   手机斜过来，屏幕本身并没有转，整套悬浮层和小窗内容必须保持竖屏不动（3.1.0 之前手机一斜就跟着转，
//   就是用户反馈的「应用都没转、它也反转」）。
//   · 宿主坐标系已经是横屏（844×390）：方向取系统界面方向 3/4，读不到就取前台场景方向，再不行沿用当前横屏侧；
//   · 宿主坐标系还是竖屏：正常保持竖屏；只有系统界面或前台 App 明确横屏（3/4）而窗口坐标系还没转时，
//     才把 stage 旋转 ±90° 跟随；只有手机物理倾斜、应用与系统都没转时保持竖屏不动。
function readOrientation() {
  var ps = physScreen();
  var coordLand = ps[2] > ps[3];
  var ui = uiInterfaceOrientation();
  // 3.3.0：系统界面方向已经是横屏（3/4）时结果只取决于 ui，不用再去查前台 App 场景树；其它情况照旧读
  var fr = 0, frKnown = true;
  if (ui === 3 || ui === 4) frKnown = false;
  else fr = frontSceneOrientation();
  var pick = 1;
  if (coordLand) {
    if (ui === 3 || ui === 4) pick = ui;
    else if (fr === 3 || fr === 4) pick = fr;
    else pick = (orientation.iface === 3 || orientation.iface === 4) ? orientation.iface : 3;
  } else {
    // 窗口坐标系还没转，但系统界面或前台 App 已经明确横屏（横屏游戏 / 系统不旋转窗口坐标的旧行为）→ 旋转 stage 跟随；
    // 只有物理倾斜（ui/front 都还是竖屏）时保持竖屏，不会再「应用没转它也跟着转」
    if (ui === 3 || ui === 4) pick = ui;
    else if (fr === 3 || fr === 4) pick = fr;
    else pick = 1;
  }
  var src = "coord " + Math.round(ps[2]) + "x" + Math.round(ps[3]) + ", ui " + ui + ", front " + (frKnown ? fr : "-");
  if (src !== lastOrientSrc) {
    lastOrientSrc = src;
    log("[FloatWin] orientation sources: " + src);
  }
  return pick;
}
function applyStageGeometry() {
  if (!stage) return;
  var ps = physScreen(), ls = logicalSize();
  safe("stageGeom", function () {
    stage.setTransform_([1, 0, 0, 1, 0, 0]);
    stage.setFrame_([0, 0, ls[0], ls[1]]);
    stage.setCenter_([ps[2] / 2, ps[3] / 2]);
    stage.setTransform_(rotationTransform(orientation.rot));
  });
}
// 宿主窗口必须始终是「物理竖屏坐标」：SpringBoard 在某些过渡 / 界面方向变化时可能给它加过 transform 或改过 frame，
// 一旦被动过，stage 里的整套界面就会跑到屏幕外（看起来就是「横屏后自动消失」）。每次巡检都把它掰回来。
function normalizeHost() {
  if (!host) return false;
  if (Date.now() < rotHoldUntil) return false; // 3.1.0：系统旋转动画期间不要改窗口 frame / transform
  var fixed = false;
  safe("hostNorm", function () {
    var ps = physScreen();
    var t = host.transform();
    var id = true;
    if (t && typeof t === "object" && t.length >= 6) {
      id = Math.abs(Number(t[0]) - 1) < 0.001 && Math.abs(Number(t[1])) < 0.001 &&
           Math.abs(Number(t[2])) < 0.001 && Math.abs(Number(t[3]) - 1) < 0.001 &&
           Math.abs(Number(t[4])) < 0.5 && Math.abs(Number(t[5])) < 0.5;
    }
    if (!id) { host.setTransform_([1, 0, 0, 1, 0, 0]); fixed = true; }
    var f = host.frame();
    var fok = f && Math.abs(Number(f[0])) < 0.5 && Math.abs(Number(f[1])) < 0.5 &&
              Math.abs(Number(f[2]) - ps[2]) < 0.5 && Math.abs(Number(f[3]) - ps[3]) < 0.5;
    if (!fok) { host.setFrame_([0, 0, ps[2], ps[3]]); fixed = true; }
    if (host.isHidden()) { host.setHidden_(false); hostShown = true; fixed = true; }
  });
  if (fixed) log("[FloatWin] host geometry repaired");
  return fixed;
}
// stage 必须还在宿主窗口里
function ensureStageAttached() {
  if (!stage || !holder) return;
  var ok = safe("stageAttached", function () { return !!(stage.superview() && stage.superview().isEqual_(holder)); }, true);
  if (!ok) {
    safe("stageReadd", function () { holder.addSubview_(stage); });
    log("[FloatWin] stage reattached");
  }
}
function ensureStage() {
  if (!holder) return false;
  if (!stage) {
    stage = plainView([0, 0, orientation.w, orientation.h], null, 0);
    if (!stage) return false;
    stage.setBackgroundColor_(clearColor());
    stage.setUserInteractionEnabled_(true);
    safe("stageTag", function () { stage.setTag_(STAGE_TAG); });
    // 方向层统一监听点击（3.0.7）：不管点的是三个小点、菜单按钮、窗口内容、窗口外空白还是桌面，
    // 都只经过这一个手势处理——展开 / 收起菜单、执行按钮动作都靠坐标判定，不依赖子视图各自的点击层。
    // cancelsTouchesInView = false：菜单没展开时不会影响小窗里 App 的点击。
    addGesture("UITapGestureRecognizer", FW_PREFIX + "win.stageTap", stage, function (g) {
      if (typeof g.setCancelsTouchesInView_ === "function") g.setCancelsTouchesInView_(false);
      // 3.2.0：菜单没展开时方向层的点击手势不能延迟 / 取消 App 的点击，否则小窗里有些地方会点不动
      if (typeof g.setDelaysTouchesBegan_ === "function") g.setDelaysTouchesBegan_(false);
      if (typeof g.setDelaysTouchesEnded_ === "function") g.setDelaysTouchesEnded_(false);
    });
    holder.addSubview_(stage);
    log("[FloatWin] stage ready");
  }
  applyStageGeometry();
  return true;
}

// ---------- 宿主窗口 ----------
function hostScene() {
  if (hostSceneRef) return hostSceneRef;
  var sc = safe("hostScene", function () {
    var app = shared("UIApplication", "sharedApplication");
    return app ? app.windowSceneManager().embeddedDisplayWindowScene() : null;
  }, null);
  if (sc) hostSceneRef = sc;
  return sc;
}
function isLockScreen() {
  return tickCached("locked", function () {
    var now = Date.now();
    var dt = now - lockAt;
    if (lockKnown && dt >= 0 && dt < 150) return lockVal; // 3.3.1：0.25s / 0.5s 两个定时器相邻触发时共用一次读数
    var v = false;
    safe("isLock", function () {
      var m = shared("SBLockScreenManager", "sharedInstance");
      if (!m) return;
      if (!lockSel) {
        if (m.respondsToSelector_("isUILocked")) lockSel = "isUILocked";
        else if (m.respondsToSelector_("isLockScreenActive")) lockSel = "isLockScreenActive";
      }
      if (!lockSel) return;
      v = !!m[lockSel]();
    });
    lockAt = now; lockVal = v; lockKnown = true;
    return v;
  });
}
function setHostVisible(vis) {
  if (!host) return;
  vis = !!vis;
  if (hostShown === vis) return; // 3.3.0：状态没变就不跨桥重复 setHidden:
  hostShown = vis;
  safe("hostVisible", function () { host.setHidden_(!vis); });
}
function ensureHost() {
  if (!active || !switchOn || hostFailed) return false;
  if (holder) { setHostVisible(true); return true; }
  var scene = hostScene();
  if (!scene) return false;
  var TW = C("SBFTouchPassThroughWindow");
  var h = null;
  if (TW) h = safe("hostTW", function () {
    return TW.alloc().initWithWindowScene_role_debugName_(scene, null, "FloatWin");
  }, null);
  if (!h) {
    hostFailed = true;
    log("[FloatWin] host window unavailable (SBFTouchPassThroughWindow)");
    return false;
  }
  var ps = physScreen();
  var ok = safe("hostSetup", function () {
    h.setHidden_(true);
    whenGone(h, "setHidden:", 1);
    h.setWindowLevel_(2001);
    if (h.respondsToSelector_("setOverrideUserInterfaceStyle:")) h.setOverrideUserInterfaceStyle_(1);
    h.setBackgroundColor_(clearColor());
    // 3.1.0：宿主窗口必须彻底透明（不透明窗口在系统旋转 / 切换器快照里会被画成一整块黑色）
    if (h.respondsToSelector_("setOpaque:")) h.setOpaque_(false);
    h.setClipsToBounds_(true);
    safe("hostLayerClear", function () {
      var ly = h.layer();
      if (!ly) return;
      if (ly.respondsToSelector_("setOpaque:")) ly.setOpaque_(false);
      if (ly.respondsToSelector_("setBackgroundColor:")) ly.setBackgroundColor_(clearColor().CGColor());
    });
    h.setFrame_([0, 0, ps[2], ps[3]]);
    safe("hostTag", function () { h.setTag_(HOST_TAG); });
    h.setHidden_(false);
    return true;
  }, false);
  if (!ok) {
    hostFailed = true;
    setHidden(h, true);
    log("[FloatWin] host setup failed");
    return false;
  }
  host = h;
  holder = h;
  hostShown = true;
  baseInsCacheVal = null;
  lastPhys = ps;
  if (!orientationReady) {
    orientation = infoFor(targetIface());
    orientationReady = true;
  }
  if (!ensureStage()) { hostFailed = true; log("[FloatWin] stage unavailable"); return false; }
  log("[FloatWin] host ready " + ps[2] + "x" + ps[3] + " (" + (orientation.land ? "landscape" : "portrait") + " " + orientation.w + "x" + orientation.h + ")");
  return true;
}

// ---------- 横竖屏切换 ----------
function physKeyNow() {
  var ps = physScreen();
  return Math.round(ps[2]) + "x" + Math.round(ps[3]);
}
// 3.1.0：系统旋转过渡保护
//   SpringBoard 的窗口场景在横竖屏切换时会整体旋转（窗口坐标系 390x844 ↔ 844x390），旋转动画大约 0.4~0.5s。
//   以前这里 0.25s 就检测到尺寸变化、立刻 normalizeHost + 旋转 stage + 重排小窗，正好和系统的旋转动画抢窗口，
//   会被系统当成一张巨大的黑色快照卡片盖在屏幕上（横一下出黑色大块的直接原因）。
//   现在：检测到窗口场景尺寸变化 → 暂停整套悬浮层（宿主窗口先藏起来）→ 等系统转完（ROT_HOLD_MS）→ 一次性重排并显示。
//   纯物理方向变化（前台 App 锁竖屏、系统没转）不涉及系统动画，只做 300ms 稳定判定后直接旋转 stage。
function checkOrientation(force) {
  var now = Date.now();
  var pk = physKeyNow();
  var settled = false;
  if (pk !== physKey) {
    if (physKey) {
      rotHoldUntil = now + ROT_HOLD_MS;
      if (host && !host.isHidden()) { setHostVisible(false); rotHidHost = true; }
      log("[FloatWin] system rotation " + physKey + " -> " + pk + " (overlay paused)");
    }
    physKey = pk;
  }
  if (now < rotHoldUntil) return false;
  if (rotHidHost) {
    rotHidHost = false;
    settled = true;
    if (active && switchOn) setHostVisible(true);
    log("[FloatWin] system rotation settled");
  }
  // 3.3.0：宿主 / stage 巡检节流到约 2Hz（原来 0.25s 一次 + 0.5s 再重复一次），force 时立即执行
  var nowH = Date.now();
  var hostDt = nowH - lastHostCheckAt;
  if (force || hostDt < 0 || hostDt >= 300) {
    lastHostCheckAt = nowH;
    normalizeHost();
    ensureStageAttached();
  }
  var iface = targetIface();
  if (!orientationReady) {
    orientation = infoFor(iface);
    orientationReady = true;
    ifaceSeen = iface; ifaceSeenAt = now;
    applyStageGeometry();
    return false;
  }
  if (iface !== ifaceSeen) { ifaceSeen = iface; ifaceSeenAt = now; }
  if (!force && iface !== orientation.iface && now - ifaceSeenAt < 300) return false; // 方向读数稳定 300ms 再切
  var next = infoFor(iface);
  // 不只是 iface 变了要重排：窗口坐标系从竖屏变成横屏（或反过来）时，同理也要换 rot / 逻辑尺寸
  if (next.iface === orientation.iface && next.rot === orientation.rot &&
      next.w === orientation.w && next.h === orientation.h) {
    if (settled) {
      // 刚结束系统旋转：方向可能没变（比如同一方向），把几何 / 窗口 / 面板重新对齐一次
      var ps2 = physScreen();
      lastPhys = ps2;
      safe("hostResize", function () { if (holder) holder.setFrame_([0, 0, ps2[2], ps2[3]]); });
      applyStageGeometry();
      layoutHandle();
      if (picker) { closePicker(); openPicker(); }
      if (win) {
        if (win.mode === "win") {
          refreshSceneMetrics(win);
          setSceneViewFrames(win);
          layoutWindow(win, frameFromRel(win), true);
        } else {
          layoutMini(win);
        }
      }
    }
    return false;
  }
  orientation = next;
  if (toastView) { removeView(toastView); toastView = null; }
  if (delZone) { removeView(delZone); delZone = null; }
  delHot = false;
  handleDrag = null;
  if (win) {
    if (win.resize) setRimWidth(win, false);
    win.drag = null; win.resize = null; win.resizeSeq = (win.resizeSeq || 0) + 1;
  }
  if (!stage) return false;
  applyStageGeometry();
  log("[FloatWin] orientation " + orientation.iface + " " + (orientation.land ? "landscape" : "portrait") + " " + orientation.w + "x" + orientation.h + (lastOrientSrc ? " (" + lastOrientSrc + ")" : ""));
  ensureHandle();
  layoutHandle();
  if (picker) { closePicker(); openPicker(); }
  if (win) {
    if (win.mode === "win") {
      if (win.navOpen) closeNav(win);
      if (!win.releasing) {
        applySceneOrientation(win, orientation.iface, true);
        refreshSceneMetrics(win);
        layoutWindow(win, frameFromRel(win), true);
        saveRel(win);
        setSceneViewFrames(win);
      }
    } else {
      layoutMini(win);
    }
  }
  // 3.3.1：方向切换时物理尺寸可能也变了（系统旋转后坐标系换向），同步 lastPhys，
  // 避免 0.5s 维护循环把刚排好的这套再重排一遍 / 把刚重建的面板再关开一次
  lastPhys = physScreen();
  return true;
}

// ---------- 提示 ----------
function showToast(text) {
  if (!holder || !stage) return;
  if (toastView) { removeView(toastView); toastView = null; }
  var ls = logicalSize(), ins = insets();
  var w = Math.min(ls[0] - 48, 310), h = 36;
  var v = null;
  safe("toastBuild", function () {
    v = C("UIView").alloc().initWithFrame_([(ls[0] - w) / 2, ins.top + 10, w, h]);
    v.setBackgroundColor_(rgba(0.05, 0.06, 0.08, 0.86));
    v.setUserInteractionEnabled_(false);
    v.layer().setCornerRadius_(h / 2);
    v.setClipsToBounds_(true);
    var l = label([10, 0, w - 20, h], text, 13, white(0.96), 1);
    if (l) v.addSubview_(l);
    stage.addSubview_(v);
  });
  if (!v) return;
  toastView = v;
  var mine = v;
  after(1.9, function () {
    if (toastView === mine) { removeView(mine); toastView = null; }
  });
}

// ---------- 手势（脚本不能建 ObjC 子类：借用 SpringBoard 已有对象当 target，再 hook 它的 action） ----------
function gestureTarget() {
  if (!gestureTargetObj) {
    var T = C(GT_CLASS);
    gestureTargetObj = T ? safe("gtarget", function () { return T.alloc().init(); }, null) : null;
    if (!gestureTargetObj) log("[FloatWin] gesture target unavailable: " + GT_CLASS);
  }
  return gestureTargetObj;
}
function addGesture(kind, name, view, configure) {
  var Cls = C(kind);
  var target = gestureTarget();
  if (!Cls || !view || !target) return null;
  var g = safe("addGesture", function () {
    return Cls.alloc().initWithTarget_action_(target, GT_ACTION);
  }, null);
  if (!g) return null;
  return safe("gestureSetup", function () {
    g.setName_(name);
    if (configure) configure(g);
    view.addGestureRecognizer_(g);
    return g;
  }, null);
}
function gState(g) {
  return safe("gState", function () { return Number(g.state()); }, 0);
}
// 所有手势坐标统一换算到 stage（逻辑屏幕坐标），横屏时也能直接按 844×390 计算
function gPoint(g) {
  return safe("gPoint", function () {
    var p = g.locationInView_(stage || holder);
    return [Number(p[0]), Number(p[1])];
  }, [0, 0]);
}
safe("gestureHook", function () {
  hook(GT_CLASS, GT_ACTION, function (self, orig, sender) {
    var name = "";
    try { name = String(sender.name()); } catch (e) { name = ""; }
    if (!name || name.indexOf(FW_PREFIX) !== 0) return orig(sender);
    safe("gestureDispatch", function () { dispatchGesture(name, sender); });
  });
});
// 触摸穿透：stage 铺满整个逻辑屏，默认会把落在空白处的触摸算成命中自己 → 触摸被吞，整个屏幕点不动。
// 宿主窗口（SBFTouchPassThroughWindow）本身的 hitTest 只穿透「命中的是窗口自己」的情况；
// 这里再拦一层：如果 orig 命中的是 stage 本身（没落到任何控件上），返回 nil 让它穿透到下面的 App/桌面。
// 只对主线程、每次触摸各窗口一次，开销很小。命中控件（小白条/小窗/面板等）时原样返回。
safe("stageHitHook", function () {
  hook("SBFTouchPassThroughWindow", "hitTest:withEvent:", function (self, orig, point, event) {
    var hit = orig(point, event);
    if (!hit) return hit;
    try {
      if (self === host || Number(self.tag()) === HOST_TAG) {
        var ht = Number(hit.tag());
        if (ht === STAGE_TAG || ht === HOST_TAG) {
          // 菜单展开时：空白处也要拦住（让点击落到 stage 的方向层点击手势上，可靠收起菜单），不能穿透给下面的 App
          if (win && win.navOpen && stage) return stage;
          return null; // 命中方向层空白（或窗口自己）→ 穿透
        }
      }
    } catch (e) {}
    return hit;
  });
});
function dispatchGesture(name, g) {
  if (name === FW_PREFIX + "handle.drag") { handleDragGesture(g); return; }
  if (name === FW_PREFIX + "handle.tap") {
    if (gState(g) === 3) openPicker();
    return;
  }
  if (name === FW_PREFIX + "win.edgeL") { edgeDrag(g, "left"); return; }
  if (name === FW_PREFIX + "win.edgeR") { edgeDrag(g, "right"); return; }
  if (name === FW_PREFIX + "win.edgeT") { edgeDrag(g, "top"); return; }
  if (name === FW_PREFIX + "win.edgeB") { edgeDrag(g, "bottom"); return; }
  if (name === FW_PREFIX + "win.stageTap") { stageTap(g); return; }
  if (name === FW_PREFIX + "win.nav.drag") { navDrag(g); return; }
  if (name === FW_PREFIX + "win.miniDrag") { miniDrag(g); return; }
  if (name === FW_PREFIX + "win.miniTap") { miniTap(g); return; }
  if (name === FW_PREFIX + "win.miniDouble") { miniDouble(g); return; }
  if (name.indexOf(FW_PREFIX + "pick.") === 0) {
    pickerGesture(name.substring((FW_PREFIX + "pick.").length), g);
    return;
  }
}

// ---------- 应用列表与图标 ----------
function appObject(bundle) {
  return safe("appObject", function () {
    var ctrl = shared("SBApplicationController", "sharedInstance");
    return ctrl ? ctrl.applicationWithBundleIdentifier_(bundle) : null;
  }, null);
}
function appName(bundle) {
  var a = appObject(bundle);
  if (a) {
    var n = safe("appName", function () { return String(a.displayName()); }, "");
    if (n && n !== "null" && n !== "undefined") return n;
  }
  return bundle;
}
function iconFor(bundle) {
  if (Object.prototype.hasOwnProperty.call(iconCache, bundle)) return iconCache[bundle];
  var img = safe("icon", function () {
    var UI = C("UIImage");
    if (!UI) return null;
    var im = UI.call("_applicationIconImageForBundleIdentifier:format:scale:", bundle, 2, 3);
    if (!im) im = UI.call("_applicationIconImageForBundleIdentifier:format:", bundle, 2);
    return im;
  }, null);
  if (img) iconCache[bundle] = img; // 3.3.1：取不到图标不缓存 null，下次打开面板还能重试
  return img || null;
}
function iconView(bundle, size) {
  var img = iconFor(bundle);
  if (img) {
    var iv = safe("iconView", function () {
      var v = C("UIImageView").alloc().initWithFrame_([0, 0, size, size]);
      v.setImage_(img);
      v.setContentMode_(1);
      v.setUserInteractionEnabled_(false);
      v.layer().setCornerRadius_(size * 0.225);
      v.layer().setMasksToBounds_(true);
      v.setClipsToBounds_(true);
      return v;
    }, null);
    if (iv) return iv;
  }
  var tile = null;
  safe("iconTile", function () {
    tile = C("UIView").alloc().initWithFrame_([0, 0, size, size]);
    tile.setBackgroundColor_(rgba(0.25, 0.45, 0.95, 0.9));
    tile.setUserInteractionEnabled_(false);
    tile.layer().setCornerRadius_(size * 0.225);
    tile.setClipsToBounds_(true);
    var l = label([0, 0, size, size], appName(bundle).substring(0, 1), size * 0.45, white(1), 1);
    if (l) tile.addSubview_(l);
  });
  return tile;
}
function allApps() {
  var nowA = Date.now();
  var aDt = nowA - appsAt;
  if (appsCache && aDt >= 0 && aDt < 30000) return appsCache; // 3.3.1：30s 过期，新装 / 卸载 App 后能刷新
  var res = [], seen = {};
  safe("listWS", function () {
    var ws = shared("LSApplicationWorkspace", "defaultWorkspace");
    if (!ws) return;
    var list = toArray(ws.allInstalledApplications());
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var type = safe("type", function () { return String(p.applicationType()); }, "");
      if (type && type !== "User") continue;
      var id = safe("id", function () { return String(p.applicationIdentifier()); }, "");
      if (!id || id === "null" || id === "com.apple.springboard" || seen[id]) continue;
      var nm = safe("nm", function () { return String(p.localizedName()); }, id);
      if (!nm || nm === "null" || nm === "undefined") nm = id;
      seen[id] = true;
      res.push({ id: id, name: nm });
    }
  });
  if (!res.length) safe("listSB", function () {
    var ctrl = shared("SBApplicationController", "sharedInstance");
    if (!ctrl) return;
    var list = toArray(ctrl.allApplications());
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (safe("hidden", function () { return !!a.hasHiddenTag(); }, true)) continue;
      if (safe("internal", function () { return !!a.isInternalApplication(); }, false)) continue;
      if (safe("uninst", function () { return !!a.isUninstalled(); }, false)) continue;
      var id2 = safe("id2", function () { return String(a.bundleIdentifier()); }, "");
      if (!id2 || id2 === "null" || id2 === "com.apple.springboard" || seen[id2]) continue;
      seen[id2] = true;
      res.push({ id: id2, name: appName(id2) });
    }
  });
  res.sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
  appsCache = res;
  appsAt = nowA;
  log("[FloatWin] app list: " + res.length);
  return res;
}
function frontAppBundle() {
  return tickCached("frontApp", function () {
    var now = Date.now();
    var dt = now - frontAt;
    if (frontKnown && dt >= 0 && dt < 150) return frontVal; // 3.3.1：相邻定时器共用一次前台读数
    var v = frontAppBundleNow();
    frontAt = now; frontVal = v; frontKnown = true;
    return v;
  });
}
function frontAppBundleNow() {
  return safe("frontApp", function () {
    var app = shared("UIApplication", "sharedApplication");
    if (app && app.respondsToSelector_("_accessibilityFrontMostApplication")) {
      var b0 = bundleOfDisplay(app._accessibilityFrontMostApplication());
      if (b0) return b0;
    }
    var ctrl = shared("SBApplicationController", "sharedInstance");
    if (ctrl && ctrl.respondsToSelector_("frontmostApplication")) {
      var b1 = bundleOfDisplay(ctrl.frontmostApplication());
      if (b1) return b1;
    }
    return null;
  }, null);
}
function bundleOfDisplay(display) {
  return safe("bundleOfDisplay", function () {
    if (!display) return null;
    if (display.respondsToSelector_("bundleIdentifier")) {
      var b = String(display.bundleIdentifier() || "");
      if (b && b !== "com.apple.springboard" && b !== "null") return b;
    }
    if (display.respondsToSelector_("application")) {
      var a = display.application();
      if (a && a.respondsToSelector_("bundleIdentifier")) {
        var b2 = String(a.bundleIdentifier() || "");
        if (b2 && b2 !== "com.apple.springboard" && b2 !== "null") return b2;
      }
    }
    return null;
  }, null);
}

// ---------- 贴在屏幕侧边的「小白条」（vivo 侧边栏入口） ----------
function handlePrefRatio() {
  var sv = storeGet("handleY"); // 3.3.2：小白条位置存在本地（设置页滑杆的值在 onPrefs 时同步过来）
  var v = Number(sv !== null ? sv : P("handleY", 50));
  if (!isFinite(v)) v = 50;
  return clamp(v / 100, 0, 1);
}
var lastPrefHandle = null;
function syncHandleSetting() { // 3.3.2：设置页改了 handleY 滑杆 → 覆盖本地值（其它设置变化不影响本地拖动结果）
  var hv = Number(P("handleY", 50)); if (!isFinite(hv)) return;
  if (lastPrefHandle === null) { lastPrefHandle = hv; return; }
  if (hv !== lastPrefHandle) { lastPrefHandle = hv; storeSet("handleY", hv); }
}
function handleBounds() {
  var ls = logicalSize(), ins = insets();
  var topMin = ins.top + 6;
  var topMax = Math.max(topMin, ls[1] - ins.bottom - 6 - HANDLE_H);
  return { w: ls[0], h: ls[1], topMin: topMin, topMax: topMax };
}
function handleTop() {
  if (handleYRatio < 0) handleYRatio = handlePrefRatio();
  var b = handleBounds();
  return b.topMin + clamp(handleYRatio, 0, 1) * (b.topMax - b.topMin);
}
function setHandleTop(top) {
  var b = handleBounds();
  var t = clamp(top, b.topMin, b.topMax);
  handleYRatio = (b.topMax > b.topMin) ? clamp((t - b.topMin) / (b.topMax - b.topMin), 0, 1) : 0.5;
  layoutHandle();
}
function ensureHandle() {
  if (!active || !switchOn || hostFailed || !holder || !stage) return;
  if (!Pbool("showHandle", true)) {
    if (handleView) { removeView(handleView); handleView = null; }
    handlePill = null;
    handleDrag = null;
    return;
  }
  if (!handleView) {
    var v = null;
    safe("handleBuild", function () {
      // 3.2.0：外层是 26×86 的透明触摸区（贴边那一侧，手指更容易按住）；里面是可看见的 10×58 白色胶囊
      v = C("UIView").alloc().initWithFrame_([0, 0, HANDLE_HIT_W, HANDLE_HIT_H]);
      v.setBackgroundColor_(clearColor());
      v.setUserInteractionEnabled_(true);
      v.setClipsToBounds_(false);
      handlePill = C("UIView").alloc().initWithFrame_([0, 0, HANDLE_W, HANDLE_H]);
      handlePill.setBackgroundColor_(white(0.97));
      handlePill.setUserInteractionEnabled_(false);
      handlePill.layer().setCornerRadius_(HANDLE_W / 2);
      handlePill.setClipsToBounds_(false);
      addShadow(handlePill, 0.22, 4, 1);
      v.addSubview_(handlePill);
      // 按住小白条直接拖：往屏幕里侧滑 12pt → 应用面板跟着手指出现，滑到图标上松手即打开；
      // 上下拖 → 移动小白条位置
      addGesture("UIPanGestureRecognizer", FW_PREFIX + "handle.drag", v);
      // 单击：打开选择面板（网格，可滚动）
      addGesture("UITapGestureRecognizer", FW_PREFIX + "handle.tap", v);
      stage.addSubview_(v);
    });
    handleView = v;
    if (v) log("[FloatWin] handle ready");
  }
  layoutHandle();
}
function layoutHandle() {
  if (!handleView) return;
  var b = handleBounds();
  var left = Pbool("handleLeft", false);
  var x = left ? 0 : b.w - HANDLE_HIT_W;
  // 透明触摸区以可见胶囊为中心上下各多留 14pt
  var pad = (HANDLE_HIT_H - HANDLE_H) / 2;
  var top = clamp(handleTop() - pad, b.topMin - pad, b.topMax + pad);
  setFrame(handleView, [x, top, HANDLE_HIT_W, HANDLE_HIT_H]);
  if (handlePill) {
    setFrame(handlePill, [left ? 0 : HANDLE_HIT_W - HANDLE_W, (HANDLE_HIT_H - HANDLE_H) / 2, HANDLE_W, HANDLE_H]);
    safe("handleRadius", function () { handlePill.layer().setCornerRadius_(HANDLE_W / 2); });
  }
}
function saveHandlePos() {
  safe("saveHandleY", function () {
    if (handleYRatio < 0) return;
    var pct = Math.round(clamp(handleYRatio, 0, 1) * 100);
    storeSet("handleY", pct); // 3.3.2：两种引擎都存本地
    if (!residentEngine) setPref("handleY", pct); // jinsb 内引擎额外写设置（设置页滑杆同步）；驻留引擎没有 setPref
  });
}
// 小白条拖动（不用长按）：
//   · 往屏幕里侧滑 ≥ HANDLE_PULL → 应用面板跟着手指出现，滑到某个图标上松手 → 直接打开该 App 的小窗；
//     松在空白处 → 取消并收起面板
//   · 上下拖（水平位移不大）→ 移动小白条，松手记住位置
function handleDragGesture(g) {
  if (!handleView || !active) return;
  var st = gState(g);
  if (st === 1) {
    handleDrag = { pt: gPoint(g), top: handleTop(), mode: "" };
    return;
  }
  var d = handleDrag;
  if (!d) return;
  if (st === 4 || st === 5) {
    if (d.mode === "pull") closePicker();
    else if (d.mode === "move") saveHandlePos();
    handleDrag = null;
    return;
  }
  if (st !== 2 && st !== 3) return;
  var p = gPoint(g);
  var left = Pbool("handleLeft", false);
  var inward = left ? (p[0] - d.pt[0]) : (d.pt[0] - p[0]);
  var dy = p[1] - d.pt[1];
  if (!d.mode) {
    // 3.2.0：往屏幕里滑 12pt（且比上下偏移更明显）就展开面板，比原来 24pt 更容易滑出
    if (inward >= HANDLE_PULL && inward >= Math.abs(dy) * 0.55) {
      d.mode = "pull";
      openPicker({ interactive: true });
      if (picker) pickerDragMove(p);
    } else if (Math.abs(dy) >= 6 && inward < HANDLE_PULL) {
      d.mode = "move";
    }
  }
  if (d.mode === "pull") {
    if (picker) pickerDragMove(p);
  } else if (d.mode === "move") {
    setHandleTop(d.top + dy);
  }
  if (st === 3) {
    handleDrag = null;
    if (d.mode === "pull") {
      var chosen = picker ? picker.hlApp : null;
      closePicker();
      if (chosen) openWindow(chosen.id);
    } else if (d.mode === "move") {
      saveHandlePos();
      log("[FloatWin] handle moved to y=" + Math.round(handleTop()));
    }
  }
}

// ---------- 选择 App 面板 ----------
// 3.0.5：贴在屏幕角落的小巧列表（不再是 3 列大图标网格）：
//   · 面板有半透明深色背景（圆角 + 细边框），压在聊天/键盘上也能看清；
//   · 一行一个应用（小图标 24pt + 名称），面板宽 152pt（横屏 168pt），贴在小白色条那一侧的屏幕角落（上角，距边 8pt）；
//   · 先显示「最近使用」（最多 8 个，记住最近打开过的 App），再显示「全部应用」（不含已列在最近里的）；
//   · 可上下滑动；从侧边小白条直接侧滑出来的交互模式下，手指滑到哪一行松手就打开哪个 App。
function recentIds() {
  var raw = "";
  safe("recentRead", function () {
    var sv = storeGet("recent"); // 3.3.2：recent 不在设置列表里，setPref 写不进去，改存本地
    raw = sv !== null ? sv : String(P("recent", "") || "");
  });
  var out = [], seen = {};
  var parts = raw.split("|");
  for (var i = 0; i < parts.length && out.length < 8; i++) {
    var id = parts[i];
    if (!id || seen[id]) continue;
    seen[id] = true;
    out.push(id);
  }
  return out;
}
function rememberRecent(bundle) {
  if (!bundle) return;
  var ids = recentIds().filter(function (x) { return x !== bundle; });
  ids.unshift(bundle);
  if (ids.length > 8) ids = ids.slice(0, 8);
  safe("recentSave", function () { storeSet("recent", ids.join("|")); }); // 3.3.2：改存本地（两种引擎通用）
}
function pickerApps() {
  var all = allApps(), map = {};
  for (var i = 0; i < all.length; i++) map[all[i].id] = all[i];
  var recent = [], used = {};
  var ids = recentIds();
  for (var j = 0; j < ids.length; j++) {
    var a = map[ids[j]];
    if (a && !used[a.id]) { recent.push(a); used[a.id] = true; }
  }
  var others = [];
  for (var k = 0; k < all.length; k++) if (!used[all[k].id]) others.push(all[k]);
  return { recent: recent, others: others };
}
// opts.interactive = true：从侧边小白条直接滑出来的「滑到哪行松手就打开」模式（面板不滚动，由手指拖动定位）
function openPicker(opts) {
  if (!active || !ensureHost() || !stage) return;
  var interactive = !!(opts && opts.interactive);
  if (picker) {
    // 3.3.1：已有静态面板时再从小白条侧滑 → 换成跟随手指的拖选面板；其它情况保持原样
    if (interactive && !picker.interactive) closePicker();
    else return;
  }
  if (win && win.navOpen) closeNav(win);
  var ls = logicalSize(), ins = insets();
  var overlay = null;
  safe("pickOverlay", function () { overlay = C("UIView").alloc().initWithFrame_([0, 0, ls[0], ls[1]]); });
  if (!overlay) return;
  overlay.setBackgroundColor_(clearColor());   // 遮罩透明：不压暗、不挡桌面
  overlay.setUserInteractionEnabled_(true);
  // 空白点击层在面板下面：点面板外的空白会命中它并关闭面板
  var dismiss = null;
  safe("pickDismiss", function () { dismiss = C("UIView").alloc().initWithFrame_([0, 0, ls[0], ls[1]]); });
  if (dismiss) {
    dismiss.setBackgroundColor_(clearColor());
    dismiss.setUserInteractionEnabled_(true);
    addGesture("UITapGestureRecognizer", FW_PREFIX + "pick.blank", dismiss);
    overlay.addSubview_(dismiss);
  }

  // 小巧的角落列表：一行一个应用
  var panelW = Math.min(orientation.land ? 168 : 152, ls[0] - 24);
  var sideLeft = Pbool("handleLeft", false);
  var panelX = sideLeft ? (ins.left + 8) : (ls[0] - ins.right - 8 - panelW);
  var titleH = 28;
  var padX = 8, rowH = 36, headerH = 20, iconS = 24;
  var cellW = panelW - padX * 2;
  var apps = pickerApps();
  var usableH = ls[1] - ins.top - ins.bottom - 16;
  var total = 4;
  if (apps.recent.length) total += headerH + apps.recent.length * rowH + 2;
  total += headerH + Math.max(1, apps.others.length) * rowH;
  total += 4;
  var maxScrollH = Math.max(120, Math.min(usableH - titleH, Math.round(usableH * 0.62)));
  var scrollH = Math.min(maxScrollH, Math.max(44, total));
  var panelH = titleH + scrollH;
  // 单击打开：贴屏幕角落（上角）；从小白条直接侧滑出来：纵向贴着小白条当前位置，手指滑过去就能直接选
  var maxPanelY = Math.max(ins.top + 8, ls[1] - ins.bottom - 8 - panelH);
  var panelY = interactive
    ? clamp(handleTop() + HANDLE_H / 2 - panelH / 2, ins.top + 8, maxPanelY)
    : (ins.top + 8);

  var panel = null;
  safe("pickPanel", function () { panel = C("UIView").alloc().initWithFrame_([panelX, panelY, panelW, panelH]); });
  if (!panel) { removeView(overlay); return; }
  panel.setUserInteractionEnabled_(true);
  safe("pickPanelBg", function () {
    panel.setBackgroundColor_(rgba(0.09, 0.10, 0.13, 0.80));
    var ly = panel.layer();
    ly.setCornerRadius_(16);
    ly.setBorderWidth_(0.5);
    ly.setBorderColor_(rgba(1, 1, 1, 0.18).CGColor());
    panel.setClipsToBounds_(true);
  });
  overlay.addSubview_(panel);

  var title = label([12, 2, panelW - 44, 24], "小窗应用", 12.5, white(0.92), 0);
  if (title) panel.addSubview_(title);

  var close = roundButton(panelW - 28, 3, 22, "×", 13);
  if (close) {
    addGesture("UITapGestureRecognizer", FW_PREFIX + "pick.close", close);
    panel.addSubview_(close);
  }

  // 应用列表：UIScrollView 纵向滚动（章节标题 + 单列行）
  var scroll = safe("pickScroll", function () {
    var s = C("UIScrollView").alloc().initWithFrame_([0, titleH, panelW, scrollH]);
    if (!s) return null;
    s.setBackgroundColor_(clearColor());
    s.setUserInteractionEnabled_(true);
    s.setScrollEnabled_(true);
    s.setShowsVerticalScrollIndicator_(true);
    s.setAlwaysBounceVertical_(true);
    s.setBounces_(true);
    s.setDelaysContentTouches_(false);
    panel.addSubview_(s);
    return s;
  }, null);
  if (!scroll) {
    scroll = safe("pickPlain", function () {
      var s = C("UIView").alloc().initWithFrame_([0, titleH, panelW, scrollH]);
      if (!s) return null;
      s.setBackgroundColor_(clearColor());
      s.setUserInteractionEnabled_(true);
      s.setClipsToBounds_(true);
      panel.addSubview_(s);
      return s;
    }, null);
  }
  if (!scroll) return;

  picker = {
    overlay: overlay, card: panel, scroll: scroll,
    list: apps.recent.concat(apps.others), recent: apps.recent.slice(), others: apps.others.slice(),
    cardW: panelW, cardH: panelH, cardX: panelX, cardY: panelY,
    titleH: titleH, gridTop: 0, gridH: scrollH,
    padX: padX, cellW: cellW, cellH: rowH, headerH: headerH, iconS: iconS,
    cols: 1, cells: [], cellFrames: [], contentH: total,
    interactive: interactive, offY: 0,
    hlIdx: -1, hlCell: null, hlApp: null
  };
  stage.addSubview_(overlay);
  safe("pickFront", function () { stage.bringSubviewToFront_(overlay); });
  fillPickerGrid();
  if (interactive) {
    safe("pickNoScroll", function () {
      if (scroll.respondsToSelector_("setScrollEnabled:")) scroll.setScrollEnabled_(false);
    });
  }
  log("[FloatWin] picker opened (" + picker.list.length + " apps, " + picker.recent.length + " recent" + (interactive ? ", drag select" : "") + ")");
}
// 拖动选择模式：高亮手指所在的那一行
function setPickerHighlight(idx) {
  var pk = picker;
  if (!pk) return;
  if (pk.hlIdx === idx) return;
  if (pk.hlCell) {
    safe("pickHlOff", function () {
      pk.hlCell.setBackgroundColor_(clearColor());
      pk.hlCell.layer().setCornerRadius_(0);
    });
  }
  pk.hlIdx = idx;
  pk.hlCell = (idx >= 0 && idx < pk.cells.length) ? pk.cells[idx] : null;
  pk.hlApp = (idx >= 0 && idx < pk.list.length) ? pk.list[idx] : null;
  if (pk.hlCell) {
    safe("pickHlOn", function () {
      pk.hlCell.setBackgroundColor_(rgba(1, 1, 1, 0.22));
      pk.hlCell.layer().setCornerRadius_(10);
    });
  }
}
// 拖动选择模式：手指移动时更新高亮（靠近列表上下边缘自动滚动）
function pickerDragMove(p) {
  var pk = picker;
  if (!pk || !pk.interactive || !p) return;
  var top = pk.cardY + pk.titleH, bottom = top + pk.gridH;
  var maxOff = Math.max(0, pk.contentH - pk.gridH);
  var off = pk.offY || 0, no = off;
  if (p[1] < top + 30 && off > 0) no = Math.max(0, off - 14);
  else if (p[1] > bottom - 30 && off < maxOff) no = Math.min(maxOff, off + 14);
  if (no !== off) {
    pk.offY = no;
    safe("pickOff", function () {
      if (pk.scroll.respondsToSelector_("setContentOffset:")) pk.scroll.setContentOffset_([0, no]);
    });
  }
  var hit = -1;
  if (p[0] >= pk.cardX && p[0] <= pk.cardX + pk.cardW && p[1] >= top && p[1] <= bottom) {
    for (var i = 0; i < pk.cellFrames.length; i++) {
      var f = pk.cellFrames[i];
      if (!f) continue;
      var cx = pk.cardX + f[0], cy = top + f[1] - pk.offY;
      if (p[0] >= cx && p[0] <= cx + f[2] && p[1] >= cy && p[1] <= cy + f[3]) { hit = i; break; }
    }
  }
  setPickerHighlight(hit);
}
function roundButton(x, y, size, text, fontSize) {
  var v = null;
  safe("makeButton", function () {
    v = C("UIView").alloc().initWithFrame_([x, y, size, size]);
    v.setBackgroundColor_(rgba(1, 1, 1, 0.16));
    v.setUserInteractionEnabled_(true);
    v.layer().setCornerRadius_(size / 2);
    v.setClipsToBounds_(true);
    var l = label([0, 0, size, size], text, fontSize, white(0.95), 1);
    if (l) v.addSubview_(l);
  });
  return v;
}
function closePicker() {
  if (!picker) return;
  removeView(picker.overlay);
  picker = null;
}
function fillPickerGrid() {
  var pk = picker;
  if (!pk) return;
  for (var i = 0; i < pk.cells.length; i++) removeView(pk.cells[i]);
  pk.cells = [];
  pk.cellFrames = [];
  pk.hlIdx = -1; pk.hlCell = null; pk.hlApp = null;
  var padX = pk.padX, cellW = pk.cellW, rowH = pk.cellH, headerH = pk.headerH, iconS = pk.iconS;
  var y = 4;

  function addHeader(text) {
    safe("pickHeader", function () {
      var l = label([padX + 2, y + 2, pk.cardW - padX * 2 - 4, headerH - 2], text, 10.5, white(0.60), 0);
      if (l) pk.scroll.addSubview_(l);
    });
    y += headerH;
  }
  function addApps(arr, baseIdx) {
    for (var r = 0; r < arr.length; r++) {
      (function (idx, appObj) {
        var cell = null;
        var fx = padX, fy = y;
        pk.cellFrames.push([fx, fy, cellW, rowH]);
        safe("pickCell", function () {
          cell = C("UIView").alloc().initWithFrame_([fx, fy, cellW, rowH]);
          cell.setBackgroundColor_(clearColor());
          cell.setUserInteractionEnabled_(true);
          cell.setTag_(idx);
          var ic = iconView(appObj.id, iconS);
          if (ic) { setFrame(ic, [6, (rowH - iconS) / 2, iconS, iconS]); cell.addSubview_(ic); }
          var nm = label([10 + iconS, 0, cellW - iconS - 14, rowH], appObj.name, 12, white(0.96), 0);
          if (nm) cell.addSubview_(nm);
          // 3.3.1：手势名带上条目索引（pick.item.<idx>），不再依赖桥里不可靠的 gesture.view() 找被点的行
          addGesture("UITapGestureRecognizer", FW_PREFIX + "pick.item." + idx, cell);
          pk.scroll.addSubview_(cell);
        });
        pk.cells.push(cell);
      })(baseIdx + r, arr[r]);
      y += rowH;
    }
  }
  if (pk.recent.length) {
    addHeader("最近使用");
    addApps(pk.recent, 0);
    y += 2;
  }
  addHeader("全部应用");
  addApps(pk.others, pk.recent.length);
  y += 4;
  pk.contentH = Math.max(y, pk.gridH);
  safe("pickContent", function () {
    if (pk.scroll.respondsToSelector_("setContentSize:")) pk.scroll.setContentSize_([pk.cardW, pk.contentH]);
  });
}
function pickerGesture(action, g) {
  var pk = picker;
  if (!pk) return;
  var st = gState(g);
  if (action === "blank") {
    if (st === 3) { lastPickerTapAt = Date.now(); closePicker(); }
    return;
  }
  if (action === "close") { if (st === 3) { lastPickerTapAt = Date.now(); closePicker(); } return; }
  if (action === "item" || action.indexOf("item.") === 0) {
    if (st !== 3) return;
    var idx = -1;
    if (action.indexOf("item.") === 0) idx = Number(action.substring(5)); // 3.3.1：手势名里的索引（主路径）
    if (!(idx >= 0 && idx < pk.list.length)) {
      // 兼容旧手势名 / 取不到索引时：回退用被点中 cell 的 tag
      var v = safe("pickItemView", function () { return g.view(); }, null);
      idx = v ? Number(safe("pickTag", function () { return v.tag(); }, -1)) : -1;
    }
    if (!(idx >= 0 && idx < pk.list.length)) return;
    var app = pk.list[idx];
    if (!app) return;
    lastPickerTapAt = Date.now();
    closePicker();
    openWindow(app.id);
    return;
  }
}

// ---------- 场景托管（按手机比例缩放，不改 App 的场景尺寸） ----------
function sceneOf(bundle) {
  return safe("sceneOf", function () {
    var mgr = shared("FBSceneManager", "sharedInstance");
    if (mgr) {
      var usual = mgr.sceneWithIdentifier_("sceneID:" + bundle + "-default");
      if (usual && usual.isValid()) return usual;
    }
    var app = shared("UIApplication", "sharedApplication");
    if (!app) return null;
    var handles = toArray(app.sceneManager().externalApplicationSceneHandlesForBundleIdentifiers_([bundle]));
    for (var i = 0; i < handles.length; i++) {
      var sc = handles[i].sceneIfExists();
      if (sc && sc.isValid()) return sc;
    }
    return null;
  }, null);
}
function sceneIdOf(scene) {
  return safe("sceneIdOf", function () {
    if (!scene) return "";
    var v = null;
    if (typeof scene.identifier === "function") v = scene.identifier();
    if (!v && typeof scene.persistentIdentifier === "function") v = scene.persistentIdentifier();
    if (!v && typeof scene.valueForKey_ === "function") v = scene.valueForKey_("_identifier");
    if (!v && typeof scene.valueForKey_ === "function") v = scene.valueForKey_("identifier");
    if (v) {
      var s = String(v);
      if (s && s !== "null" && s !== "undefined") return s;
    }
    return "";
  }, "");
}
// 判断某个场景是不是小窗正在托管的那一个：先比对象，再按场景标识里是否带 bundle（3.0.7：不再只靠 isEqual_）
function sceneMatches(w, scene) {
  if (!w || !scene) return false;
  if (scene === w.scene) return true; // 3.3.0：对象相同直接命中，不跨桥
  if (safe("sceneEq", function () { return !!scene.isEqual_(w.scene); }, false)) return true;
  var id = sceneIdOf(scene);
  if (id && w.bundle && id.indexOf(String(w.bundle)) >= 0) return true;
  return false;
}
function sceneSize(scene) {
  var sz = safe("sceneSizeF", function () {
    var f = scene.settings().frame();
    if (f && Number(f[2]) > 0 && Number(f[3]) > 0) return [Number(f[2]), Number(f[3])];
    return null;
  }, null);
  if (!sz) { var ls = logicalSize(); sz = [ls[0], ls[1]]; }
  return sz;
}
// 让被托管的场景保持前台/可见；有改动返回 true
function sceneUpdate(scene, copy) {
  ownSceneUpdate++;
  try {
    scene.updateSettings_withTransitionContext_(copy, null);
  } finally {
    ownSceneUpdate--;
  }
}
function keepSceneActive(scene, st) {
  return safe("keepScene", function () {
    var settings = st || scene.settings();
    if (!settings) return false;
    var bg = settings.respondsToSelector_("isForeground") && !settings.isForeground();
    var occ = settings.respondsToSelector_("isOccluded") && settings.isOccluded();
    var deact = settings.respondsToSelector_("deactivationReasons") && Number(settings.deactivationReasons()) !== 0;
    if (!bg && !occ && !deact) return false;
    var copy = settings.mutableCopy();
    if (!copy) return false;
    if (copy.respondsToSelector_("setForeground:")) copy.setForeground_(true);
    if (copy.respondsToSelector_("setOccluded:")) copy.setOccluded_(false);
    if (copy.respondsToSelector_("setDeactivationReasons:")) copy.setDeactivationReasons_(0);
    sceneUpdate(scene, copy);
    return bg;
  }, false);
}
function releaseScene(w, keepForeground) {
  if (!w.forward || !w.scene) return;
  if (keepForeground) return; // 系统要接管成全屏，别把场景切回后台
  safe("releaseScene", function () {
    if (!w.scene.isValid()) return;
    var settings = w.scene.settings().mutableCopy();
    if (!settings) return;
    if (settings.respondsToSelector_("setForeground:")) settings.setForeground_(false);
    sceneUpdate(w.scene, settings);
  });
}
function stopPresenter(presenter) {
  if (!presenter) return;
  safe("presDeactivate", function () { presenter.deactivate(); });
  safe("presInvalidate", function () { presenter.invalidate(); });
}
function patchActiveSettings(copy) {
  if (!copy) return;
  if (copy.respondsToSelector_("setForeground:")) copy.setForeground_(true);
  if (copy.respondsToSelector_("setOccluded:")) copy.setOccluded_(false);
  if (copy.respondsToSelector_("setDeactivationReasons:")) copy.setDeactivationReasons_(0);
}
// 场景的 interfaceOrientationMode：100 = 竖屏缓冲 + App 自己在里面转内容（iPhone 类 App，同 SBDeviceApplicationSceneView
// 的 _sceneDrivesOwnRotation）；其它值 = 缓冲尺寸本身就跟着界面方向走。
function sceneMode(scene) {
  return safe("sceneMode", function () {
    var s = scene.settings();
    if (s && s.respondsToSelector_("interfaceOrientationMode")) return Number(s.interfaceOrientationMode()) || 0;
    return 0;
  }, 0);
}
// 场景实际画出来的方向（counter 模式下要读 clientSettings.interfaceOrientation，App 拒绝时它就是竖屏）
function sceneContentOrientation(scene, counter) {
  return safe("sceneOrientRead", function () {
    var o = 0;
    if (counter && scene.respondsToSelector_("clientSettings")) {
      var cs = scene.clientSettings();
      if (cs && cs.respondsToSelector_("interfaceOrientation")) o = Number(cs.interfaceOrientation());
    }
    if (!(o >= 1 && o <= 4)) {
      var s = scene.settings();
      if (s && s.respondsToSelector_("interfaceOrientation")) o = Number(s.interfaceOrientation());
    }
    return (o >= 1 && o <= 4) ? o : 1;
  }, 1);
}
// 请求 App 场景跟随手机方向：
//   · 先查 App 支持的方向（supportedInterfaceOrientations），不支持就不去请求（保持竖屏）；
//   · 只改 interfaceOrientation（不动场景缓冲尺寸——counter 模式的 iPhone App 缓冲永远是竖屏参考尺寸）；
//   · 请求发出后不立刻「判定被拒绝」：iOS 是异步应用的，App 可能过几百毫秒才接受/拒绝；
//     实际画出来的方向由 maintainWindow 每次按 clientSettings.interfaceOrientation 读取并重试（同 MilkyWay 的 followContentOrientation）；
//   · 非 counter 场景：缓冲尺寸跟着方向走，再把 frame 调成对应方向的屏幕尺寸。
function applySceneOrientation(w, iface, force) {
  if (!w || w.releasing || !w.scene) return false;
  var valid = safe("scnValid", function () { return !!w.scene.isValid(); }, false);
  if (!valid) return false;
  var land = (iface === 3 || iface === 4);
  var ps = physScreen();
  var shortS = Math.min(ps[2], ps[3]), longS = Math.max(ps[2], ps[3]);
  var tw = land ? longS : shortS, th = land ? shortS : longS;
  var scn = w.scene;
  var want = land ? iface : 1;
  ownSceneUpdate++;
  try {
    var cur = scn.settings();
    if (!cur) return false;
    var counter = sceneMode(scn) === SCENE_COUNTER_MODE;
    var allowed = safe("sceneSupports", function () {
      var cs = scn.respondsToSelector_("clientSettings") ? scn.clientSettings() : null;
      if (!cs || !cs.respondsToSelector_("supportedInterfaceOrientations")) return -1;
      return Number(cs.supportedInterfaceOrientations());
    }, -1);
    if (allowed > 0) {
      if (want === 1) {
        // 3.0.7：只支持横屏的 App（横屏游戏等）在切回竖屏时不要硬请求竖屏 1——它不支持会被拒甚至黑屏；
        // 保持它自己的横屏方向（3 / 4）继续在小窗里显示。
        if (!(allowed & (1 << 1))) {
          var curO0 = sceneContentOrientation(scn, counter);
          var keep = (curO0 === 3 || curO0 === 4) ? curO0 : ((allowed & (1 << 3)) ? 3 : ((allowed & (1 << 4)) ? 4 : 1));
          if (keep !== 1) {
            if (w.unsupportedOrient !== 1) {
              log("[FloatWin] scene unsupported orientation 1 for " + w.bundle);
              w.unsupportedOrient = 1;
            }
            want = keep;
          }
        } else if (w.unsupportedOrient === 1) {
          w.unsupportedOrient = 0;
        }
      } else if (!(allowed & (1 << want))) {
        if (w.unsupportedOrient !== want) {
          log("[FloatWin] scene unsupported orientation " + want + " for " + w.bundle);
          w.unsupportedOrient = want;
        }
        want = 1;
        if (!(allowed & (1 << 1))) {
          var curO1 = sceneContentOrientation(scn, counter);
          want = (curO1 === 3 || curO1 === 4) ? curO1 : ((allowed & (1 << 3)) ? 3 : 4);
        }
      } else if (w.unsupportedOrient === want) {
        w.unsupportedOrient = 0;
      }
    }
    var curO = sceneContentOrientation(scn, counter);
    var targetChanged = w.reqOrient !== want;
    var settingsO = 0;
    safe("setOrientRead", function () {
      var s = scn.settings();
      if (s && s.respondsToSelector_("interfaceOrientation")) settingsO = Number(s.interfaceOrientation()) || 0;
    });
    // 已经请求过同一个方向、settings 也已经是它：只是 App 还没转过来，等它，不要每秒重复发。
    // 3.3.1：连续重发会逐步拉长间隔（4s → 最长 16s），不再对迟迟不接受的 App 每 4s 空转一次。
    var askWait = 4000 + Math.min(12, Number(w.reqTries) || 0) * 1000;
    var pendingAsk = Number(w.reqOrient) === want && settingsO === want && Date.now() - (w.reqAt || 0) < askWait;
    if (curO !== want && (targetChanged || (force && !pendingAsk))) {
      var c1 = cur.mutableCopy();
      if (!c1 || !c1.respondsToSelector_("setInterfaceOrientation:")) return false;
      c1.setInterfaceOrientation_(want);
      patchActiveSettings(c1);
      scn.updateSettings_withTransitionContext_(c1, null);
      w.reqOrient = want;
      w.reqAt = Date.now();
      w.reqTries = targetChanged ? 1 : ((Number(w.reqTries) || 0) + 1);
      curO = sceneContentOrientation(scn, counter);
    } else if (curO === want) {
      w.reqOrient = want;
      w.reqTries = 0;
    }
    if (!counter) {
      var f = safe("curFrame2", function () { return scn.settings().frame(); }, null);
      var fw = f ? Number(f[2]) : 0, fh = f ? Number(f[3]) : 0;
      if (Math.abs(fw - tw) > 1 || Math.abs(fh - th) > 1) {
        var c2 = scn.settings().mutableCopy();
        if (c2 && c2.respondsToSelector_("setFrame:")) {
          c2.setFrame_([0, 0, tw, th]);
          patchActiveSettings(c2);
          scn.updateSettings_withTransitionContext_(c2, null);
        }
      }
    }
    var key = curO + (counter ? "c" : "") + "/" + want;
    if (w.orientLog !== key) {
      w.orientLog = key;
      log("[FloatWin] scene orientation " + curO + (counter ? " (counter)" : "") + " for " + w.bundle + (curO !== want ? " (want " + want + ")" : ""));
    }
    return curO === want;
  } catch (e) { noteErr("sceneOrient", e); return false; }
  finally { ownSceneUpdate--; }
}
// 由场景当前状态算出小窗要显示的「正立画面」尺寸与显示旋转：
//   · counter + 横屏：缓冲 sz[0]×sz[1] 是竖屏参考尺寸，画面要旋转（3 → -90°、4 → +90°，同 MWWindowView），显示尺寸 [sz[1], sz[0]]
//   · 其它：显示尺寸 = 缓冲尺寸（竖屏裁掉顶部状态栏区域）
function metricsFor(scene, st) {
  // 3.3.0：一次读齐 settings / clientSettings（原来 sceneSize / sceneMode / sceneContentOrientation 各读一遍）
  var sz = null, counter = false, o = 1;
  safe("metricsRead", function () {
    var s2 = st || (scene && scene.settings());
    if (!s2) return;
    var f = s2.frame();
    if (f && Number(f[2]) > 0 && Number(f[3]) > 0) sz = [Number(f[2]), Number(f[3])];
    if (s2.respondsToSelector_("interfaceOrientationMode")) counter = Number(s2.interfaceOrientationMode()) === SCENE_COUNTER_MODE;
    if (s2.respondsToSelector_("interfaceOrientation")) {
      var v = Number(s2.interfaceOrientation());
      if (v >= 1 && v <= 4) o = v;
    }
    if (counter && scene && scene.respondsToSelector_("clientSettings")) {
      var cs = scene.clientSettings();
      if (cs && cs.respondsToSelector_("interfaceOrientation")) {
        var cv = Number(cs.interfaceOrientation());
        if (cv >= 1 && cv <= 4) o = cv;
      }
    }
  });
  if (!sz) { var ls = logicalSize(); sz = [ls[0], ls[1]]; }
  var top = baseInsets().top;
  var crop = 0, dispW = sz[0], dispH = sz[1], rot = 0;
  if (counter && (o === 3 || o === 4)) {
    dispW = sz[1]; dispH = sz[0]; rot = (o === 3 ? -90 : 90);
  } else {
    crop = (sz[0] > sz[1]) ? 0 : clamp(top, 0, Math.floor(sz[1] * 0.2));
    dispW = sz[0]; dispH = Math.max(1, sz[1] - crop);
  }
  return { sz: sz, counter: counter, orient: o, crop: crop, dispW: Math.max(1, dispW), dispH: Math.max(1, dispH), rot: rot };
}
// 刷新小窗的显示尺寸 / 裁剪 / 旋转；返回是否发生了变化
function refreshSceneMetrics(w, st) {
  var m = metricsFor(w.scene, st);
  var changed = !w.sceneSize || !w.dispW ||
    Math.abs(m.sz[0] - w.sceneSize[0]) > 0.5 || Math.abs(m.sz[1] - w.sceneSize[1]) > 0.5 ||
    m.crop !== w.crop || m.rot !== (w.rot || 0) || m.orient !== (w.orient || 1) ||
    Math.abs(m.dispW - w.dispW) > 0.5 || Math.abs(m.dispH - w.dispH) > 0.5;
  w.sceneSize = m.sz;
  w.counter = m.counter;
  w.orient = m.orient;
  w.crop = m.crop;
  w.dispW = m.dispW;
  w.dispH = m.dispH;
  w.rot = m.rot;
  w.aspect = m.dispH / m.dispW;
  return changed;
}
// 给托管的 App 进程挂一个 RBSAssertion（防挂起 / 防降频），照 MilkyWay 的 flags；
// 3.0.7：断言失效后每次维护循环自动重挂
function acquireAssertion(w) {
  if (!w || !w.bundle) return;
  if (w.assertion) {
    var nowA = Date.now();
    var asDt = nowA - (w.assertAt || 0);
    if (asDt >= 0 && asDt < 800) return; // 3.3.0：isValid 约 1 秒查一次就够
    w.assertAt = nowA;
    var stillOk = safe("rbsValid", function () {
      if (typeof w.assertion.isValid === "function" || (w.assertion.respondsToSelector_ && w.assertion.respondsToSelector_("isValid")))
        return !!w.assertion.isValid();
      return true;
    }, true);
    if (stillOk) return;
    w.assertion = null;
    log("[FloatWin] RBS assertion lost, re-acquiring for " + w.bundle);
  }
  w.assertAt = Date.now();
  safe("rbs", function () {
    var ctrl = C("SBApplicationController");
    if (!ctrl) return;
    var app = ctrl.sharedInstance().applicationWithBundleIdentifier_(w.bundle);
    if (!app) return;
    var pid = 0;
    if (app.respondsToSelector_("pid")) pid = Number(app.pid());
    if (!(pid > 0) && app.respondsToSelector_("processState")) {
      var ps = app.processState();
      if (ps && ps.respondsToSelector_("pid")) pid = Number(ps.pid());
    }
    if (!(pid > 0)) return;
    var T = C("RBSTarget"), A = C("RBSLegacyAttribute"), S = C("RBSAssertion");
    if (!T || !A || !S) return;
    var target = T.targetWithPid_(pid);
    var attr = A.attributeWithReason_flags_(7, (1 << 0) | (1 << 1) | (1 << 3) | (1 << 5));
    if (!target || !attr) return;
    var assertion = S.alloc().initWithExplanation_target_attributes_("FloatWin keep alive", target, [attr]);
    if (!assertion) return;
    var ok = false;
    safe("rbsAcquire", function () { ok = !!assertion.acquireWithError_(null); }, false);
    if (ok) w.assertion = assertion;
    else {
      if (!w.rbsFailLogged) { w.rbsFailLogged = true; log("[FloatWin] RBS acquire failed for " + w.bundle); }
      w.assertion = assertion; // 留着下次检查 isValid 再重试
    }
  });
}
// ---------- 3.2.0：用 SpringBoard 自己的场景视图承载 App（输入法才会显示在小窗里） ----------
// uiPresentationManager 的 presentationView 只是把场景图层"投"出来：键盘是另一个进程（InputUI）的场景，
// 只有 SpringBoard 真正的场景视图（SBSceneHandle.newSceneViewController）会把它作为场景的一部分托管进来，
// 并且需要把场景句柄加入 SBSceneManager 的前台列表 + 给场景挂 _UISceneEventDeferringExtension，
// 键盘焦点和按键事件才会交给小窗里的 App（做法同 MilkyWay）。拿不到场景视图时回退到 presenter。
function classDescOf(o) {
  return safe("clsDesc", function () {
    var c = o && o.class && o.class();
    var d = c && c.description && c.description();
    return d ? String(d) : "";
  }, "");
}
function sceneManagers() {
  if (sceneMgrsCache && sceneMgrsCache.length) return sceneMgrsCache; // 3.3.1：场景管理器列表缓存
  var out = [];
  safe("sm1", function () {
    var hs = hostScene();
    if (!hs) return;
    if (hs.respondsToSelector_("sceneManager")) { var m = hs.sceneManager(); if (m) out.push(m); }
  });
  safe("sm2", function () {
    var Coord = C("SBSceneManagerCoordinator");
    if (!Coord) return;
    if (Coord.respondsToSelector_("mainDisplaySceneManager")) { var m = Coord.mainDisplaySceneManager(); if (m) out.push(m); }
  });
  safe("sm3", function () {
    var hs = hostScene();
    if (!hs || !hs.respondsToSelector_("delegate")) return;
    var d = hs.delegate();
    if (d) out.push(d);
  });
  if (out.length) sceneMgrsCache = out;
  return out;
}
function sceneHandleInfo(scene) {
  if (!scene) return null;
  var ms = sceneManagers();
  for (var i = 0; i < ms.length; i++) {
    var m = ms[i];
    var h = safe("sceneHandleGet", function () {
      if (!m.respondsToSelector_("existingSceneHandleForScene:")) return null;
      return m.existingSceneHandleForScene_(scene);
    }, null);
    if (h) return { manager: m, handle: h };
  }
  return null;
}
// 让 SpringBoard 把托管场景算作「前台里显示的 App」：键盘焦点协调器才会接受 App 的键盘请求
function addHandleToSets(manager, handle) {
  if (!manager || !handle) return;
  var keys = ["externalApplicationSceneHandles", "_externalApplicationSceneHandles",
              "externalForegroundApplicationSceneHandles", "_externalForegroundApplicationSceneHandles"];
  for (var i = 0; i < keys.length; i++) {
    (function (k) {
      safe("handleSetAdd", function () {
        var set = manager.valueForKey_(k);
        if (set && set.respondsToSelector_("addObject:")) set.addObject_(handle);
      });
    })(keys[i]);
  }
  safe("handleReportAdd", function () {
    if (manager.respondsToSelector_("_addReportedForegroundExternalApplicationSceneHandle:"))
      manager._addReportedForegroundExternalApplicationSceneHandle_(handle);
  });
}
function removeHandleFromSets(manager, handle) {
  if (!manager || !handle) return;
  var keys = ["externalApplicationSceneHandles", "_externalApplicationSceneHandles",
              "externalForegroundApplicationSceneHandles", "_externalForegroundApplicationSceneHandles"];
  for (var i = 0; i < keys.length; i++) {
    (function (k) {
      safe("handleSetRemove", function () {
        var set = manager.valueForKey_(k);
        if (set && set.respondsToSelector_("removeObject:")) set.removeObject_(handle);
      });
    })(keys[i]);
  }
  safe("handleReportRemove", function () {
    if (manager.respondsToSelector_("_removeReportedForegroundExternalApplicationSceneHandle:"))
      manager._removeReportedForegroundExternalApplicationSceneHandle_(handle);
  });
}
// 给场景挂事件延迟扩展：键盘按键 / 文本输入事件才会转给 App 而不是落在 SpringBoard 窗口
function attachEventDeferring(w) {
  if (!w || !w.scene) return;
  var Ext = C("_UISceneEventDeferringExtension"), HostC = C("_UISceneEventDeferringHostComponent");
  if (!Ext || !HostC) return;
  safe("deferAttach", function () {
    if (!w.scene.respondsToSelector_("addExtension:")) return;
    var has = w.scene.respondsToSelector_("conformsToExtension:") && w.scene.conformsToExtension_(Ext);
    if (!has) w.scene.addExtension_(Ext);
    if (!w.scene.respondsToSelector_("componentForExtension:ofClass:")) return;
    var comp = w.scene.componentForExtension_ofClass_(Ext, HostC);
    if (!comp) return;
    if (!w.deferPath) {
      var VC = C("UIViewController");
      var path = VC ? safe("deferVC", function () { return VC.alloc().init(); }, null) : null;
      if (path && path.respondsToSelector_("setView:")) safe("deferPathView", function () { path.setView_(host); });
      w.deferPath = path;
    }
    if (w.deferPath && comp.respondsToSelector_("setValue:forKey:")) {
      safe("deferPathSet", function () { comp.setValue_forKey_(w.deferPath, "_firstResponderTrackingSelectionPath"); });
    }
    if (comp.respondsToSelector_("sceneDidActivate:")) {
      var flags = 0;
      safe("deferFlags", function () {
        if (comp.respondsToSelector_("valueForKey:")) flags = Number(comp.valueForKey_("_flags")) || 0;
      });
      if (!(flags & 1)) safe("deferActivate", function () { comp.sceneDidActivate_(w.scene); });
    }
    w.deferComp = comp;
  });
}
function registerSceneForeground(w, infoHint) {
  if (!w || !w.scene) return;
  var info = infoHint || sceneHandleInfo(w.scene); // 3.3.1：探测过一次就复用，不再重复查场景管理器
  if (!info) {
    if (w.bundle && !w.handleWarned) { w.handleWarned = true; log("[FloatWin] no scene handle for " + w.bundle); }
    return;
  }
  w.sceneHandle = info.handle;
  w.sceneMgr = info.manager;
  addHandleToSets(info.manager, info.handle);
  attachEventDeferring(w);
  log("[FloatWin] scene handle foreground registered for " + w.bundle);
}
function unregisterSceneForeground(w) {
  if (!w) return;
  if (w.sceneMgr && w.sceneHandle) removeHandleFromSets(w.sceneMgr, w.sceneHandle);
  w.sceneMgr = null; w.sceneHandle = null; w.deferComp = null;
}
// 3.3.1：把旧场景的一切从窗口上摘干净（重新挂场景 / 关窗共用）：
// 从 SBSceneManager 前台集合注销、invalidate 旧场景视图 / VC / presenter、移除旧画面、清掉帧去重缓存。
// 原来重挂场景时只覆盖引用，旧 VC / 视图 / 句柄会留在窗口和系统集合里。
function detachSceneView(w) {
  if (!w) return;
  unregisterSceneForeground(w);
  if (w.usedNativeView) {
    if (w.sceneInner && w.sceneInner.respondsToSelector_("invalidate")) safe("sceneInnerInv", function () { w.sceneInner.invalidate(); });
    if (w.sceneVC && w.sceneVC.respondsToSelector_("invalidate")) safe("sceneVCInv", function () { w.sceneVC.invalidate(); });
    else if (w.pview && w.pview.respondsToSelector_("invalidate")) safe("sceneViewInv", function () { w.pview.invalidate(); });
  } else if (w.presenter) {
    stopPresenter(w.presenter);
  }
  if (w.pview) removeView(w.pview);
  w.presenter = null; w.pview = null;
  w.sceneVC = null; w.sceneInner = null;
  w.sceneHandle = null; w.sceneMgr = null; w.deferComp = null;
  w.usedNativeView = false;
  w._svRef = null; w._svW = 0; w._svH = 0;
}
// SpringBoard 自己的场景视图（包含键盘等外部场景图层）
function createNativeSceneView(w, scene, sz, infoHint) {
  var info = infoHint || sceneHandleInfo(scene);
  if (!info) return false;
  var handle = info.handle;
  if (!handle.respondsToSelector_("newSceneViewController")) return false;
  var vc = safe("newSceneVC", function () { return handle.newSceneViewController(); }, null);
  if (!vc) return false;
  var view = safe("sceneVCView", function () { return vc.view(); }, null);
  if (!view) {
    safe("sceneVCInv0", function () { if (vc.respondsToSelector_("invalidate")) vc.invalidate(); });
    return false;
  }
  w.sceneHandle = handle; w.sceneMgr = info.manager; w.sceneVC = vc; w.usedNativeView = true;
  var inner = safe("sceneVCInner", function () { return vc.respondsToSelector_("_sceneView") ? vc._sceneView() : null; }, null);
  w.sceneInner = inner;
  w.pview = view;
  safe("sceneVCSetup", function () {
    if (vc.respondsToSelector_("setContentReferenceSize:withContentOrientation:andContainerOrientation:"))
      vc.setContentReferenceSize_withContentOrientation_andContainerOrientation_([sz[0], sz[1]], 1, 1);
    if (vc.respondsToSelector_("setSceneResizesHostedContext:")) vc.setSceneResizesHostedContext_(true);
    if (vc.respondsToSelector_("setDisplayMode:animationFactory:completion:")) vc.setDisplayMode_animationFactory_completion_(4, null, null);
  });
  var vs = (inner && inner !== view) ? [view, inner] : [view];
  for (var i = 0; i < vs.length; i++) {
    (function (v) {
      safe("sceneViewStyle", function () {
        v.setFrame_([0, 0, sz[0], sz[1]]);
        if (v.respondsToSelector_("setActive:")) v.setActive_(true);
        if (v.respondsToSelector_("setVisible:")) v.setVisible_(true);
        if (v.respondsToSelector_("setOcclusionState:inSteadyState:")) v.setOcclusionState_inSteadyState_(0, true);
        if (v.respondsToSelector_("_updateReferenceSize:andOrientation:")) v._updateReferenceSize_andOrientation_([sz[0], sz[1]], 1);
        if (v.respondsToSelector_("setDisplayMode:animationFactory:completion:")) v.setDisplayMode_animationFactory_completion_(4, null, null);
        if (v.respondsToSelector_("_refresh")) v._refresh();
      });
    })(vs[i]);
  }
  log("[FloatWin] native scene view attached for " + w.bundle + " (" + classDescOf(vc) + ")");
  return true;
}
function setSceneViewFrames(w) {
  if (!w || !w.sceneSize) return;
  var sz = w.sceneSize;
  // 3.3.0：场景视图引用 / 参考尺寸没变就不重复跨桥 setFrame（拖动窗口时每次都会走到这里）
  if (w._svRef === w.pview && w._svW === sz[0] && w._svH === sz[1]) return;
  w._svRef = w.pview; w._svW = sz[0]; w._svH = sz[1];
  if (w.pview) setFrame(w.pview, [0, 0, sz[0], sz[1]]);
  if (w.sceneInner) setFrame(w.sceneInner, [0, 0, sz[0], sz[1]]);
}
function attachScene(w, scene) {
  detachSceneView(w); // 3.3.1：重新挂场景前先彻底清理旧场景视图 / VC / presenter / 前台句柄
  var forwarded = keepSceneActive(scene);
  var sz = sceneSize(scene);
  var info = sceneHandleInfo(scene); // 3.3.1：句柄只探测一次，原生视图创建与前台注册共用
  // 3.2.0：优先使用 SpringBoard 自己的场景视图（键盘会跟着内容显示在小窗里）
  if (createNativeSceneView(w, scene, sz, info)) {
    w.scene = scene;
    w.forward = true;
    registerSceneForeground(w, info);
    applySceneOrientation(w, orientation.iface, true);
    refreshSceneMetrics(w);
    setSceneViewFrames(w);
    w.box.addSubview_(w.pview);
    acquireAssertion(w);
    return true;
  }
  // 回退：uiPresentationManager presenter（旧方式；键盘会留在屏幕底部外面）
  w.usedNativeView = false;
  var presenter = safe("createPresenter", function () {
    return scene.uiPresentationManager().call("createPresenterWithIdentifier:", FW_ID + "." + (++presenterSeq));
  }, null);
  var pview = presenter ? safe("presentationView", function () {
    presenter.activate();
    return presenter.presentationView();
  }, null) : null;
  if (!pview) {
    stopPresenter(presenter);
    if (forwarded) releaseScene({ forward: true, scene: scene }, false);
    log("[FloatWin] presenter failed for " + w.bundle);
    return false;
  }
  safe("presentationContext", function () {
    if (!pview.respondsToSelector_("setCurrentPresentationContext:")) return;
    var ctx = presenter.presentationContext().mutableCopy();
    if (!ctx) return;
    if (ctx.respondsToSelector_("setAppearanceStyle:")) ctx.setAppearanceStyle_(2);
    if (ctx.respondsToSelector_("setBackgroundColorWhileNotHosting:"))
      ctx.setBackgroundColorWhileNotHosting_(clearColor());
    pview.setCurrentPresentationContext_(ctx);
  });
  if (w.presenter) { unlockKeyboard(w); removeView(w.pview); stopPresenter(w.presenter); }
  w.scene = scene;
  w.forward = true;
  w.presenter = presenter;
  w.pview = pview;
  applySceneOrientation(w, orientation.iface, true);
  refreshSceneMetrics(w);
  setFrame(pview, [0, 0, w.sceneSize[0], w.sceneSize[1]]);
  w.box.addSubview_(pview);
  acquireAssertion(w);
  log("[FloatWin] presenter attached for " + w.bundle);
  return true;
}

// ---------- 小窗布局 ----------
function defaultWidth() { return logicalSize()[0] * DEFAULT_W_RATIO; }
function widthLimits() {
  var ls = logicalSize(), ins = insets();
  var usableW = ls[0] - ins.left - ins.right;
  return {
    min: Math.max(110, ls[0] * MIN_W_RATIO),
    max: Math.max(120, Math.min(ls[0] - 12, usableW, ls[0] * MAX_W_RATIO))
  };
}
// 高度上下限（3.0.7：宽高解耦后，上下边独立缩放使用）。最小高度按屏幕短边折算（至少 120pt）；
// 最大高度 = 安全区内可用高度。
function heightLimits(w) {
  var ls = logicalSize(), ins = insets();
  var usableH = Math.max(120, ls[1] - ins.top - ins.bottom - 8);
  var minH = Math.max(120, Math.min(ls[0], ls[1]) * MIN_W_RATIO);
  return { min: Math.min(usableH, minH), max: usableH };
}
function contentHeightFor(w, width) {
  return width * Math.max(1, w.dispH) / Math.max(1, w.dispW);
}
function saveRel(w) {
  if (!w || !w.frame) return;
  var ls = logicalSize();
  var prev = w.rel;
  var wr = clamp(w.frame[2] / Math.max(1, ls[0]), 0, 1);
  // hr = 当前高度 / 按内容宽高比得到的自然高度（默认 1；3.0.7 上下拖高后 ≠ 1，转屏 / 恢复时保持同样的拉伸比例）
  var hr = clamp(w.frame[3] / Math.max(1, contentHeightFor(w, w.frame[2])), 0.05, 8);
  // 3.0.8：自动收窄形态（横屏里放竖屏 App，宽度被屏幕可用高度压小）不是用户选的大小，
  // 不要把收窄后的宽度 / 高度比例写回 rel——否则转回竖屏后窗口会一直缩着一大截（看起来就是「自动收起来了」）。
  if (w.fitNarrow) {
    wr = (prev && prev.wr > 0) ? clamp(prev.wr, 0, 1) : DEFAULT_W_RATIO;
    hr = (prev && prev.hr > 0) ? prev.hr : 1;
  }
  w.rel = {
    cx: clamp((w.frame[0] + w.frame[2] / 2) / Math.max(1, ls[0]), 0, 1),
    cy: clamp((w.frame[1] + w.frame[3] / 2) / Math.max(1, ls[1]), 0, 1),
    wr: wr,
    hr: hr
  };
}
function frameFromRel(w) {
  var ls = logicalSize(), lim = widthLimits(), hlim = heightLimits(w);
  var rel = w.rel || { cx: 0.5, cy: 0.4, wr: DEFAULT_W_RATIO };
  var wantW = clamp(rel.wr * ls[0], lim.min, lim.max);
  var width = wantW;
  var natural = contentHeightFor(w, width);
  var stretch = (rel.hr > 0) ? rel.hr : 1;
  var custom = Math.abs(stretch - 1) > 0.02; // 用户手动拖过高 / 缩过矮（容差 2%，避免自动收窄的舍入误差被当成手动拉伸）
  var h = natural * stretch;
  var narrowed = false;
  if (h > hlim.max) {
    if (!custom) {
      // 默认等比窗口：保持内容宽高比，按可用高度收窄宽度（横屏里放竖屏 App 时缩小到屏幕内）
      var fitW = hlim.max * Math.max(1, w.dispW) / Math.max(1, w.dispH);
      var fw = clamp(fitW, Math.min(lim.min, 90), lim.max);
      narrowed = fw < wantW - 0.5;
      width = fw;
      natural = contentHeightFor(w, width);
      h = natural;
    } else {
      h = hlim.max;
    }
  }
  h = clamp(h, Math.min(60, hlim.max), hlim.max);
  w.fitNarrow = narrowed;
  return [rel.cx * ls[0] - width / 2, rel.cy * ls[1] - h / 2, width, h];
}
// free=true：拖动过程中不夹 x/y（让窗口跟着手指走，便于判断边缘挂起 / 底部删除区）
// frame[3] > 0 时表示「显式高度」（3.0.7 宽高解耦：拖左右只改宽、拖上下只改高）；<= 0 时按内容宽高比算高度。
function layoutWindow(w, frame, quiet, free) {
  if (!w || w.releasing) return;
  var ls = logicalSize(), ins = insets();
  var lim = widthLimits();
  var hlim = heightLimits(w);
  var wantH = Number(frame[3]) || 0;
  // 显式高度时允许宽度比常规最小宽度更窄：横屏里放竖屏 App 按高度收窄后的宽度（frameFromRel 已算好）
  var width = clamp(Number(frame[2]) || defaultWidth(), wantH > 0 ? Math.min(lim.min, 90) : lim.min, lim.max);
  var contentH;
  if (wantH > 0) {
    contentH = clamp(wantH, Math.min(60, hlim.max), hlim.max);
  } else {
    contentH = contentHeightFor(w, width);
    if (contentH > hlim.max) {
      // 高度放不下（例如横屏里放竖屏 App）：按高度收窄，允许比常规最小宽度更小
      var fitW = hlim.max * Math.max(1, w.dispW) / Math.max(1, w.dispH);
      width = clamp(fitW, Math.min(lim.min, 90), lim.max);
      contentH = contentHeightFor(w, width);
      w.fitNarrow = true; // 自动收窄形态：saveRel 不把它当成用户选的大小写回 rel（3.0.8）
    } else {
      w.fitNarrow = false;
    }
  }
  var totalH = contentH;
  var padX = orientation.land ? 16 : 6;
  var minY = ins.top + 4;
  var maxY = Math.max(minY, ls[1] - ins.bottom - 4 - totalH);
  var minX = padX;
  var maxX = Math.max(minX, ls[0] - width - padX);
  var x = free ? Number(frame[0]) || 0 : clamp(Number(frame[0]) || 0, minX, maxX);
  var y = free ? Number(frame[1]) || 0 : clamp(Number(frame[1]) || 0, minY, maxY);
  var sizeChanged = !w.frame || Math.abs(width - w.frame[2]) > 0.5 || Math.abs(totalH - w.frame[3]) > 0.5;
  w.frame = [x, y, width, totalH];

  // 3.3.0：只移动位置（拖窗口 / 拖迷你）时尺寸、缩放、裁剪、场景视图帧都没变，只挪 group，
  // 不再每次触摸都重设 16 个子视图的 frame（拖动更跟手、跨桥调用大幅减少）
  var layKey = width + "|" + totalH + "|" + w.dispW + "|" + w.dispH + "|" +
    (w.sceneSize ? (w.sceneSize[0] + "x" + w.sceneSize[1]) : "") + "|" + (w.rot || 0) + "|" + (w.crop || 0);
  if (w._layKey === layKey && w._layGroup === w.group) {
    setFrame(w.group, w.frame);
    kbReposition();
    return;
  }
  w._layKey = layKey;
  w._layGroup = w.group;

  setFrame(w.group, w.frame);
  setFrame(w.clip, [0, 0, width, totalH]);
  if (w.rim) setFrame(w.rim, [0, 0, width, totalH]);
  if (w.edgeL) setFrame(w.edgeL, [0, 0, EDGE, totalH]);
  if (w.edgeR) setFrame(w.edgeR, [width - EDGE, 0, EDGE, totalH]);
  if (w.edgeT) setFrame(w.edgeT, [EDGE, 0, Math.max(10, width - EDGE * 2), EDGE]);
  if (w.edgeB) setFrame(w.edgeB, [EDGE, totalH - EDGE, Math.max(10, width - EDGE * 2), EDGE]);
  if (w.navCover) setFrame(w.navCover, [0, 0, width, totalH]);
  if (w.shield) setFrame(w.shield, [0, 0, width, totalH]);
  if (w.snap) setFrame(w.snap, [0, 0, width, totalH]);
  if (w.nav) setFrame(w.nav, [(width - NAV_W) / 2, NAV_TOP, NAV_W, NAV_H]);
  if (w.navPill) setFrame(w.navPill, [(NAV_W - NAV_PILL_W) / 2, (NAV_H - NAV_PILL_H) / 2, NAV_PILL_W, NAV_PILL_H]);
  if (w.btnClose && w.btnFull && w.btnMin) {
    var bw = NAV_BTN_W * 3 + NAV_BTN_GAP * 2;
    var bx = (width - bw) / 2;
    setFrame(w.btnClose, [bx, NAV_BTN_TOP, NAV_BTN_W, NAV_BTN_H]);
    setFrame(w.btnFull, [bx + NAV_BTN_W + NAV_BTN_GAP, NAV_BTN_TOP, NAV_BTN_W, NAV_BTN_H]);
    setFrame(w.btnMin, [bx + (NAV_BTN_W + NAV_BTN_GAP) * 2, NAV_BTN_TOP, NAV_BTN_W, NAV_BTN_H]);
  }

  // 内容：始终按窗口宽度等比缩放（3.0.9）。3.0.7 起宽高分别用 scaleX / scaleY 铺满窗口，
  // 窗口被拖成非等比后 App 界面就被横向/纵向拉变形（截图里字和图标都是横着摊开的）。
  // 等比后：窗口比内容高 → 上下留空；窗口比内容矮 → 上下居中裁掉。
  var scale = width / Math.max(1, w.dispW);
  safe("boxLayout", function () {
    var bw = Math.max(1, w.sceneSize[0]), bh = Math.max(1, w.sceneSize[1]);
    if (w.rot) {
      w.box.setBounds_([0, 0, bw, bh]);
      w.box.setTransform_(w.rot === 90 ? [0, scale, -scale, 0, 0, 0] : [0, -scale, scale, 0, 0, 0]);
    } else {
      w.box.setBounds_([0, w.crop, bw, Math.max(1, bh - w.crop)]);
      w.box.setTransform_([scale, 0, 0, scale, 0, 0]);
    }
    w.box.setCenter_([width / 2, contentH / 2]);
  });
  setSceneViewFrames(w);

  kbReposition(); // 3.0.9：窗口移动 / 缩放后，输入法（键盘）跟着贴到窗口底部
  if (sizeChanged && !quiet) log("[FloatWin] layout " + Math.round(width) + "x" + Math.round(totalH) + " at " + Math.round(x) + "," + Math.round(y));
}

// ---------- 防黑屏：切 App / 滑任务卡片时用最近一帧正常画面盖住小窗（3.1.0） ----------
function sceneHealthy(w) {
  return safe("sceneHealthy", function () {
    if (!w || !w.scene || w.releasing || w.mode !== "win") return false;
    if (!w.scene.isValid()) return false;
    var st = w.scene.settings();
    if (!st) return false;
    if (st.respondsToSelector_("isForeground") && !st.isForeground()) return false;
    if (st.respondsToSelector_("isOccluded") && st.isOccluded()) return false;
    if (st.respondsToSelector_("deactivationReasons") && Number(st.deactivationReasons()) !== 0) return false;
    return true;
  }, false);
}
// 3.3.0：低电量模式 / 机身过热（thermalState ≥ 2）时进一步降低后台维护开销（快照间隔放宽）
function lowPower() {
  var now = Date.now();
  var lpDt = now - lowPowerAt;
  if (lpDt >= 0 && lpDt < 5000) return lowPowerVal;
  lowPowerAt = now;
  lowPowerVal = false;
  safe("lowPower", function () {
    var pi = shared("NSProcessInfo", "processInfo");
    if (!pi) return;
    if (pi.respondsToSelector_("isLowPowerModeEnabled") && pi.isLowPowerModeEnabled()) lowPowerVal = true;
    if (pi.respondsToSelector_("thermalState") && Number(pi.thermalState()) >= 2) lowPowerVal = true;
  });
  return lowPowerVal;
}
// 定期给「当前正常画面」留一张快照（放在 shield 里，平时隐藏）。只在小窗健康、没在拖动缩放、没在旋转时截。
// 3.3.0：间隔从 800ms 放宽到 3.5s（低电量 / 过热 9s）——快照本身要 GPU 离屏渲染，是常驻小窗时最大的额外开销。
function refreshSnap(w) {
  if (!w || !w.clip || !w.shield || w.releasing || w.mode !== "win") return;
  var now = Date.now();
  if (now < rotHoldUntil || w.shieldOn || w.drag || w.resize || w.navOpen) return;
  var gap = lowPower() ? SNAP_GAP_LOWPOWER_MS : SNAP_GAP_MS;
  var snapDt = now - w.snapAt;
  if (w.snapAt && snapDt >= 0 && snapDt < gap) return;
  if (!sceneHealthy(w)) return;
  w.snapAt = now;
  var v = safe("snapCapture", function () { return w.clip.snapshotViewAfterScreenUpdates_(false); }, null);
  if (!v) return;
  safe("snapStyle", function () { v.setUserInteractionEnabled_(false); });
  if (w.snap) removeView(w.snap);
  w.snap = v;
  safe("snapAdd", function () { w.shield.addSubview_(v); });
  setFrame(v, [0, 0, w.frame[2], w.frame[3]]);
}
function hideShield(w) {
  if (!w) return;
  w.shieldOn = false;
  w.shieldToken = "";
  if (w.shield) setHidden(w.shield, true);
  w.snapAt = 0; // 下次健康时重新截一帧
}
function showShield(w, why) {
  if (!w || !w.shield || w.releasing || w.mode !== "win" || Date.now() < rotHoldUntil) return;
  var now = Date.now();
  // 3.3.1：已经在显示中时不再直接忽略，而是按序号续期（连续切 App / 连续收到后台更新时遮挡层一直盖到稳定）
  if (w.shieldOn) {
    var sdt = now - (w.shieldAt || 0);
    if (sdt >= 0 && sdt < 60) return; // 极短时间内重复请求合并
  }
  w.shieldOn = true;
  w.shieldAt = now;
  if (w.snap) setFrame(w.snap, [0, 0, w.frame[2], w.frame[3]]);
  setHidden(w.shield, false);
  if (!w.shieldLogged) { w.shieldLogged = true; log("[FloatWin] black frames covered during " + (why || "switch")); }
  w.shieldSeq = (w.shieldSeq || 0) + 1;
  var token = now + "|" + w.shieldSeq + "|" + (w.resizeSeq || 0);
  w.shieldToken = token;
  after(0.85, function () {
    if (!w || w.releasing || w.shieldToken !== token || !w.shieldOn) return;
    hideShield(w);
  });
}
// hook 里（可能是系统任意时机）不要直接动 UI：立刻排到下一个主队列周期显示遮挡
function requestShield(w, why) {
  if (!w || !w.shield || w.releasing || w.mode !== "win") return;
  if (w.needShield) return; // 3.3.0：同一轮里多次请求只排一个主队列回调（减少定时器与重复工作）
  w.needShield = why || "switch";
  safe("reqShield", function () {
    after(0, function () {
      if (!w || w.releasing || !w.needShield) return;
      var why2 = w.needShield;
      w.needShield = "";
      showShield(w, why2);
    });
  });
}

// ---------- 顶部指示条（三个小点）与 关闭 / 放大 / 缩小 按钮 ----------
function navButton(text, color, bg, action) {
  var v = plainView([0, 0, NAV_BTN_W, NAV_BTN_H], bg, 0);
  if (!v) return null;
  v.setUserInteractionEnabled_(true);
  safe("btnRadius", function () {
    v.layer().setCornerRadius_(NAV_BTN_H / 2);
    v.setClipsToBounds_(false);
  });
  addShadow(v, 0.26, 5, 1);
  var l = label([0, 0, NAV_BTN_W, NAV_BTN_H], text, 11.5, color, 1);
  if (l) v.addSubview_(l);
  return v;
}
// 三个按钮展开时的全屏透明阻挡层：挡住窗口外区域的触摸（点击由 stage 的 win.stageTap 统一判定）
function ensureNavBlank() {
  if (navBlank) return navBlank;
  if (!stage) return null;
  var ls = logicalSize();
  var v = plainView([0, 0, ls[0], ls[1]], clearColor(), 0);
  if (!v) return null;
  v.setUserInteractionEnabled_(true);
  setHidden(v, true);
  stage.addSubview_(v);
  navBlank = v;
  return v;
}
function openNav(w) {
  if (!w || w.releasing || w.mode !== "win" || w.navOpen) return;
  w.navOpen = true;
  // 窗口内容区盖一层透明遮罩（在三个按钮下面）：点窗口里任何非按钮处都收起
  if (w.navCover) { setHidden(w.navCover, false); w.navCover.setUserInteractionEnabled_(true); }
  // 屏幕其余地方盖一层透明点击层（在窗口下面）：点窗口外任何地方也收起
  var nb = ensureNavBlank();
  if (nb) {
    var ls = logicalSize();
    setFrame(nb, [0, 0, ls[0], ls[1]]);
    setHidden(nb, false);
  }
  if (stage && w.group) safe("navTop", function () { stage.bringSubviewToFront_(w.group); });
  setHidden(w.nav, true);
  setHidden(w.btnClose, false);
  setHidden(w.btnFull, false);
  setHidden(w.btnMin, false);
  log("[FloatWin] nav opened");
}
function closeNav(w) {
  if (!w || !w.navOpen) return;
  w.navOpen = false;
  if (w.navCover) setHidden(w.navCover, true);
  kbRestore();
  if (navBlank) setHidden(navBlank, true);
  setHidden(w.nav, false);
  setHidden(w.btnClose, true);
  setHidden(w.btnFull, true);
  setHidden(w.btnMin, true);
}
function pointInRect(p, x, y, w, h) {
  return p[0] >= x && p[0] <= x + w && p[1] >= y && p[1] <= y + h;
}
function navBtnRects(w) {
  var bw = NAV_BTN_W * 3 + NAV_BTN_GAP * 2;
  var bx = w.frame[0] + (w.frame[2] - bw) / 2, by = w.frame[1] + NAV_BTN_TOP;
  return {
    close: [bx, by, NAV_BTN_W, NAV_BTN_H],
    full: [bx + NAV_BTN_W + NAV_BTN_GAP, by, NAV_BTN_W, NAV_BTN_H],
    min: [bx + (NAV_BTN_W + NAV_BTN_GAP) * 2, by, NAV_BTN_W, NAV_BTN_H]
  };
}
// 方向层统一点击判定（3.0.7）：不依赖子视图各自的可点击层 / 透明遮罩，按坐标判定，真机上更可靠
function stageTap(g) {
  if (gState(g) !== 3) return;
  var w = win;
  if (!w || w.releasing || w.mode !== "win" || isLockScreen()) return;
  // 3.3.1：刚点过选择面板（收起 / 选了 App）的同一次触摸，不再当成对窗口顶部三点的点击
  if (Date.now() - lastPickerTapAt < 220) return;
  var p = gPoint(g);
  if (w.navOpen) {
    // 菜单已展开：点中哪个按钮就执行哪个；点其它任何地方（窗口内容 / 白边 / 窗口外 / 桌面）都只收起菜单，回到三个小点
    var r = navBtnRects(w);
    if (pointInRect(p, r.close[0], r.close[1], r.close[2], r.close[3])) { navAction("close"); return; }
    if (pointInRect(p, r.full[0], r.full[1], r.full[2], r.full[3])) { navAction("full"); return; }
    if (pointInRect(p, r.min[0], r.min[1], r.min[2], r.min[3])) { navAction("min"); return; }
    closeNav(w);
    return;
  }
  if (picker) return; // 选择面板打开时由面板自己的手势处理
  if (Date.now() - lastDragAt < 320) return;
  // 点窗口顶部正中的三个小点 → 展开菜单
  if (pointInRect(p, w.frame[0] + (w.frame[2] - NAV_W) / 2, w.frame[1] + NAV_TOP, NAV_W, NAV_H)) {
    if (handleView) {
      var hf = handleView.frame();
      if (pointInRect(p, Number(hf[0]), Number(hf[1]), Number(hf[2]), Number(hf[3]))) return; // 小白条压在窗口上时让小白条响应
    }
    toggleNav(w);
  }
}
function toggleNav(w) {
  if (!w || w.releasing || w.mode !== "win" || isLockScreen()) return;
  if (w.navOpen) closeNav(w);
  else openNav(w);
}
function navAction(action) {
  var w = win;
  if (!w || w.releasing) return;
  if (w.navOpen) closeNav(w);
  if (action === "close") { closeWindow(w, false); return; }
  if (action === "min") { minimizeWindow(w); return; }
  if (action === "full") { fullscreenWindow(w, "button"); return; }
}

// ---------- 迷你小窗（贴边小图标：单击恢复、双击全屏、可拖动吸边） ----------
function miniBounds() {
  var ls = logicalSize(), ins = insets();
  var topMin = ins.top + MINI_MARGIN;
  var topMax = Math.max(topMin, ls[1] - ins.bottom - MINI_MARGIN - MINI);
  return { w: ls[0], h: ls[1], topMin: topMin, topMax: topMax };
}
function initMiniSide() {
  var sv = storeGet("miniSide"); // 3.3.2：存本地（不在设置列表里，setPref 写不进去）
  var v = Number(sv !== null ? sv : P("miniSide", -1));
  return (v === 0 || v === 1) ? v : -1;
}
function initMiniRatio() {
  var sv = storeGet("miniY");
  var v = Number(sv !== null ? sv : P("miniY", -1));
  if (!isFinite(v) || v < 0 || v > 100) return -1;
  return clamp(v / 100, 0, 1);
}
function showMini(w) {
  if (!w) return;
  if (!w.mini) {
    var v = null;
    safe("miniBuild", function () {
      v = C("UIView").alloc().initWithFrame_([0, 0, MINI, MINI]);
      v.setBackgroundColor_(white(0.96));
      v.setUserInteractionEnabled_(true);
      v.setClipsToBounds_(false);
      var ly = v.layer();
      ly.setCornerRadius_(MINI / 2);
      ly.setShadowColor_(rgba(0, 0, 0, 1).CGColor());
      ly.setShadowOpacity_(0.30);
      ly.setShadowRadius_(8);
      ly.setShadowOffset_([0, 2]);
      var ic = iconView(w.bundle, MINI_ICON);
      if (ic) { setFrame(ic, [(MINI - MINI_ICON) / 2, (MINI - MINI_ICON) / 2, MINI_ICON, MINI_ICON]); v.addSubview_(ic); }
      addGesture("UIPanGestureRecognizer", FW_PREFIX + "win.miniDrag", v);
      addGesture("UITapGestureRecognizer", FW_PREFIX + "win.miniTap", v);
      addGesture("UITapGestureRecognizer", FW_PREFIX + "win.miniDouble", v, function (g) {
        if (typeof g.setNumberOfTapsRequired_ === "function") g.setNumberOfTapsRequired_(2);
      });
    });
    if (!v) return;
    w.mini = v;
    stage.addSubview_(v);
  }
  setHidden(w.mini, false);
  layoutMini(w);
}
function layoutMini(w) {
  if (!w || !w.mini) return;
  var b = miniBounds();
  var side = w.miniSide === 0 ? 0 : 1;
  var ratio = w.miniRatio;
  if (ratio === undefined || ratio === null || ratio < 0) ratio = 0.5;
  var x = side === 0 ? MINI_MARGIN : b.w - MINI - MINI_MARGIN;
  var y = b.topMin + clamp(ratio, 0, 1) * (b.topMax - b.topMin);
  w.miniPos = [x, y];
  setFrame(w.mini, [x, y, MINI, MINI]);
}
function minimizeWindow(w, side, keepRel) {
  if (!w || w.releasing || w.mode === "mini") return;
  closeNav(w);
  hideDelZone();
  if (!keepRel) saveRel(w);
  var ls = logicalSize();
  if (side !== 0 && side !== 1) {
    if (w.miniSide === 0 || w.miniSide === 1) side = w.miniSide;
    else side = (w.frame[0] + w.frame[2] / 2) < ls[0] / 2 ? 0 : 1;
  }
  w.miniSide = side;
  if (w.miniRatio === undefined || w.miniRatio === null || w.miniRatio < 0) {
    var b = miniBounds();
    var cy = w.frame[1] + w.frame[3] / 2;
    w.miniRatio = clamp((cy - b.topMin) / Math.max(1, b.topMax - b.topMin), 0, 1);
  }
  w.mode = "mini";
  setHidden(w.group, true);
  showMini(w);
  saveMiniPos(w);
  log("[FloatWin] minimized " + w.bundle + " -> side " + side);
}
function restoreWindow(w) {
  if (!w || w.releasing || w.mode !== "mini") return;
  w.mode = "win";
  if (w.mini) setHidden(w.mini, true);
  setHidden(w.group, false);
  layoutWindow(w, frameFromRel(w));
  saveRel(w);
  log("[FloatWin] restored " + w.bundle + " " + Math.round(w.frame[2]) + "x" + Math.round(w.frame[3]));
}
function saveMiniPos(w) {
  safe("saveMini", function () {
    storeSet("miniY", Math.round(clamp(w.miniRatio, 0, 1) * 100)); // 3.3.2：改存本地（两种引擎通用）
    storeSet("miniSide", w.miniSide === 0 ? 0 : 1);
  });
}
function miniDrag(g) {
  var w = win;
  if (!w || w.releasing || w.mode !== "mini" || !w.mini) return;
  var st = gState(g);
  if (st === 1) {
    var pos = w.miniPos || [0, 0];
    w.miniDrag = { pt: gPoint(g), x: pos[0], y: pos[1] };
    return;
  }
  if (!w.miniDrag) return;
  if (st === 4 || st === 5) { w.miniDrag = null; return; }
  if (st === 2 || st === 3) {
    var p = gPoint(g), b = miniBounds();
    var nx = clamp(w.miniDrag.x + (p[0] - w.miniDrag.pt[0]), 0, b.w - MINI);
    var ny = clamp(w.miniDrag.y + (p[1] - w.miniDrag.pt[1]), b.topMin, b.topMax);
    w.miniPos = [nx, ny];
    setFrame(w.mini, [nx, ny, MINI, MINI]);
    if (st === 3) {
      w.miniDrag = null;
      w.miniSide = (nx + MINI / 2 < b.w / 2) ? 0 : 1;
      w.miniRatio = clamp((ny - b.topMin) / Math.max(1, b.topMax - b.topMin), 0, 1);
      layoutMini(w);
      saveMiniPos(w);
      log("[FloatWin] mini moved side " + w.miniSide);
    }
  }
}
function miniTap(g) {
  var w = win;
  if (!w || w.releasing || w.mode !== "mini" || gState(g) !== 3) return;
  w.miniTapSeq = (w.miniTapSeq || 0) + 1;
  var seq = w.miniTapSeq;
  after(0.26, function () {
    if (!w || w.releasing || w.mode !== "mini" || w.miniTapSeq !== seq) return;
    restoreWindow(w);
  });
}
function miniDouble(g) {
  var w = win;
  if (!w || w.releasing || w.mode !== "mini" || gState(g) !== 3) return;
  w.miniTapSeq = (w.miniTapSeq || 0) + 1;
  fullscreenWindow(w, "miniDouble");
}
// 进入全屏：释放小窗并让 App 全屏打开
function fullscreenWindow(w, why) {
  if (!w || w.releasing) return;
  var b = w.bundle;
  log("[FloatWin] fullscreen " + b + " (" + why + ")");
  closeWindow(w, true);
  var ok = safe("launchFull", function () {
    shared("UIApplication", "sharedApplication").launchApplicationWithIdentifier_suspended_(b, false);
    return true;
  }, false);
  if (!ok) showToast("无法全屏打开 " + appName(b));
}

// ---------- 拖动时的底部删除区 ----------
function ensureDelZone() {
  if (delZone || !stage) return delZone;
  var ls = logicalSize(), ins = insets();
  var w = Math.min(ls[0] - 40, 300), h = 48;
  var v = null;
  safe("delZoneBuild", function () {
    v = C("UIView").alloc().initWithFrame_([(ls[0] - w) / 2, ls[1] - ins.bottom - h - 10, w, h]);
    v.setBackgroundColor_(rgba(1, 0.23, 0.19, 0.62));
    v.setUserInteractionEnabled_(false);
    v.layer().setCornerRadius_(h / 2);
    v.setClipsToBounds_(true);
    var l = label([0, 0, w, h], "松手关闭小窗", 13, white(0.98), 1);
    if (l) v.addSubview_(l);
    v.setHidden_(true);
    stage.addSubview_(v);
  });
  delZone = v;
  return delZone;
}
function showDelZone(near, hot) {
  var v = ensureDelZone();
  if (!v) return;
  near = !!near;
  if (near && !delShown) safe("delFront", function () { stage.bringSubviewToFront_(v); });
  delShown = near;
  setHidden(v, !near);
  if (near) {
    if (delHot !== !!hot) {
      delHot = !!hot;
      setBg(v, hot ? rgba(1, 0.23, 0.19, 0.96) : rgba(1, 0.23, 0.19, 0.62));
    }
  } else {
    delHot = false;
  }
}
function hideDelZone() {
  if (delZone) setHidden(delZone, true);
  delHot = false;
  delShown = false;
}

// ---------- 创建 / 打开 / 关闭小窗 ----------
function createWindow(bundle, scene) {
  if (!holder || !stage) return;
  if (win) closeWindow(win, false);
  var ins = insets();
  var m0 = metricsFor(scene);
  var sz0 = m0.sz, crop0 = m0.crop;
  var width = defaultWidth();
  var totalH = width * m0.dispH / m0.dispW;
  var startX = 10 + (orientation.land ? 10 : 0), startY = ins.top + 6;

  var group = plainView([0, 0, width, totalH], null, 0);
  if (!group) return;
  group.setBackgroundColor_(clearColor());
  group.setUserInteractionEnabled_(true);
  // 3.1.0：不再给整个小窗加阴影（原先 layer.shadowPath 传跨桥的 CGPath，异常时会在屏幕上渲染出黑色大块；
  // 无 path 的离屏阴影对远程场景图层也不稳定）。界面靠白色圆角卡片 + 白边已经够清晰。

  // 内容区：白色圆角卡片，App 画面铺满（竖屏裁掉顶部状态栏区域）
  var clip = plainView([0, 0, width, totalH], white(0.98), WIN_RADIUS);
  if (!clip) return;
  clip.setUserInteractionEnabled_(true);
  clip.setClipsToBounds_(true);
  var box = plainView([0, crop0, sz0[0], sz0[1] - crop0], clearColor(), 0);
  if (!box) return;
  box.setUserInteractionEnabled_(true);
  clip.addSubview_(box);

  // 3.1.0：防黑屏遮挡层（在内容上面）：切 App / 滑任务卡片 / 场景被系统暂停时，
  // 先把它显示出来（里面是最近一帧正常画面快照，没截到就是白底卡片），盖住场景变黑的那几百毫秒。
  var shield = plainView([0, 0, width, totalH], white(0.98), 0);
  if (shield) {
    shield.setUserInteractionEnabled_(false);
    setHidden(shield, true);
    clip.addSubview_(shield);
  }

  // 白色细边：沿窗口四周一圈白边（小窗放大 / 缩小都一直保留）
  var rim = null;
  safe("rimBuild", function () {
    rim = C("UIView").alloc().initWithFrame_([0, 0, width, totalH]);
    rim.setBackgroundColor_(clearColor());
    rim.setUserInteractionEnabled_(false);
    var rl = rim.layer();
    rl.setCornerRadius_(WIN_RADIUS);
    rl.setBorderWidth_(RIM_W);
    rl.setBorderColor_(white(0.96).CGColor());
    rim.setClipsToBounds_(true);
  });

  // 左 / 右 / 上 / 下四边白边热区（3.0.6）：按到白边立刻加粗并可直接拖动，不用长按；
  // 用 minimumPressDuration = 0 的长按手势，按下即 began（白边变粗），移动即 changed（缩放），松手 ended（恢复）。
  // 种类直接由手势名区分（不再依赖 gesture.view()，它在脚本桥里不可靠 → 3.0.5 之前拖边没反应的原因）。
  var edgeL = edgeZone("win.edgeL", 1);
  var edgeR = edgeZone("win.edgeR", 2);
  var edgeT = edgeZone("win.edgeT", 4);
  var edgeB = edgeZone("win.edgeB", 3);

  // 三个按钮展开时的窗口内透明阻挡层：菜单展开时挡住 App 画面，点击由 stage 的 win.stageTap 统一判定
  var navCover = plainView([0, 0, width, totalH], clearColor(), 0);
  if (navCover) {
    navCover.setUserInteractionEnabled_(true);
    setHidden(navCover, true);
  }

  // 顶部正中三个小点（指示条）：点按展开三个按钮，按住拖动移动小窗
  var nav = null, navPill = null, dots = [];
  safe("navBuild", function () {
    nav = C("UIView").alloc().initWithFrame_([(width - NAV_W) / 2, NAV_TOP, NAV_W, NAV_H]);
    nav.setBackgroundColor_(clearColor());
    nav.setUserInteractionEnabled_(true);
    navPill = C("UIView").alloc().initWithFrame_([(NAV_W - NAV_PILL_W) / 2, (NAV_H - NAV_PILL_H) / 2, NAV_PILL_W, NAV_PILL_H]);
    navPill.setBackgroundColor_(white(0.94));
    navPill.setUserInteractionEnabled_(false);
    navPill.layer().setCornerRadius_(NAV_PILL_H / 2);
    addShadow(navPill, 0.30, 2.5, 0.5);
    nav.addSubview_(navPill);
    var totalW = DOT * 3 + DOT_GAP * 2;
    for (var i = 0; i < 3; i++) {
      var dot = C("UIView").alloc().initWithFrame_([(NAV_PILL_W - totalW) / 2 + i * (DOT + DOT_GAP), (NAV_PILL_H - DOT) / 2, DOT, DOT]);
      dot.setBackgroundColor_(rgba(0.10, 0.11, 0.14, 0.92));
      dot.setUserInteractionEnabled_(false);
      dot.layer().setCornerRadius_(DOT / 2);
      navPill.addSubview_(dot);
      dots.push(dot);
    }
    addGesture("UILongPressGestureRecognizer", FW_PREFIX + "win.nav.drag", nav, function (g) {
      // 3.2.0：按住三个小点 0.3 秒即可拖动窗口（轻微手抖不会让长按失败）
      g.setMinimumPressDuration_(0.3);
      g.setAllowableMovement_(40);
    });
  });

  // 三个按钮：关闭 / 放大(全屏) / 缩小(迷你小窗)（默认隐藏，点三个小点后出现）
  var btnClose = navButton("关闭", rgba(0.92, 0.22, 0.20, 1), white(0.97), "close");
  var btnFull = navButton("放大", rgba(0.10, 0.11, 0.13, 0.95), white(0.97), "full");
  var btnMin = navButton("缩小", rgba(0.10, 0.11, 0.13, 0.95), white(0.97), "min");
  setHidden(btnClose, true);
  setHidden(btnFull, true);
  setHidden(btnMin, true);

  group.addSubview_(clip);
  if (rim) group.addSubview_(rim);
  if (edgeL) group.addSubview_(edgeL);
  if (edgeR) group.addSubview_(edgeR);
  if (edgeT) group.addSubview_(edgeT);
  if (edgeB) group.addSubview_(edgeB);
  if (navCover) group.addSubview_(navCover);
  if (nav) group.addSubview_(nav);
  if (btnClose) group.addSubview_(btnClose);
  if (btnFull) group.addSubview_(btnFull);
  if (btnMin) group.addSubview_(btnMin);

  win = {
    bundle: bundle, scene: null, presenter: null, pview: null,
    sceneVC: null, sceneInner: null, sceneHandle: null, sceneMgr: null, usedNativeView: false,
    deferPath: null, deferComp: null, handleWarned: false,
    group: group, clip: clip, rim: rim, box: box, shield: shield, snap: null, shieldOn: false, shieldAt: 0, shieldToken: "", snapAt: 0, shieldLogged: false,
    edgeL: edgeL, edgeR: edgeR, edgeT: edgeT, edgeB: edgeB,
    nav: nav, navPill: navPill, dots: dots,
    btnClose: btnClose, btnFull: btnFull, btnMin: btnMin, navCover: navCover,
    frame: [startX, startY, width, 0],
    sceneSize: sz0, crop: crop0, aspect: m0.dispH / m0.dispW,
    dispW: m0.dispW, dispH: m0.dispH, rot: m0.rot, orient: m0.orient, counter: m0.counter,
    mode: "win", navOpen: false,
    mini: null, miniPos: [0, 0], miniSide: initMiniSide(), miniRatio: initMiniRatio(),
    miniTapSeq: 0, miniDrag: null, rel: null,
    forward: false, releasing: false, drag: null, resize: null, resizeSeq: 0,
    keyboardLock: null, lockTries: 0, assertion: null,
    reqOrient: 0, reqAt: 0, unsupportedOrient: 0, orientLog: ""
  };
  if (!attachScene(win, scene)) {
    var bad = win;
    win = null;
    removeView(bad.group);
    stopPresenter(bad.presenter);
    showToast("无法把 " + appName(bundle) + " 放进小窗，看 jinsb 日志");
    return;
  }
  stage.addSubview_(group);
  if (handleView) safe("handleFront", function () { stage.bringSubviewToFront_(handleView); });
  lastFrontSeen = frontAppBundle() || "";
  shieldFrontSeen = lastFrontSeen;
  layoutWindow(win, [startX, startY, width, 0]);
  saveRel(win);
  lockKeyboard(win);
  rememberRecent(bundle);
  log("[FloatWin] opened " + bundle + " " + Math.round(win.frame[2]) + "x" + Math.round(win.frame[3]));
}

function openWindow(bundle) {
  if (!active || !ensureHost() || !bundle) return;
  bundle = String(bundle);
  if (bundle === "com.apple.springboard" || bundle === "null") return;
  if (win && !win.releasing && win.bundle === bundle) {
    if (win.mode === "mini") { restoreWindow(win); showToast(appName(bundle) + " 已恢复小窗"); }
    else showToast(appName(bundle) + " 已经在小窗中");
    return;
  }
  frontAt = -1e9; // 3.3.1：打开前强制读一次最新前台 App（不受 150ms 短缓存影响）
  var front = frontAppBundle();
  if (front && front === bundle) { showToast("请选择另一个 App（当前前台 App 不能放进小窗）"); return; }
  pendingOpen = null;
  if (win) closeWindow(win, false);
  var scene = sceneOf(bundle);
  if (scene) { createWindow(bundle, scene); return; }
  pendingOpen = bundle;
  var launched = safe("launchApp", function () {
    shared("UIApplication", "sharedApplication").launchApplicationWithIdentifier_suspended_(bundle, true);
    return true;
  }, false);
  if (!launched) {
    pendingOpen = null;
    showToast("无法启动 " + appName(bundle));
    return;
  }
  var tries = 0;
  (function poll() {
    if (pendingOpen !== bundle) return;
    tries++;
    var scn = sceneOf(bundle);
    if (scn) { pendingOpen = null; createWindow(bundle, scn); return; }
    if (tries < 24) { after(0.3, poll); return; }
    pendingOpen = null;
    showToast("打不开 " + appName(bundle));
    log("[FloatWin] no scene for " + bundle);
  })();
}

function teardownWindow(w, keepForeground) {
  if (!w || w.releasing) return;
  w.releasing = true;
  if (win === w) win = null;
  unlockKeyboard(w);
  kbRestore(); // 3.0.9：小窗没了，输入法恢复原样
  closeNav(w);
  hideDelZone();
  if (w.mini) { removeView(w.mini); w.mini = null; }
  w.miniTapSeq = (w.miniTapSeq || 0) + 1;
  w.miniDrag = null;
  w.drag = null;
  w.resize = null;
  w.resizeSeq = (w.resizeSeq || 0) + 1;
  w.reqOrient = 0; w.reqAt = 0; w.reqTries = 0; w.unsupportedOrient = 0; w.orientLog = "";
  if (w.assertion) { safe("rbsInv", function () { w.assertion.invalidate(); }); w.assertion = null; }
  if (w.snap) { removeView(w.snap); w.snap = null; }
  w.shieldToken = ""; w.snapAt = 0; w.needShield = "";
  removeView(w.group);
  if (hiddenSeen) hiddenSeen.clear(); // 3.3.0：清掉去重表，避免关窗后还持有视图引用
  // 3.3.1：统一清理旧场景（注销前台句柄、invalidate 场景视图 / VC / presenter、移除旧画面）
  detachSceneView(w);
  w.deferPath = null;
  releaseScene(w, keepForeground);
}
function closeWindow(w, keepForeground) {
  if (!w) return;
  teardownWindow(w, keepForeground);
  log("[FloatWin] closed " + w.bundle + (keepForeground ? " (to fullscreen)" : ""));
}

// ---------- 拖动小窗：移动 / 底部删除区关闭 / 拖到左右边缘挂起 ----------
function navDrag(g) {
  var w = win;
  if (!w || w.releasing || w.mode !== "win") return;
  var st = gState(g);
  if (st === 1) {
    if (w.navOpen) closeNav(w);
    lastDragAt = Date.now();
    w.drag = { loc: gPoint(g), frame: w.frame.slice(), moved: false, relBefore: w.rel };
    log("[FloatWin] drag start");
    return;
  }
  var d = w.drag;
  if (!d) return;
  if (st === 4 || st === 5) {
    w.drag = null;
    hideDelZone();
    lastDragAt = Date.now();
    return;
  }
  if (st === 2 || st === 3) {
    var p = gPoint(g), ls = logicalSize();
    var rawX = d.frame[0] + (p[0] - d.loc[0]);
    var rawY = d.frame[1] + (p[1] - d.loc[1]);
    var fw = d.frame[2], fh = d.frame[3];
    var navCy = rawY + NAV_TOP + NAV_H / 2;
    var inDel = navCy >= ls[1] - DEL_H;
    var nearDel = navCy >= ls[1] - DEL_WAKE;
    showDelZone(nearDel, inDel);
    layoutWindow(w, [rawX, rawY, fw, fh], true, true); // 拖动中自由跟随手指
    d.moved = Math.abs(rawX - d.frame[0]) + Math.abs(rawY - d.frame[1]) > 4;
    if (st === 3) {
      w.drag = null;
      hideDelZone();
      lastDragAt = Date.now();
      if (inDel) {
        log("[FloatWin] dropped in delete zone");
        closeWindow(w, false);
        return;
      }
      if (d.moved && (rawX <= 2 || rawX + fw >= ls[0] - 2)) {
        var side = rawX <= 2 ? 0 : 1;
        log("[FloatWin] hung on side " + side);
        if (d.relBefore) w.rel = d.relBefore; // 挂起后恢复时回到拖动前的位置/大小，而不是被拖出屏幕的位置
        minimizeWindow(w, side, true);
        return;
      }
      layoutWindow(w, [rawX, rawY, fw, fh]); // 松手不在边缘/删除区：夹回屏幕内
      saveRel(w);
      log("[FloatWin] moved to " + Math.round(w.frame[0]) + "," + Math.round(w.frame[1]));
    }
  }
}

// ---------- 缩放：四边白边（按住即加粗，松手恢复；左右只改宽 / 上下只改高，各自对称；拉过极限 → 迷你 / 全屏） ----------
// 白边视觉反馈：按住白边时把边框加粗，松手 / 取消 / 退出时恢复原粗细
function setRimWidth(w, active) {
  if (!w || !w.rim) return;
  safe("rimWidth", function () { w.rim.layer().setBorderWidth_(active ? RIM_W_ACTIVE : RIM_W); });
}
// 四边热区视图：透明、贴着白边；手势名就是方向（left/right/top/bottom），不依赖 gesture.view()
function edgeZone(name, tag) {
  var v = plainView([0, 0, EDGE, EDGE], clearColor(), 0);
  if (!v) return null;
  v.setUserInteractionEnabled_(true);
  v.setTag_(tag);
  addGesture("UILongPressGestureRecognizer", FW_PREFIX + name, v, function (g) {
    g.setMinimumPressDuration_(0);   // 不用长按：按到白边立刻开始
    g.setAllowableMovement_(10000);  // 之后随便拖
  });
  return v;
}
function resizeStart(w, kind, pt) {
  if (w.navOpen) closeNav(w);
  lastDragAt = Date.now();
  var horiz = (kind === "left" || kind === "right");
  w.fitNarrow = false; // 用户开始手动调大小：不再算「自动收窄形态」
  w.resize = {
    kind: kind, horiz: horiz, pt: pt, frame: w.frame.slice(),
    base: horiz ? w.frame[2] : w.frame[3],
    raw: horiz ? w.frame[2] : w.frame[3], over: "", moved: false,
    holdSeq: 0, holdPending: false, relBefore: w.rel, seq: (w.resizeSeq = (w.resizeSeq || 0) + 1)
  };
  setRimWidth(w, true);
  log("[FloatWin] resize start (" + kind + ") " + Math.round(w.frame[2]) + "x" + Math.round(w.frame[3]));
}
// 3.0.7 宽高解耦：
//   · 拖左 / 右边：只改宽度 → 左右两边同时对称变化（中心 x 不动），高度、上下边完全不动
//   · 拖上 / 下边：只改高度 → 上下两边同时对称变化（中心 y 不动），宽度、左右边完全不动
// 3.0.8：极限范围必须包含「按住瞬间的尺寸」——横屏里放竖屏 App 的默认窗口宽 173.7pt < 横屏最小宽 287pt、
//   高 355pt 正好 = 横屏最大高，原来一到极限外一拉就判 over=mini / full，松手直接变迷你小窗（看起来就是「自动收起来」）。
//   现在 lo/hi 取「常规极限 ∪ 起点」：起点本身永远不越界，只有相对起点再拉开 16pt 才算越过极限。
function resizeMove(w, p, st) {
  var r = w.resize;
  if (!r) return;
  var fr = r.frame;
  var dx = p[0] - r.pt[0], dy = p[1] - r.pt[1];
  if (Math.abs(dx) + Math.abs(dy) > 0.5) r.moved = true;
  var raw, minL, maxL, base, over = "";
  if (r.horiz) {
    var limW = widthLimits();
    base = fr[2];
    minL = limW.min; maxL = limW.max;
    raw = r.kind === "right" ? fr[2] + 2 * dx : fr[2] - 2 * dx;   // 往右/往左拉 → 左右两边各扩 dx
  } else {
    var limH = heightLimits(w);
    base = fr[3];
    minL = limH.min; maxL = limH.max;
    raw = r.kind === "bottom" ? fr[3] + 2 * dy : fr[3] - 2 * dy; // 往下/往上拉 → 上下两边各扩 dy
  }
  var lo = Math.min(minL, base), hi = Math.max(maxL, base);
  var n = clamp(raw, lo, hi);
  if (r.horiz) {
    var cx = fr[0] + fr[2] / 2;
    layoutWindow(w, [cx - n / 2, fr[1], n, fr[3]], true);   // 中心 x 不动：左右两边各变 n/2
  } else {
    var cy = fr[1] + fr[3] / 2;
    layoutWindow(w, [fr[0], cy - n / 2, fr[2], n], true);   // 中心 y 不动：上下两边各变 n/2
  }
  r.raw = raw; r.lo = lo; r.hi = hi;
  if (raw <= lo - OVER_PULL) over = "mini";
  else if (raw >= hi + OVER_PULL) over = "full";
  r.over = over;
  // 放大到最大极限后继续外拉并停顿 → 全屏
  if (raw >= hi + HOLD_PULL) {
    if (!r.holdPending) {
      r.holdPending = true;
      r.holdSeq++;
      var hs = r.holdSeq, rs = r.seq, token = w.resizeSeq, limTop = hi;
      after(HOLD_FULL_MS / 1000, function () {
        if (!w || w.releasing || w.resize !== r || w.resizeSeq !== token) return;
        if (r.seq !== rs || r.holdSeq !== hs || !r.holdPending) return;
        if (r.raw >= limTop + HOLD_PULL) {
          log("[FloatWin] held at max -> fullscreen");
          w.resize = null;
          w.resizeSeq++;
          setRimWidth(w, false);
          fullscreenWindow(w, "holdMax");
        }
      });
    }
  } else if (r.holdPending) {
    r.holdPending = false;
    r.holdSeq++;
  }
  if (st === 3) resizeEnd(w);
}
function resizeEnd(w) {
  var r = w.resize;
  if (!r) return;
  var over = r.over;
  w.resize = null;
  w.resizeSeq++;
  setRimWidth(w, false);
  lastDragAt = Date.now();
  if (!r.moved) { log("[FloatWin] edge pressed (no move)"); return; }
  if (over === "mini") {
    if (r.relBefore) w.rel = r.relBefore; // 迷你恢复时保持挂起前的大小/位置
    log("[FloatWin] resize past min -> mini");
    minimizeWindow(w, undefined, true);
    return;
  }
  if (over === "full") {
    log("[FloatWin] resize past max -> fullscreen");
    fullscreenWindow(w, "resize");
    return;
  }
  saveRel(w);
  log("[FloatWin] resized to " + Math.round(w.frame[2]) + "x" + Math.round(w.frame[3]) + " (" + r.kind + ")");
}
function edgeDrag(g, kind) {
  var w = win;
  if (!w || w.releasing || w.mode !== "win") return;
  if (!kind) return;
  var st = gState(g);
  if (st === 1) {
    if (!w.resize) resizeStart(w, kind, gPoint(g));
    return;
  }
  if (st === 2 || st === 3) { if (w.resize) resizeMove(w, gPoint(g), st); return; }
  if (st === 4 || st === 5) {
    // 手势取消 / 失败：清掉状态并把白边恢复原粗细
    if (w.resize) { w.resize = null; w.resizeSeq = (w.resizeSeq || 0) + 1; }
    setRimWidth(w, false);
  }
}

// ---------- 输入法（键盘）显示在小窗里（3.0.9） ----------
// 小窗里的 App 输入时，系统键盘（UIInputSetHostView）默认整条铺在屏幕底部、在小窗外面。
// 这里把键盘宿主视图按「小窗宽度」等比缩放并贴到小窗底部内侧：键盘窗口的 content 仍然整幅渲染，
// 只改它的 transform / center（不改 bounds），键盘内部布局和按键命中都不受影响（UIKit 会按 transform 换算触摸点）。
var kbHost = null;        // 最近一次布局的键盘宿主视图（UIInputSetHostView）
var kbInside = false;     // 当前是否已经缩放并贴在小窗里
var kbLast = "";          // 上次应用的参数（窗口拖动时避免重复设置）
var kbLastView = null;    // 上次应用的键盘视图（换了实例必须重新设置）
var kbPlacedOnce = false;

// 逻辑坐标（stage 内，小窗 frame 用的坐标系）→ 宿主窗口的屏幕坐标
// （stage 以物理屏幕中心为轴旋转了 orientation.rot，物理屏幕尺寸 = physScreen()）
function logicalPointToPhys(px, py) {
  var ls = logicalSize(), ps = physScreen();
  var t = rotationTransform(orientation.rot);
  var ox = px - ls[0] / 2, oy = py - ls[1] / 2;
  return [ps[2] / 2 + t[0] * ox + t[2] * oy, ps[3] / 2 + t[1] * ox + t[3] * oy];
}
// 小窗在屏幕坐标里的矩形（输入法窗口坐标 = 屏幕坐标）
function physWindowRect(w) {
  if (!w || !w.frame) return null;
  var f = w.frame;
  var a = logicalPointToPhys(f[0], f[1]);
  var b = logicalPointToPhys(f[0] + f[2], f[1] + f[3]);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])];
}
// 键盘当前尺寸（宽、高）。有些系统里 host 自身铺满整屏，真正的键盘是它里面最高的子视图。
function kbMetricsOf(kv) {
  var ps = physScreen();
  var maxH = ps[3] * 0.75;
  var b = toArray(kv.bounds());
  if (!b || b.length < 4) return null;
  var w = Number(b[2]) || 0, h = Number(b[3]) || 0;
  if (!(w > 0) || !(h > 60)) return null;
  if (h > maxH) {
    var best = null;
    safe("kbSubs", function () {
      var subs = toArray(kv.subviews());
      for (var i = 0; i < subs.length; i++) {
        var sv = subs[i];
        var sf = toArray(sv.frame());
        if (!sf || sf.length < 4) continue;
        var sh = Number(sf[3]) || 0, sw = Number(sf[2]) || 0;
        if (sh > 60 && sh <= maxH && sw > 60 && (!best || sh > best[1])) best = [sw, sh];
      }
    });
    if (!best) return null;
    w = best[0]; h = best[1];
  }
  return [w, h];
}
function kbRestore() {
  kbLast = "";
  kbLastView = null;
  if (!kbHost || !kbInside) { kbInside = false; return; }
  kbInside = false;
  var kv = kbHost, ps = physScreen();
  var m = safe("kbRestoreM", function () { return kbMetricsOf(kv); }, null);
  safe("kbRestore", function () {
    kv.setTransform_([1, 0, 0, 1, 0, 0]);
    if (m) kv.setCenter_([ps[2] / 2, ps[3] - m[1] / 2]); // 贴回屏幕底部
  });
  log("[FloatWin] keyboard restored");
}
function kbReposition() {
  var kv = kbHost;
  if (!kv) return;
  var w = win;
  if (w && w.usedNativeView) { if (kbInside) kbRestore(); return; } // 3.2.0：原生场景视图自带键盘
  if (Date.now() < rotHoldUntil) return; // 3.1.0：系统旋转动画期间不要缩放键盘
  var want = !!(active && switchOn && w && !w.releasing && w.mode === "win" && Pbool("keyboard", true) && stage && !isLockScreen());
  var m = want ? safe("kbMetrics", function () { return kbMetricsOf(kv); }, null) : null;
  if (!m) { if (kbInside) kbRestore(); return; }
  var dst = physWindowRect(w);
  if (!dst || !(dst[2] > 80) || !(dst[3] > 80)) return;
  var kw = m[0], kh = m[1];
  // 键盘宽度缩到小窗内侧（留 6pt 给白边），不大于原始尺寸
  var s = Math.min(1, (dst[2] - 6) / kw);
  if (!(s > 0.08)) s = 0.08;
  var cx = dst[0] + dst[2] / 2;
  var cy = dst[1] + dst[3] - 3 - (kh * s) / 2;
  var key = Math.round(s * 1000) + "|" + Math.round(cx * 10) + "|" + Math.round(cy * 10);
  if (kbInside && kbLastView === kv && key === kbLast) return;
  kbLast = key;
  kbLastView = kv;
  kbInside = true;
  safe("kbPlace", function () {
    kv.setTransform_([s, 0, 0, s, 0, 0]);
    kv.setCenter_([cx, cy]);
  });
  if (!kbPlacedOnce) {
    kbPlacedOnce = true;
    log("[FloatWin] keyboard placed in window " + Math.round(kw) + "x" + Math.round(kh) + " scale " + s.toFixed(2));
  }
}

// ---------- 键盘焦点（在小窗里打字） ----------
function lockKeyboard(w) {
  if (!w || !w.scene || w.keyboardLock || w.releasing) return;
  if ((w.lockTries || 0) > 12) return;
  w.lockTries = (w.lockTries || 0) + 1;
  var lock = safe("kbLock", function () {
    var app = shared("UIApplication", "sharedApplication");
    if (!app.respondsToSelector_("keyboardFocusController")) return null;
    var focus = app.keyboardFocusController();
    var Target = C("SBKeyboardFocusTarget");
    var Reason = C("SBKeyboardFocusLockReason");
    if (!focus || !Target || !Reason) return null;
    var target = Target.call("targetForFBScene:", w.scene);
    var hostSc = hostScene();
    var reason = Reason.transientOverlayOwningKeyboard();
    if (!target || !hostSc || !reason) return null;
    return focus.call("deferFromSBWindowScene:toTarget:lockReason:", hostSc, target, reason);
  }, null);
  if (lock) {
    w.keyboardLock = lock;
    w.lockTries = 0;
    whenGone(lock, "invalidate", 0);
    log("[FloatWin] keyboard focus locked to " + w.bundle);
  }
}
function unlockKeyboard(w) {
  if (w && w.keyboardLock) safe("kbUnlock", function () { w.keyboardLock.invalidate(); });
  if (w) { w.keyboardLock = null; w.lockTries = 0; }
}
// 3.2.0：触摸我们自己的宿主窗口时不要让系统把键盘焦点从 App 抢回 SpringBoard（同 MilkyWay）。
// 输入法（InputUI）是独立进程；App 显示在 SpringBoard 的场景视图里时，只有键盘焦点一直留在 App 上，
// 键盘才会作为场景的一部分留在小窗里。
function isOwnHostWindow(winObj) {
  if (!winObj || !host) return false;
  if (winObj === host) return true;
  try { if (Number(winObj.tag()) === HOST_TAG) return true; } catch (e) {}
  try { return !!winObj.isEqual_(host); } catch (e2) { return false; }
}
safe("kbFocusHookA", function () {
  if (!C("SBKeyboardFocusCoordinator")) return;
  hook("SBKeyboardFocusCoordinator", "shouldAllowInteractionTrackingKeyboardFocusUpdateForWindow:", function (self, orig, winObj) {
    if (active && isOwnHostWindow(winObj)) return false;
    return orig(winObj);
  });
});
safe("kbFocusHookB", function () {
  if (!C("SpringBoard")) return;
  hook("SpringBoard", "_systemShellAllowsInteractionTrackingKeyboardFocusUpdateForWindow:", function (self, orig, winObj) {
    if (active && isOwnHostWindow(winObj)) return false;
    return orig(winObj);
  });
});
// 3.0.9：每次键盘宿主视图重新布局（弹出 / 换高度 / 候选栏 / emoji 面板 / 收起）时把键盘放进小窗
safe("kbHostHook", function () {
  if (!hook("UIInputSetHostView", "layoutSubviews", function (self, orig) {
    var r = orig();
    // 3.2.0：原生场景视图模式下键盘（InputUI）由场景自己托管、已经画在小窗内容里，
    // 不能再按旧办法把 SpringBoard 的键盘宿主视图缩放拖到窗口底部（那会把小窗内的键盘弄变形）
    if (win && win.usedNativeView) {
      if (kbInside) kbRestore();
      kbHost = null;
      return r;
    }
    kbHost = self;
    if (active && switchOn) kbReposition();
    return r;
  })) return;
  log("[FloatWin] keyboard host hook ready");
});

// ---------- 系统 hook：防止系统把托管场景切后台（打开别的 App 时小窗保持不动） ----------
// 注意：这里不再「系统把托管 App 拉到前台就自动关闭小窗」——之前那样做会导致打开别的 App 时小窗被误关。
// 只有用户主动点「放大 / 缩小 / 关闭 / 拖边缘」才会关小窗或进入全屏。
safe("sceneHook", function () {
  hook("FBScene", "updateSettings:withTransitionContext:completion:", function (scene, orig, settings) {
    if (ownSceneUpdate > 0) return orig();
    var w = win;
    if (!active || !w || w.releasing || !w.scene || !settings) return orig();
    // 3.3.0：先用对象比较快速排除无关场景，再查标识；锁屏检查放在匹配之后（原来每次系统场景更新都要查锁屏）
    if (scene !== w.scene && !sceneMatches(w, scene)) return orig();
    if (isLockScreen()) return orig();
    var patch = safe("hostedPatch", function () {
      var bg = settings.respondsToSelector_("isForeground") && !settings.isForeground();
      var occ = settings.respondsToSelector_("isOccluded") && settings.isOccluded();
      var deact = settings.respondsToSelector_("deactivationReasons") && Number(settings.deactivationReasons()) !== 0;
      if (!bg && !occ && !deact) return null;
      var copy = settings.mutableCopy();
      if (!copy) return null;
      patchActiveSettings(copy);
      if (bg) w.forward = true;
      return copy;
    }, null);
    if (patch) {
      requestShield(w, "background update");
      if (!(Date.now() - (w.bgBlockedAt || 0) < 3000)) {
        w.bgBlockedAt = Date.now();
        log("[FloatWin] blocked background update for " + w.bundle);
      }
    }
    return patch ? orig(patch) : orig();
  });
});

// 场景设置对象的标识（给下面的 hook 判断是不是托管中的那个 App）
function settingsIdentifier(obj) {
  // 3.3.0：整个探测过程一次 try 包住（原来每个选择器都套一层 safe，系统频繁调 setDeactivationReasons: 时开销很大）
  return safe("setId", function () {
    if (!obj) return "";
    var names = ["identifier", "_identifier", "_sceneIdentifier", "sceneIdentifier", "_bundleIdentifier", "persistentIdentifier", "_sceneID", "sceneID"];
    for (var i = 0; i < names.length; i++) {
      var sel = names[i];
      if (typeof obj.respondsToSelector_ !== "function" || !obj.respondsToSelector_(sel)) continue;
      var v = (typeof obj.call === "function") ? obj.call(sel) : (typeof obj[sel] === "function" ? obj[sel]() : null);
      if (v) {
        var sv = String(v);
        if (sv && sv !== "null" && sv !== "undefined") return sv;
      }
    }
    var keys = ["_identifier", "_sceneIdentifier", "_bundleIdentifier"];
    if (typeof obj.valueForKey_ === "function") {
      for (var k = 0; k < keys.length; k++) {
        var vv = obj.valueForKey_(keys[k]);
        if (vv) return String(vv);
      }
    }
    return "";
  }, "");
}
// iOS 26/27：系统还会直接对 UIMutableApplicationSceneSettings 调 setDeactivationReasons:（不经过 FBScene hook），
// 托管 App 的设置副本上把非 0 的 deactivationReasons 挡成 0（照 MilkyWay 的做法）。
// 3.0.7：如果这个设置对象取不到场景标识（iOS 27 改了内部字段名等），也直接挡掉——同 MilkyWay 的兜底。
safe("settingsHook", function () {
  if (!C("UIMutableApplicationSceneSettings")) return;
  hook("UIMutableApplicationSceneSettings", "setDeactivationReasons:", function (self, orig, reasons) {
    var w = win;
    if (Number(reasons) !== 0 && active && w && !w.releasing && w.bundle && !isLockScreen()) {
      var id = settingsIdentifier(self);
      // 3.1.0：取不到标识时不再无差别拦截（以前会把系统里所有场景的 deactivation 都改成 0，
      // 旋转 / 切 App 时把前台 App 和系统界面一起弄黑）。现在只拦明确属于托管 App 的那一个场景；
      // 拿不到标识时交给 FBScene hook + 周期 keepSceneActive 兜底。
      if (id && id.indexOf(String(w.bundle)) >= 0) { requestShield(w, "deactivation"); return orig(0); }
    }
    return orig();
  });
});
// 激活状态组件是否属于我们托管的场景（3.0.7 独立成函数并放宽标识匹配）
function activationMatches(self, w) {
  return safe("actMatch", function () {
    if (!self || !w || !w.scene) return false;
    if (!self.respondsToSelector_("hostScene")) return false;
    var hs = self.hostScene();
    if (!hs) return false;
    if (safe("actEq", function () { return !!hs.isEqual_(w.scene); }, false)) return true;
    if (sceneMatches(w, hs)) return true;
    var sid = sceneIdOf(hs);
    if (!sid && hs.respondsToSelector_("identityToken")) {
      var tok = hs.identityToken();
      if (tok && tok.respondsToSelector_("identifier")) sid = String(tok.identifier() || "");
    }
    return !!(sid && w.bundle && sid.indexOf(String(w.bundle)) >= 0);
  }, false);
}
// iOS 26/27：_UISceneHostingActivationStateHostComponent 用 _foregroundAssertionCount 决定场景是否渲染，
// 它独立于 FBScene.foreground / deactivationReasons。打开别的 App 时它会 setForeground:NO → 托管画面黑一下；
// 这里是托管中的场景就挡回去。
safe("actStateHook", function () {
  if (!C("_UISceneHostingActivationStateHostComponent")) return;
  hook("_UISceneHostingActivationStateHostComponent", "setForeground:", function (self, orig, fg) {
    if (!fg && active) {
      var w = win;
      if (w && !w.releasing && w.scene && !isLockScreen() && activationMatches(self, w)) {
        requestShield(w, "foreground drop");
        if (!(Date.now() - (w.actBlockedAt || 0) < 3000)) {
          w.actBlockedAt = Date.now();
          log("[FloatWin] blocked foreground drop for " + w.bundle);
        }
        return orig(true);
      }
    }
    return orig();
  });
});
// 周期性再推一次 foreground=YES（照 MilkyWay 的 keep-alive timer，约 1 秒一次）；
// force=true：刚切到别的 App 时立刻推，不等节流（3.0.7）
var lastFgPush = 0, lastFrontSeen = "";
function pushForeground(w, force) {
  var now = Date.now();
  if (!force && now - lastFgPush < 900) return;
  lastFgPush = now;
  if (!w || w.releasing || !w.scene) return;
  safe("pushFg", function () {
    if (!w.scene.isValid()) return;
    var cur = w.scene.settings();
    if (!cur || !cur.respondsToSelector_("mutableCopy")) return;
    var copy = cur.mutableCopy();
    if (!copy) return;
    patchActiveSettings(copy);
    sceneUpdate(w.scene, copy);
  });
}

// 3.0.8：内容横竖形态变了（dispW/dispH 变，例如横屏里刚打开的支持横屏 App 接受了方向请求）时，
// 如果窗口是用户刚调好的（不是自动收窄形态），按当前实际像素重算 rel，别让旧 hr 按新宽高比把高度缩掉
// （横屏调完大小后 App 转方向，窗口忽然变矮一条 —— 也会被看成「自动收起来」）。
function resyncRelToFrame(w) {
  if (!w || !w.frame || !w.rel || w.fitNarrow || !(w.frame[2] > 0) || !(w.frame[3] > 0)) return;
  var ls = logicalSize();
  w.rel.cx = clamp((w.frame[0] + w.frame[2] / 2) / Math.max(1, ls[0]), 0, 1);
  w.rel.cy = clamp((w.frame[1] + w.frame[3] / 2) / Math.max(1, ls[1]), 0, 1);
  w.rel.wr = clamp(w.frame[2] / Math.max(1, ls[0]), 0, 1);
  w.rel.hr = clamp(w.frame[3] / Math.max(1, contentHeightFor(w, w.frame[2])), 0.05, 8);
}
// ---------- 维护循环 ----------
function maintainWindow() {
  var w = win;
  if (!w || w.releasing || inMaintain) return;
  if (Date.now() < rotHoldUntil) return; // 3.1.0：系统旋转过渡期间不碰托管场景
  inMaintain = true;
  try {
    var valid = safe("sceneValid", function () { return !!(w.scene && w.scene.isValid()); }, false);
    if (!valid) {
      var replacement = sceneOf(w.bundle);
      if (replacement && !w.drag && !w.resize && attachScene(w, replacement)) {
        refreshSceneMetrics(w);
        if (w.mode === "win") { resyncRelToFrame(w); layoutWindow(w, frameFromRel(w)); saveRel(w); }
        log("[FloatWin] scene reattached " + w.bundle);
      }
      return;
    }
    // 3.3.0：场景设置只取一次，给 keepSceneActive / refreshSceneMetrics 共用（原来各自再取 3~5 次）
    var st = null;
    safe("mtSettings", function () { st = w.scene.settings(); });
    var kept = keepSceneActive(w.scene, st);
    if (kept) { w.forward = true; requestShield(w, "keep active"); }
    acquireAssertion(w); // 断言失效会自动重挂（3.0.7）
    // 前台 App 刚切到别的 App：先盖住一帧正常画面，再把托管场景推回前台 / 清 deactivation / 清 occluded。
    // 3.1.0：不再每 0.9s 无脑推一次 updateSettings（反复重置场景设置本身也会让画面闪一下），
    // 只在场景真的不健康（keepSceneActive）或前台 App 变化时才推。
    var fb = frontAppBundle();
    var prevFront = lastFrontSeen;
    var frontChanged = (fb || "") !== prevFront;
    var pushed = false;
    if (frontChanged) lastFrontSeen = fb || "";
    if (frontChanged && prevFront) {
      if (fb && fb !== w.bundle) requestShield(w, "app switch");
      pushForeground(w, true);
      pushed = true;
    }
    // 3.3.1：本轮若刚改写过场景设置（keepSceneActive / pushForeground），旧 st 已过期，重新读一次再算显示尺寸
    if (refreshSceneMetrics(w, (kept || pushed) ? null : st)) {
      setSceneViewFrames(w);
      if (w.mode === "win" && !w.drag && !w.resize) {
        resyncRelToFrame(w);
        layoutWindow(w, frameFromRel(w), true);
        saveRel(w);
      }
      log("[FloatWin] scene metrics " + Math.round(w.dispW) + "x" + Math.round(w.dispH) + (w.rot ? (" rot " + w.rot) : "") + " (" + w.bundle + ")");
    }
    // 请求的方向还没被 App 接受（异步生效，或 App 迟疑）→ 约 1 秒重试一次（同 MilkyWay followContentOrientation）
    if (w.reqOrient && w.orient !== w.reqOrient && Date.now() - (w.reqAt || 0) > 900) {
      applySceneOrientation(w, orientation.iface, true);
      // 3.3.0：这里场景设置刚被改写，必须重新读一次（不能用本轮开头缓存的 st）
      if (refreshSceneMetrics(w)) {
        setSceneViewFrames(w);
        if (w.mode === "win" && !w.drag && !w.resize) {
          resyncRelToFrame(w);
          layoutWindow(w, frameFromRel(w), true);
          saveRel(w);
        }
        log("[FloatWin] scene followed " + w.orient + " for " + w.bundle);
      }
    }
    if (Pbool("keyboard", true)) lockKeyboard(w);
    else if (w.keyboardLock) unlockKeyboard(w);
    kbReposition(); // 3.0.9：输入法跟着小窗位置 / 大小
    // 3.1.0：遮挡层超时兜底 + 定期缓存一帧正常画面
    var shDt = Date.now() - (w.shieldAt || 0);
    if (w.shieldOn && shDt > 1500) hideShield(w);
    refreshSnap(w);
  } finally {
    inMaintain = false;
  }
}

// ---------- 开关与生命周期 ----------
function applyActive() {
  var want = switchOn && Pbool("enabled", true);
  if (!want) { if (active) disableAll(); return; }
  active = true;
  hostFailed = false;
  if (ensureHost()) ensureHandle();
}
function disableAll() {
  active = false;
  pendingOpen = null;
  if (picker) closePicker();
  if (win) closeWindow(win, false);
  if (delZone) { removeView(delZone); delZone = null; }
  delHot = false;
  if (toastView) { removeView(toastView); toastView = null; }
  if (navBlank) setHidden(navBlank, true);
  handleDrag = null; // 3.3.1：拖动状态 / 胶囊引用 / 删除区标记一并清干净
  if (handleView) { removeView(handleView); handleView = null; }
  handlePill = null;
  delShown = false;
  rotHidHost = false;
  rotHoldUntil = 0;
  // 关键：jinsb 关闭开关时不会再执行脚本里的 hook（hitTest 不再穿透），宿主窗口若还留着就会吞掉
  // 全屏的触摸，桌面/App 都滑不动。所以关掉插件时把宿主窗口一起隐藏，重新开启时再显示。
  setHostVisible(false);
  if (hiddenSeen) hiddenSeen.clear();
  tickCache = null;
  log("[FloatWin] disabled");
}
onSwitch(function (on) {
  switchOn = !!on;
  if (!switchOn) { disableAll(); return; }
  applyActive();
});
syncHandleSetting(); // 3.3.2：记录设置页 handleY 的初始值（之后的 onPrefs 只在该值变化时才覆盖本地）
onPrefs(function () {
  syncHandleSetting();
  if (!switchOn || !Pbool("enabled", true)) { if (active) disableAll(); return; }
  active = true;
  if (!ensureHost()) return;
  handleYRatio = handlePrefRatio();
  ensureHandle();
  if (picker) closePicker();
  checkOrientation(true);
  if (win) {
    if (win.mode === "win") layoutWindow(win, win.frame);
    else if (win.mini) layoutMini(win); // 3.3.1：迷你小窗也跟着安全区 / 方向重新贴边
    if (!Pbool("keyboard", true)) unlockKeyboard(win);
  }
});
after(0.8, function () {
  applyActive();
  if (active && holder) showToast("FloatWin v" + FW_VERSION + " 已注入");
});
// 方向监测（0.25s 一次）：3.3.0 起空闲时降到约 0.5s 一次，有窗口 / 面板 / 交互时保持 0.25s；
// 同一周期内的屏幕尺寸、界面方向、前台 App、锁屏状态、安全区只读一次（tickCache），不再重复跨桥。
every(0.25, function () {
  if (!active || !stage) return;
  var now = Date.now();
  var engaged = !!win || !!picker || !!handleDrag || rotHidHost || now < rotHoldUntil;
  var tickDt = now - lastOrientTickAt;
  if (!engaged && tickDt >= 0 && tickDt < 320) return;
  lastOrientTickAt = now;
  beginTick();
  try {
    if (isLockScreen()) return;
    checkOrientation();
    if (Date.now() < rotHoldUntil) return;
    // 3.1.0：前台 App 变化时尽快盖住防黑屏快照（不等 0.5s 维护循环；真正推场景仍在 maintainWindow）
    if (win && !win.releasing && win.mode === "win") {
      var fbn = frontAppBundle() || "";
      if (fbn && shieldFrontSeen && fbn !== shieldFrontSeen && fbn !== win.bundle) requestShield(win, "app switch");
      if (fbn) shieldFrontSeen = fbn;
    }
  } finally {
    endTick();
  }
});
every(0.5, function () {
  if (!active) return;
  beginTick();
  try {
    // 3.3.0：锁屏时直接走隐藏 / 收起分支，不再做宿主巡检、场景维护、快照等一切工作（省电）
    if (isLockScreen()) {
      if (handleView) setHidden(handleView, true);
      if (win) {
        setHidden(win.group, true);
        if (win.mini) setHidden(win.mini, true);
      }
      if (picker) closePicker();
      if (win && win.navOpen) closeNav(win);
      if (toastView) setHidden(toastView, true); // 3.3.1：锁屏时提示条也收起
      hideDelZone();
      return;
    }
    if (Date.now() < rotHoldUntil) return; // 3.1.0：系统旋转过渡期间不重排、也不把临时隐藏的宿主窗口提前显示出来
    if (!ensureHost()) return;
    ensureStageAttached();
    var ps = physScreen();
    if (!lastPhys || ps[2] !== lastPhys[2] || ps[3] !== lastPhys[3]) {
      lastPhys = ps;
      checkOrientation();   // 窗口坐标系尺寸变了：可能 rot / 逻辑尺寸也要跟着变（方向变了会在这里一次性重排）
      if (Date.now() < rotHoldUntil) return; // 3.3.1：刚进入系统旋转过渡 → 暂停重排，等过渡结束
      safe("hostResize", function () { if (holder) holder.setFrame_([0, 0, ps[2], ps[3]]); });
    }
    if (!handleView) ensureHandle(); // 3.3.1：小白条缺失时自愈重建（只在没有 handleView 时进入）
    if (handleView) setHidden(handleView, false);
    if (win) {
      setHidden(win.group, win.mode === "mini");
      if (win.mini) setHidden(win.mini, win.mode !== "mini");
    }
    maintainWindow();
  } finally {
    endTick();
  }
});
safe("genOrient", function () {
  var d = C("UIDevice").currentDevice();
  if (d && d.respondsToSelector_("beginGeneratingDeviceOrientationNotifications"))
    d.beginGeneratingDeviceOrientationNotifications();
});
log("[FloatWin] " + FW_VERSION + " loaded on " + device.model + " " + device.system + (residentEngine ? " (stay: resident)" : " (stay: jinsb)"));
