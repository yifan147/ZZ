// FloatWin 2.0.0 — jinsb 悬浮小窗插件（vivo OriginOS 小窗风格 / iPhone 14 / iOS 27.0 适配）
//
// 原理：在 SpringBoard 里建一个触控穿透的宿主窗口（SBFTouchPassThroughWindow，windowLevel 2001），
// 把另一个 App 的 FBScene 用 FBScene.uiPresentationManager 的 presenter 托管进一个可拖动的小窗，
// 再把整幅画面按「手机比例」缩放塞进小窗（不修改 App 的场景尺寸，所以 App 排版正常、不会乱）。
// 画面是真实运行中的 App（可触控、会刷新），不是截图。
//
// 交互（对照 vivo OriginOS 小窗）：
//   - 贴在屏幕侧边的「小白条」：直接上下拖动可移动位置（设置里可换到左边）
//   - 长按小白条，再往屏幕里滑出去：弹出选择面板，选要放进小窗的 App
//   - 小窗内容铺满圆角窗口（无标题栏），顶部正中悬浮一条白色指示条：点按展开三个按钮
//     「全屏 / 最小化 / 关闭」；按住指示条拖动可自由移动小窗
//   - 拖到屏幕底部（出现红色「松手关闭小窗」）松手即关闭
//   - 拖到屏幕左/右边缘松手：侧边挂起，收成迷你小窗（设置里可关）
//   - 迷你小窗：App 图标贴边的小圆球，可拖动；单击恢复小窗，双击进入全屏
//   - 缩放：拖小窗左 / 右 / 下边沿，或左下角「↙」圆钮（长按后往外拉变大、往里拉变小），等比缩放；
//     缩到最小极限再继续往里拉 → 迷你小窗；放到最大极限再继续往外拉 → 全屏
//
// 脚本运行在 SpringBoard，重启 / respring 后失效，需要重新打开 jinsb 注入。

var FW_VERSION = "2.0.0";
var FW_ID = "com.jinsb.floatwin";
var FW_PREFIX = "fw.";
var GT_CLASS = "SBCaptureHardwareButton";
var GT_ACTION = "_captureButtonGestureRecognizerAction:";
var WIN_RADIUS = 26;
var PICK_PER_PAGE = 20;
var SIZE_LEVELS = [0.40, 0.50, 0.64, 0.80]; // 宽度档位：小窗宽度占屏宽比例
var DEFAULT_LEVEL = 1;
var MIN_W_RATIO = 0.26, MAX_W_RATIO = 0.93;  // 拖边沿缩放的上下限
var OVER_PULL = 18;                          // 超过最小/最大极限多少 pt 触发 迷你 / 全屏
var HANDLE_W = 8, HANDLE_ACTIVE_W = 12, HANDLE_H = 54, HANDLE_PULL = 30; // 侧边小白条
var GRIP_SIZE = 26;                          // 小窗左下角缩放把手
var EDGE = 12;                               // 左/右/下边沿拖拽缩放热区厚度
var NAV_HIT_W = 56, NAV_HIT_H = 26, NAV_TOP = 4; // 顶部指示条热区
var NAV_PILL_W = 38, NAV_PILL_H = 5;         // 顶部指示条白色短横
var NAV_BTN = 30, NAV_GAP = 8, NAV_BTN_TOP = 5;  // 三个按钮
var MINI = 54, MINI_ICON = 42, MINI_MARGIN = 4;  // 迷你小窗
var BOTTOM_ZONE = 92;                        // 拖到底部多少范围内算「删除区」的参考值

var active = false;
var switchOn = true;
var hostFailed = false;
var host = null;
var holder = null;
var handleView = null;
var handleArmed = false;
var handleDrag = null;     // 小白条拖动 { pt, top }
var handleYRatio = -1;     // 小白条竖向位置（0 顶部 ~ 1 底部），-1 = 读设置里的 handleY
var picker = null;
var win = null;
var gestureTargetObj = null;
var iconCache = {};
var appsCache = null;
var pendingOpen = null;
var presenterSeq = 0;
var lastScreen = null;
var toastView = null;
var delZone = null;        // 拖动时底部「松手关闭小窗」提示
var lastDragAt = 0;
var ownSceneUpdate = 0; // >0：这次 updateSettings 是我们自己发的，hook 原样放行

// ---------- 基础工具 ----------
function C(name) { try { return cls(name); } catch (e) { return null; } }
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
  if (v) safe("setHidden", function () { v.setHidden_(!!h); });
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

// ---------- 屏幕与窗口 ----------
function screenRect() {
  var r = safe("screen", function () {
    var b = C("UIScreen").mainScreen().bounds();
    if (b && Number(b[2]) > 0 && Number(b[3]) > 0) return [0, 0, Number(b[2]), Number(b[3])];
    return null;
  }, null);
  return r || [0, 0, 390, 844];
}
function safeInsets() {
  var t = 0, b = 0;
  if (host) safe("insets", function () {
    var v = host.safeAreaInsets();
    if (v) { t = Number(v[0]); b = Number(v[2]); }
  });
  if (!(t > 0)) t = 47;
  if (!(b > 0)) b = 34;
  return { top: t, bottom: b };
}
function hostScene() {
  return safe("hostScene", function () {
    var app = C("UIApplication").sharedApplication();
    return app.windowSceneManager().embeddedDisplayWindowScene();
  }, null);
}
function isLockScreen() {
  return safe("isLock", function () {
    var L = C("SBLockScreenManager");
    var m = L && L.sharedInstance();
    if (!m) return false;
    if (m.respondsToSelector_("isUILocked")) return !!m.isUILocked();
    if (m.respondsToSelector_("isLockScreenActive")) return !!m.isLockScreenActive();
    return false;
  }, false);
}
function ensureHost() {
  if (!active || !switchOn || hostFailed) return false;
  if (holder) return true;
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
  var ok = safe("hostSetup", function () {
    var sc = screenRect();
    h.setHidden_(true);
    whenGone(h, "setHidden:", 1);
    h.setWindowLevel_(2001);
    if (h.respondsToSelector_("setOverrideUserInterfaceStyle:")) h.setOverrideUserInterfaceStyle_(1);
    h.setBackgroundColor_(clearColor());
    h.setFrame_([0, 0, sc[2], sc[3]]);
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
  lastScreen = screenRect();
  log("[FloatWin] host ready " + lastScreen[2] + "x" + lastScreen[3]);
  return true;
}

// ---------- 提示 ----------
function showToast(text) {
  if (!holder) return;
  if (toastView) { removeView(toastView); toastView = null; }
  var sc = screenRect(), ins = safeInsets();
  var w = Math.min(sc[2] - 48, 310), h = 36;
  var v = null;
  safe("toastBuild", function () {
    v = C("UIView").alloc().initWithFrame_([(sc[2] - w) / 2, ins.top + 10, w, h]);
    v.setBackgroundColor_(rgba(0.05, 0.06, 0.08, 0.86));
    v.setUserInteractionEnabled_(false);
    v.layer().setCornerRadius_(h / 2);
    v.setClipsToBounds_(true);
    var l = label([10, 0, w - 20, h], text, 13, white(0.96), 1);
    if (l) v.addSubview_(l);
    holder.addSubview_(v);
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
function gPoint(g) {
  return safe("gPoint", function () {
    var p = g.locationInView_(holder);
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
function dispatchGesture(name, g) {
  if (name === FW_PREFIX + "handle.pull") { handlePull(g); return; }
  if (name === FW_PREFIX + "handle.move") { handleMove(g); return; }
  if (name === FW_PREFIX + "win.gripDrag") { gripDrag(g); return; }
  if (name === FW_PREFIX + "win.edge") { edgeDrag(g); return; }
  if (name === FW_PREFIX + "win.nav.tap") {
    if (gState(g) === 3) {
      if (Date.now() - lastDragAt < 320) return;
      toggleNav(win);
    }
    return;
  }
  if (name === FW_PREFIX + "win.nav.drag") { navDrag(g); return; }
  if (name.indexOf(FW_PREFIX + "win.nav.") === 0) {
    if (gState(g) === 3) navAction(name.substring((FW_PREFIX + "win.nav.").length));
    return;
  }
  if (name === FW_PREFIX + "win.blank") {
    if (gState(g) === 3 && win && win.navOpen) closeNav(win);
    return;
  }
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
    var ctrl = C("SBApplicationController");
    return ctrl ? ctrl.sharedInstance().applicationWithBundleIdentifier_(bundle) : null;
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
  iconCache[bundle] = img || null;
  return iconCache[bundle];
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
  if (appsCache) return appsCache;
  var res = [], seen = {};
  safe("listWS", function () {
    var WS = C("LSApplicationWorkspace");
    if (!WS) return;
    var list = toArray(WS.defaultWorkspace().allInstalledApplications());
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
    var ctrl = C("SBApplicationController");
    if (!ctrl) return;
    var list = toArray(ctrl.sharedInstance().allApplications());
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
  log("[FloatWin] app list: " + res.length);
  return res;
}
function frontAppBundle() {
  return safe("frontApp", function () {
    var app = C("UIApplication").sharedApplication();
    var cands = [];
    if (app.respondsToSelector_("_accessibilityFrontMostApplication"))
      cands.push(app._accessibilityFrontMostApplication());
    var ctrl = C("SBApplicationController");
    var shared = ctrl && ctrl.respondsToSelector_("sharedInstance") && ctrl.sharedInstance();
    if (shared && shared.respondsToSelector_("frontmostApplication"))
      cands.push(shared.frontmostApplication());
    for (var i = 0; i < cands.length; i++) {
      var b = bundleOfDisplay(cands[i]);
      if (b) return b;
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

// ---------- 贴在屏幕侧边的「小白条」 ----------
function handlePrefRatio() {
  var v = Number(P("handleY", 50));
  if (!isFinite(v)) v = 50;
  return clamp(v / 100, 0, 1);
}
function handleBounds() {
  var sc = screenRect(), ins = safeInsets();
  var topMin = ins.top + 6;
  var topMax = Math.max(topMin, sc[3] - ins.bottom - 6 - HANDLE_H);
  return { sc: sc, ins: ins, topMin: topMin, topMax: topMax };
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
  if (!active || !switchOn || hostFailed || !holder) return;
  if (!Pbool("showHandle", true)) {
    if (handleView) { removeView(handleView); handleView = null; }
    return;
  }
  if (!handleView) {
    var v = null;
    safe("handleBuild", function () {
      v = C("UIView").alloc().initWithFrame_([0, 0, HANDLE_W, HANDLE_H]);
      v.setBackgroundColor_(white(0.97));
      v.setUserInteractionEnabled_(true);
      v.layer().setCornerRadius_(HANDLE_W / 2);
      v.setClipsToBounds_(false);
      safe("handleShadow", function () {
        var ly = v.layer();
        ly.setShadowColor_(rgba(0, 0, 0, 1).CGColor());
        ly.setShadowOpacity_(0.22);
        ly.setShadowRadius_(4);
        ly.setShadowOffset_([0, 1]);
      });
      // 按住 0.26s 后再滑动：往屏幕里滑 → 选 App；上下移动 → 移动小白条
      addGesture("UILongPressGestureRecognizer", FW_PREFIX + "handle.pull", v, function (g) {
        g.setMinimumPressDuration_(0.26);
        g.setAllowableMovement_(14);
      });
      // 直接拖动：上下移动小白条（不用等长按）
      addGesture("UIPanGestureRecognizer", FW_PREFIX + "handle.move", v);
      holder.addSubview_(v);
    });
    handleView = v;
    if (v) log("[FloatWin] handle ready");
  }
  layoutHandle();
}
function layoutHandle() {
  if (!handleView) return;
  var sc = screenRect();
  var left = Pbool("handleLeft", false);
  var w = handleArmed ? HANDLE_ACTIVE_W : HANDLE_W;
  var x = left ? 0 : sc[2] - w;
  setFrame(handleView, [x, handleTop(), w, HANDLE_H]);
  safe("handleRadius", function () { handleView.layer().setCornerRadius_(w / 2); });
}
function saveHandlePos() {
  safe("saveHandleY", function () {
    if (handleYRatio >= 0) setPref("handleY", Math.round(clamp(handleYRatio, 0, 1) * 100));
  });
}
// 长按小白条 → 往屏幕里滑出去 → 打开选择面板
function handlePull(g) {
  if (!handleView || !active) return;
  var st = gState(g);
  if (st === 1) {
    handleArmed = true;
    handleDrag = { pt: gPoint(g), top: handleTop() };
    layoutHandle();
    showToast("滑动选择小窗应用 · 上下移动小白条");
    return;
  }
  if (!handleArmed) return;
  if (st === 2) {
    var sc = screenRect();
    var left = Pbool("handleLeft", false);
    var p = gPoint(g);
    if (handleDrag) setHandleTop(handleDrag.top + (p[1] - handleDrag.pt[1])); // 长按后上下拖也能移动小白条
    var inward = left ? p[0] : (sc[2] - p[0]);
    if (inward >= HANDLE_PULL) {
      handleArmed = false;
      handleDrag = null;
      layoutHandle();
      saveHandlePos(); // 先存位置再开面板（onPrefs 里会关掉已打开的面板）
      openPicker();
    }
    return;
  }
  if (st === 3 || st === 4 || st === 5) {
    handleArmed = false;
    handleDrag = null;
    layoutHandle();
    saveHandlePos();
  }
}
// 直接拖动小白条：只跟随上下移动，贴边不变
function handleMove(g) {
  if (!handleView || !active) return;
  var st = gState(g);
  if (st === 1) {
    if (handleArmed) return;
    handleDrag = { pt: gPoint(g), top: handleTop() };
    return;
  }
  if (!handleDrag) {
    if (st === 3 || st === 4 || st === 5) saveHandlePos();
    return;
  }
  if (st === 2 || st === 3) {
    var p = gPoint(g);
    setHandleTop(handleDrag.top + (p[1] - handleDrag.pt[1]));
    if (st === 3) {
      handleDrag = null;
      saveHandlePos();
      log("[FloatWin] handle moved to y=" + Math.round(handleTop()));
    }
  } else if (st === 4 || st === 5) {
    handleDrag = null;
  }
}

// ---------- 选择 App 面板 ----------
function openPicker() {
  if (!active || !ensureHost()) return;
  if (picker) return;
  var sc = screenRect(), ins = safeInsets();
  var overlay = C("UIView").alloc().initWithFrame_([0, 0, sc[2], sc[3]]);
  if (!overlay) return;
  overlay.setBackgroundColor_(rgba(0, 0, 0, 0.38));
  overlay.setUserInteractionEnabled_(true);
  // 空白点击层在卡片下面：点卡片外的空白会命中它并关闭面板，点卡片本身则不会触发它
  var dismiss = C("UIView").alloc().initWithFrame_([0, 0, sc[2], sc[3]]);
  if (dismiss) {
    dismiss.setBackgroundColor_(clearColor());
    dismiss.setUserInteractionEnabled_(true);
    addGesture("UITapGestureRecognizer", FW_PREFIX + "pick.blank", dismiss);
    overlay.addSubview_(dismiss);
  }

  var cardW = Math.min(sc[2] - 24, 360);
  var usableH = sc[3] - ins.top - ins.bottom;
  var cardH = Math.min(usableH - 30, 640);
  var cardX = (sc[2] - cardW) / 2;
  var cardY = ins.top + (usableH - cardH) / 2;

  var card = C("UIView").alloc().initWithFrame_([cardX, cardY, cardW, cardH]);
  card.setBackgroundColor_(rgba(0.10, 0.11, 0.14, 0.97));
  card.setUserInteractionEnabled_(true);
  card.layer().setCornerRadius_(22);
  card.setClipsToBounds_(true);
  overlay.addSubview_(card);

  var title = label([16, 12, cardW - 64, 26], "选择小窗应用", 17, white(0.96), 0);
  if (title) card.addSubview_(title);

  var close = roundButton(cardW - 42, 12, 30, "×", 18);
  if (close) {
    addGesture("UITapGestureRecognizer", FW_PREFIX + "pick.close", close);
    card.addSubview_(close);
  }

  var footerY = cardH - 44;
  var prev = roundButton(14, footerY, 34, "‹", 22);
  if (prev) { addGesture("UITapGestureRecognizer", FW_PREFIX + "pick.prev", prev); card.addSubview_(prev); }
  var next = roundButton(cardW - 48, footerY, 34, "›", 22);
  if (next) { addGesture("UITapGestureRecognizer", FW_PREFIX + "pick.next", next); card.addSubview_(next); }
  var pageLabel = label([60, footerY, cardW - 120, 34], "", 12, white(0.7), 1);
  if (pageLabel) card.addSubview_(pageLabel);

  picker = {
    overlay: overlay, card: card, list: allApps(), page: 0, pages: 1,
    cardX: cardX, cardY: cardY, cardW: cardW, cardH: cardH,
    gridTop: 46, gridBottom: cardH - 54, cells: [], pageLabel: pageLabel
  };
  holder.addSubview_(overlay);
  fillPickerPage();
  log("[FloatWin] picker opened (" + picker.list.length + " apps)");
}
function roundButton(x, y, size, text, fontSize) {
  var v = null;
  safe("makeButton", function () {
    v = C("UIView").alloc().initWithFrame_([x, y, size, size]);
    v.setBackgroundColor_(rgba(1, 1, 1, 0.14));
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
function fillPickerPage() {
  var pk = picker;
  if (!pk) return;
  for (var i = 0; i < pk.cells.length; i++) removeView(pk.cells[i]);
  pk.cells = [];
  var n = pk.list.length;
  pk.pages = Math.max(1, Math.ceil(n / PICK_PER_PAGE));
  if (pk.page < 0) pk.page = 0;
  if (pk.page >= pk.pages) pk.page = pk.pages - 1;
  if (pk.pageLabel) safe("pageLabel", function () { pk.pageLabel.setText_((pk.page + 1) + " / " + pk.pages); });

  var padX = 10;
  var cellW = (pk.cardW - padX * 2) / 4;
  var gridH = Math.max(80, pk.gridBottom - pk.gridTop);
  var cellH = gridH / 5;
  for (var k = 0; k < PICK_PER_PAGE; k++) {
    var idx = pk.page * PICK_PER_PAGE + k;
    if (idx >= n) break;
    var app = pk.list[idx];
    var col = k % 4, row = Math.floor(k / 4);
    var cell = null;
    (function (kIdx, appObj, c, r) {
      safe("pickCell", function () {
        cell = C("UIView").alloc().initWithFrame_([padX + c * cellW, pk.gridTop + r * cellH, cellW, cellH]);
        cell.setBackgroundColor_(clearColor());
        cell.setUserInteractionEnabled_(true);
        cell.setTag_(kIdx);
        var ic = iconView(appObj.id, 50);
        if (ic) { setFrame(ic, [(cellW - 50) / 2, 8, 50, 50]); cell.addSubview_(ic); }
        var nm = label([2, 62, cellW - 4, 16], appObj.name, 11, white(0.9), 1);
        if (nm) cell.addSubview_(nm);
        addGesture("UITapGestureRecognizer", FW_PREFIX + "pick.item", cell);
        pk.card.addSubview_(cell);
      });
      if (cell) pk.cells.push(cell);
    })(k, app, col, row);
  }
}
function pickerGesture(action, g) {
  var pk = picker;
  if (!pk) return;
  var st = gState(g);
  if (action === "blank") {
    if (st === 3) closePicker();
    return;
  }
  if (action === "close") { if (st === 3) closePicker(); return; }
  if (action === "prev") {
    if (st !== 3) return;
    if (pk.page > 0) { pk.page--; fillPickerPage(); }
    return;
  }
  if (action === "next") {
    if (st !== 3) return;
    if (pk.page < pk.pages - 1) { pk.page++; fillPickerPage(); }
    return;
  }
  if (action === "item") {
    if (st !== 3) return;
    var v = safe("pickItemView", function () { return g.view(); }, null);
    if (!v) return;
    var idx = Number(safe("pickTag", function () { return v.tag(); }, -1));
    if (!(idx >= 0)) return;
    var app = pk.list[pk.page * PICK_PER_PAGE + idx];
    if (!app) return;
    closePicker();
    openWindow(app.id);
    return;
  }
}

// ---------- 场景托管（按手机比例缩放，不改 App 的场景尺寸） ----------
function sceneOf(bundle) {
  return safe("sceneOf", function () {
    var mgr = C("FBSceneManager");
    if (mgr) {
      var usual = mgr.sharedInstance().sceneWithIdentifier_("sceneID:" + bundle + "-default");
      if (usual && usual.isValid()) return usual;
    }
    var app = C("UIApplication").sharedApplication();
    var handles = toArray(app.sceneManager().externalApplicationSceneHandlesForBundleIdentifiers_([bundle]));
    for (var i = 0; i < handles.length; i++) {
      var sc = handles[i].sceneIfExists();
      if (sc && sc.isValid()) return sc;
    }
    return null;
  }, null);
}
function sceneSize(scene) {
  var sz = safe("sceneSizeF", function () {
    var f = scene.settings().frame();
    if (f && Number(f[2]) > 0 && Number(f[3]) > 0) return [Number(f[2]), Number(f[3])];
    return null;
  }, null);
  if (!sz) { var sc = screenRect(); sz = [sc[2], sc[3]]; }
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
function keepSceneActive(scene) {
  return safe("keepScene", function () {
    var settings = scene.settings();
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
function attachScene(w, scene) {
  var forwarded = keepSceneActive(scene);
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
  var sz = sceneSize(scene);
  w.sceneSize = sz;
  w.aspect = Math.max(1, sz[1] - (w.crop || 0)) / Math.max(1, sz[0]);
  setFrame(pview, [0, 0, sz[0], sz[1]]);
  w.box.addSubview_(pview);
  if (w.presenter) { unlockKeyboard(w); removeView(w.pview); stopPresenter(w.presenter); }
  w.scene = scene;
  w.forward = true; // 场景已由我们托管：无论接手时是否已在前台，关闭小窗时都要负责放回后台
  w.pview = pview;
  w.presenter = presenter;
  return true;
}

// ---------- 小窗布局 ----------
function widthLimits() {
  var sc = screenRect();
  return {
    min: Math.max(110, sc[2] * MIN_W_RATIO),
    max: Math.min(sc[2] - 12, sc[2] * MAX_W_RATIO)
  };
}
function contentHeightFor(w, width) {
  var cropH = Math.max(1, w.sceneSize[1] - w.crop);
  return width * cropH / Math.max(1, w.sceneSize[0]);
}
function layoutWindow(w, frame, quiet) {
  if (!w || w.releasing) return;
  var sc = lastScreen || screenRect(), ins = safeInsets();
  var lim = widthLimits();
  var width = clamp(Number(frame[2]) || (sc[2] * SIZE_LEVELS[DEFAULT_LEVEL]), lim.min, lim.max);
  var maxTotalH = Math.max(160, sc[3] - ins.top - ins.bottom - 8);
  var contentH = contentHeightFor(w, width);
  if (contentH > maxTotalH) {
    var fitW = maxTotalH * Math.max(1, w.sceneSize[0]) / Math.max(1, w.sceneSize[1] - w.crop);
    width = clamp(fitW, lim.min, lim.max);
    contentH = contentHeightFor(w, width);
  }
  var totalH = contentH;
  var x = clamp(Number(frame[0]) || 0, 6, Math.max(6, sc[2] - width - 6));
  var y = clamp(Number(frame[1]) || 0, ins.top, Math.max(ins.top, sc[3] - ins.bottom - totalH - 2));
  var sizeChanged = !w.frame || Math.abs(width - w.frame[2]) > 0.5 || Math.abs(totalH - w.frame[3]) > 0.5;
  w.frame = [x, y, width, totalH];

  setFrame(w.group, w.frame);
  setFrame(w.clip, [0, 0, width, totalH]);
  if (w.edgeL) setFrame(w.edgeL, [0, 6, EDGE, Math.max(10, totalH - 12)]);
  if (w.edgeR) setFrame(w.edgeR, [width - EDGE, 6, EDGE, Math.max(10, totalH - 12)]);
  if (w.edgeB) setFrame(w.edgeB, [0, totalH - EDGE, width, EDGE]);
  if (w.grip) setFrame(w.grip, [6, totalH - GRIP_SIZE - 6, GRIP_SIZE, GRIP_SIZE]);
  if (w.nav) setFrame(w.nav, [(width - NAV_HIT_W) / 2, NAV_TOP, NAV_HIT_W, NAV_HIT_H]);
  if (w.navPill) setFrame(w.navPill, [(NAV_HIT_W - NAV_PILL_W) / 2, (NAV_HIT_H - NAV_PILL_H) / 2, NAV_PILL_W, NAV_PILL_H]);
  if (w.btnFull && w.btnMin && w.btnClose) {
    var bw = NAV_BTN * 3 + NAV_GAP * 2;
    var bx = (width - bw) / 2;
    setFrame(w.btnFull, [bx, NAV_BTN_TOP, NAV_BTN, NAV_BTN]);
    setFrame(w.btnMin, [bx + NAV_BTN + NAV_GAP, NAV_BTN_TOP, NAV_BTN, NAV_BTN]);
    setFrame(w.btnClose, [bx + (NAV_BTN + NAV_GAP) * 2, NAV_BTN_TOP, NAV_BTN, NAV_BTN]);
  }

  // 内容：裁掉顶部状态栏区域，App 画面铺满整个圆角窗口
  var scale = width / Math.max(1, w.sceneSize[0]);
  safe("boxLayout", function () {
    w.box.setBounds_([0, w.crop, w.sceneSize[0], Math.max(1, w.sceneSize[1] - w.crop)]);
    w.box.setTransform_([scale, 0, 0, scale, 0, 0]);
    w.box.setCenter_([width / 2, contentH / 2]);
  });
  if (w.pview) setFrame(w.pview, [0, 0, w.sceneSize[0], w.sceneSize[1]]);

  safe("shadowPath", function () {
    var BP = C("UIBezierPath");
    if (!BP) return;
    var path = BP.call("bezierPathWithRoundedRect:cornerRadius:", [0, 0, width, totalH], WIN_RADIUS);
    w.group.layer().setShadowPath_(path.CGPath());
  });
  if (sizeChanged && !quiet) log("[FloatWin] layout " + Math.round(width) + "x" + Math.round(totalH) + " at " + Math.round(x) + "," + Math.round(y));
}

// ---------- 顶部指示条与三个按钮（全屏 / 最小化 / 关闭） ----------
function navButton(symbol, fallback, iconColor, bg, action) {
  var size = NAV_BTN;
  var v = plainView([0, 0, size, size], bg, size / 2);
  if (!v) return null;
  v.setUserInteractionEnabled_(true);
  var img = null;
  safe("navSymbol", function () {
    var UI = C("UIImage");
    if (UI && typeof UI.systemImageNamed_ === "function") img = UI.systemImageNamed_(symbol);
  });
  if (img) {
    safe("navIcon", function () {
      var IV = C("UIImageView");
      if (!IV) return;
      var s = 15;
      var iv = IV.alloc().initWithFrame_([(size - s) / 2, (size - s) / 2, s, s]);
      iv.setImage_(img);
      iv.setContentMode_(4);
      iv.setUserInteractionEnabled_(false);
      if (typeof iv.setTintColor_ === "function") iv.setTintColor_(iconColor);
      v.addSubview_(iv);
    });
  } else {
    var lb = label([0, 0, size, size], fallback, 16, iconColor, 1);
    if (lb) v.addSubview_(lb);
  }
  addGesture("UITapGestureRecognizer", FW_PREFIX + "win.nav." + action, v);
  return v;
}
function openNav(w) {
  if (!w || w.releasing || w.mode !== "win" || w.navOpen) return;
  w.navOpen = true;
  setHidden(w.nav, true);
  setHidden(w.btnFull, false);
  setHidden(w.btnMin, false);
  setHidden(w.btnClose, false);
  log("[FloatWin] nav opened");
}
function closeNav(w) {
  if (!w || !w.navOpen) return;
  w.navOpen = false;
  setHidden(w.nav, false);
  setHidden(w.btnFull, true);
  setHidden(w.btnMin, true);
  setHidden(w.btnClose, true);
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

// ---------- 迷你小窗（贴边小圆球：单击恢复、双击全屏、可拖动） ----------
function miniBounds() {
  var sc = screenRect(), ins = safeInsets();
  var topMin = ins.top + MINI_MARGIN;
  var topMax = Math.max(topMin, sc[3] - ins.bottom - MINI_MARGIN - MINI);
  return { sc: sc, ins: ins, topMin: topMin, topMax: topMax };
}
function initMiniSide() {
  var v = Number(P("miniSide", -1));
  return (v === 0 || v === 1) ? v : -1;
}
function initMiniRatio() {
  var v = Number(P("miniY", -1));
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
    holder.addSubview_(v);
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
  var x = side === 0 ? MINI_MARGIN : b.sc[2] - MINI - MINI_MARGIN;
  var y = b.topMin + clamp(ratio, 0, 1) * (b.topMax - b.topMin);
  w.miniPos = [x, y];
  setFrame(w.mini, [x, y, MINI, MINI]);
}
function minimizeWindow(w, side) {
  if (!w || w.releasing || w.mode === "mini") return;
  closeNav(w);
  hideDelZone();
  w.savedFrame = w.frame.slice();
  var sc = screenRect();
  if (side !== 0 && side !== 1) {
    if (w.miniSide === 0 || w.miniSide === 1) side = w.miniSide;
    else side = (w.frame[0] + w.frame[2] / 2) < sc[2] / 2 ? 0 : 1;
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
  w.miniTapSeq = (w.miniTapSeq || 0) + 1;
  w.mode = "win";
  if (w.mini) setHidden(w.mini, true);
  setHidden(w.group, false);
  layoutWindow(w, w.savedFrame || w.frame);
  log("[FloatWin] restored " + w.bundle + " " + Math.round(w.frame[2]) + "x" + Math.round(w.frame[3]));
}
function saveMiniPos(w) {
  safe("saveMini", function () {
    setPref("miniY", Math.round(clamp(w.miniRatio, 0, 1) * 100));
    setPref("miniSide", w.miniSide === 0 ? 0 : 1);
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
    var p = gPoint(g), b = miniBounds(w);
    var nx = w.miniDrag.x + (p[0] - w.miniDrag.pt[0]);
    var ny = w.miniDrag.y + (p[1] - w.miniDrag.pt[1]);
    nx = clamp(nx, 0, b.sc[2] - MINI);
    ny = clamp(ny, b.topMin, b.topMax);
    w.miniPos = [nx, ny];
    setFrame(w.mini, [nx, ny, MINI, MINI]);
    if (st === 3) {
      w.miniDrag = null;
      w.miniSide = (nx + MINI / 2 < b.sc[2] / 2) ? 0 : 1;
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
    C("UIApplication").sharedApplication().launchApplicationWithIdentifier_suspended_(b, false);
    return true;
  }, false);
  if (!ok) showToast("无法全屏打开 " + appName(b));
}

// ---------- 拖动时的底部删除区提示 ----------
function ensureDelZone() {
  if (delZone || !holder) return delZone;
  var sc = screenRect(), ins = safeInsets();
  var w = 150, h = 40;
  var v = null;
  safe("delZoneBuild", function () {
    v = C("UIView").alloc().initWithFrame_([(sc[2] - w) / 2, sc[3] - ins.bottom - h - 10, w, h]);
    v.setBackgroundColor_(rgba(1, 0.24, 0.20, 0.94));
    v.setUserInteractionEnabled_(false);
    v.layer().setCornerRadius_(h / 2);
    v.setClipsToBounds_(true);
    var l = label([0, 0, w, h], "松手关闭小窗", 13, white(0.98), 1);
    if (l) v.addSubview_(l);
    v.setHidden_(true);
    holder.addSubview_(v);
  });
  delZone = v;
  return delZone;
}
function showDelZone(on) {
  var v = ensureDelZone();
  if (v) setHidden(v, !on);
}
function hideDelZone() {
  if (delZone) setHidden(delZone, true);
}

// ---------- 创建 / 打开 / 关闭小窗 ----------
function createWindow(bundle, scene) {
  if (!holder) return;
  if (win) closeWindow(win, false);
  var sz = sceneSize(scene);
  var ins = safeInsets();
  var crop = clamp(ins.top || 0, 0, Math.floor(sz[1] * 0.2));
  var aspect = Math.max(1, sz[1] - crop) / Math.max(1, sz[0]);
  var sc = screenRect();
  var level = DEFAULT_LEVEL;
  var width = sc[2] * SIZE_LEVELS[level];
  var totalH = width * aspect;
  var startX = 10, startY = ins.top + 8;

  var group = plainView([0, 0, width, totalH], null, 0);
  if (!group) return;
  group.setBackgroundColor_(clearColor());
  group.setUserInteractionEnabled_(true);
  safe("shadow", function () {
    var layer = group.layer();
    layer.setShadowColor_(rgba(0, 0, 0, 1).CGColor());
    layer.setShadowOpacity_(0.30);
    layer.setShadowRadius_(20);
    layer.setShadowOffset_([0, 8]);
  });

  // 内容区：白色圆角卡片，App 画面铺满（顶部状态栏被裁掉）
  var clip = plainView([0, 0, width, totalH], white(0.98), WIN_RADIUS);
  if (!clip) return;
  clip.setUserInteractionEnabled_(true);
  clip.setClipsToBounds_(true);
  var box = plainView([0, crop, sz[0], sz[1] - crop], clearColor(), 0);
  if (!box) return;
  box.setUserInteractionEnabled_(true);
  clip.addSubview_(box);
  // 点窗口内容空白（不拦截触摸）：收起展开的三个按钮
  addGesture("UITapGestureRecognizer", FW_PREFIX + "win.blank", clip, function (g) {
    if (typeof g.setCancelsTouchesInView_ === "function") g.setCancelsTouchesInView_(false);
  });

  // 左 / 右 / 下边沿热区：按住拖动等比缩放（tag 1 左 / 2 右 / 3 下）
  var edgeL = plainView([0, 6, EDGE, Math.max(10, totalH - 12)], clearColor(), 0);
  if (edgeL) { edgeL.setUserInteractionEnabled_(true); edgeL.setTag_(1); addGesture("UIPanGestureRecognizer", FW_PREFIX + "win.edge", edgeL); }
  var edgeR = plainView([width - EDGE, 6, EDGE, Math.max(10, totalH - 12)], clearColor(), 0);
  if (edgeR) { edgeR.setUserInteractionEnabled_(true); edgeR.setTag_(2); addGesture("UIPanGestureRecognizer", FW_PREFIX + "win.edge", edgeR); }
  var edgeB = plainView([0, totalH - EDGE, width, EDGE], clearColor(), 0);
  if (edgeB) { edgeB.setUserInteractionEnabled_(true); edgeB.setTag_(3); addGesture("UIPanGestureRecognizer", FW_PREFIX + "win.edge", edgeB); }

  // 左下角缩放把手：长按后往左下（外）拉变大，往右上（里）拉变小
  var grip = null;
  safe("gripBuild", function () {
    grip = C("UIView").alloc().initWithFrame_([6, totalH - GRIP_SIZE - 6, GRIP_SIZE, GRIP_SIZE]);
    grip.setBackgroundColor_(white(0.95));
    grip.setUserInteractionEnabled_(true);
    grip.setClipsToBounds_(false);
    var ly = grip.layer();
    ly.setCornerRadius_(GRIP_SIZE / 2);
    ly.setShadowColor_(rgba(0, 0, 0, 1).CGColor());
    ly.setShadowOpacity_(0.28);
    ly.setShadowRadius_(4);
    ly.setShadowOffset_([0, 1]);
    var gl = label([0, 0, GRIP_SIZE, GRIP_SIZE], "↙", 15, rgba(0.10, 0.11, 0.14, 0.9), 1);
    if (gl) grip.addSubview_(gl);
    addGesture("UILongPressGestureRecognizer", FW_PREFIX + "win.gripDrag", grip, function (g) {
      g.setMinimumPressDuration_(0.16);
      g.setAllowableMovement_(12);
    });
  });

  // 顶部正中悬浮白色指示条：点按展开三个按钮，按住拖动移动小窗
  var nav = null, navPill = null;
  safe("navBuild", function () {
    nav = C("UIView").alloc().initWithFrame_([(width - NAV_HIT_W) / 2, NAV_TOP, NAV_HIT_W, NAV_HIT_H]);
    nav.setBackgroundColor_(clearColor());
    nav.setUserInteractionEnabled_(true);
    navPill = C("UIView").alloc().initWithFrame_([(NAV_HIT_W - NAV_PILL_W) / 2, (NAV_HIT_H - NAV_PILL_H) / 2, NAV_PILL_W, NAV_PILL_H]);
    navPill.setBackgroundColor_(white(0.94));
    navPill.setUserInteractionEnabled_(false);
    var ply = navPill.layer();
    ply.setCornerRadius_(NAV_PILL_H / 2);
    ply.setShadowColor_(rgba(0, 0, 0, 1).CGColor());
    ply.setShadowOpacity_(0.30);
    ply.setShadowRadius_(2.5);
    ply.setShadowOffset_([0, 0.5]);
    nav.addSubview_(navPill);
    addGesture("UITapGestureRecognizer", FW_PREFIX + "win.nav.tap", nav);
    addGesture("UILongPressGestureRecognizer", FW_PREFIX + "win.nav.drag", nav, function (g) {
      g.setMinimumPressDuration_(0.18);
      g.setAllowableMovement_(12);
    });
  });

  // 三个圆形按钮：全屏 / 最小化 / 关闭（默认隐藏，点指示条后出现）
  var btnFull = navButton("arrow.up.left.and.arrow.down.right", "⤢", rgba(0.10, 0.11, 0.13, 0.92), white(0.95), "full");
  var btnMin = navButton("minus", "–", rgba(0.10, 0.11, 0.13, 0.92), white(0.95), "min");
  var btnClose = navButton("xmark", "×", white(1), rgba(1, 0.23, 0.19, 0.96), "close");
  setHidden(btnFull, true);
  setHidden(btnMin, true);
  setHidden(btnClose, true);

  group.addSubview_(clip);
  if (edgeL) group.addSubview_(edgeL);
  if (edgeR) group.addSubview_(edgeR);
  if (edgeB) group.addSubview_(edgeB);
  if (grip) group.addSubview_(grip);
  if (nav) group.addSubview_(nav);
  if (btnFull) group.addSubview_(btnFull);
  if (btnMin) group.addSubview_(btnMin);
  if (btnClose) group.addSubview_(btnClose);

  win = {
    bundle: bundle, scene: null, presenter: null, pview: null,
    group: group, clip: clip, box: box,
    edgeL: edgeL, edgeR: edgeR, edgeB: edgeB, grip: grip,
    nav: nav, navPill: navPill, btnFull: btnFull, btnMin: btnMin, btnClose: btnClose,
    frame: [startX, startY, width, 0],
    level: level, sceneSize: sz, crop: crop, aspect: aspect,
    mode: "win", navOpen: false,
    mini: null, miniPos: [0, 0], miniSide: initMiniSide(), miniRatio: initMiniRatio(),
    miniTapSeq: 0, miniDrag: null, savedFrame: null,
    forward: false, releasing: false, drag: null, resize: null,
    keyboardLock: null, lockTries: 0
  };
  if (!attachScene(win, scene)) {
    var bad = win;
    win = null;
    removeView(bad.group);
    stopPresenter(bad.presenter);
    showToast("无法把 " + appName(bundle) + " 放进小窗，看 jinsb 日志");
    return;
  }
  holder.addSubview_(group);
  layoutWindow(win, [startX, startY, width, 0]);
  lockKeyboard(win);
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
  var front = frontAppBundle();
  if (front && front === bundle) { showToast("请选择另一个 App（当前前台 App 不能放进小窗）"); return; }
  pendingOpen = null;
  if (win) closeWindow(win, false);
  var scene = sceneOf(bundle);
  if (scene) { createWindow(bundle, scene); return; }
  pendingOpen = bundle;
  var launched = safe("launchApp", function () {
    C("UIApplication").sharedApplication().launchApplicationWithIdentifier_suspended_(bundle, true);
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
  closeNav(w);
  hideDelZone();
  if (w.mini) { removeView(w.mini); w.mini = null; }
  w.miniTapSeq = (w.miniTapSeq || 0) + 1;
  w.miniDrag = null;
  w.drag = null;
  w.resize = null;
  removeView(w.group);
  stopPresenter(w.presenter);
  w.presenter = null;
  w.pview = null;
  releaseScene(w, keepForeground);
}
function closeWindow(w, keepForeground) {
  if (!w) return;
  teardownWindow(w, keepForeground);
  log("[FloatWin] closed " + w.bundle + (keepForeground ? " (takeover)" : ""));
}
function releaseWindowToFullscreen(w, why) {
  teardownWindow(w, true);
  log("[FloatWin] released " + w.bundle + " to fullscreen (" + why + ")");
}
function releaseHostedForFullscreen(bundle, why) {
  if (win && !win.releasing && win.bundle === bundle) releaseWindowToFullscreen(win, why);
}

// ---------- 拖动小窗：移动 / 底部删除区关闭 / 拖到侧边挂起 ----------
function navDrag(g) {
  var w = win;
  if (!w || w.releasing || w.mode !== "win") return;
  var st = gState(g);
  if (st === 1) {
    if (w.navOpen) closeNav(w);
    lastDragAt = Date.now();
    w.drag = { loc: gPoint(g), frame: w.frame.slice() };
    log("[FloatWin] drag start");
    return;
  }
  if (!w.drag) return;
  if (st === 4) {
    w.drag = null;
    hideDelZone();
    lastDragAt = Date.now();
    return;
  }
  if (st === 2 || st === 3) {
    var p = gPoint(g), sc = screenRect();
    var rawX = w.drag.frame[0] + (p[0] - w.drag.loc[0]);
    var rawY = w.drag.frame[1] + (p[1] - w.drag.loc[1]);
    var fw = w.drag.frame[2], fh = w.drag.frame[3];
    var inDelete = (rawY + fh >= sc[3] - 10) && (rawY + fh / 2 > sc[3] - BOTTOM_ZONE);
    showDelZone(inDelete);
    if (st === 3) {
      var side = -1;
      if (inDelete) {
        w.drag = null;
        hideDelZone();
        lastDragAt = Date.now();
        log("[FloatWin] dropped in delete zone");
        closeWindow(w, false);
        return;
      }
      if (Pbool("edgeHang", true)) {
        var baseX = w.drag.frame[0];
        if (rawX <= 6 && baseX > 8) side = 0;
        else if (rawX + fw >= sc[2] - 6 && baseX + fw < sc[2] - 8) side = 1;
      }
      w.drag = null;
      hideDelZone();
      lastDragAt = Date.now();
      if (side >= 0) {
        log("[FloatWin] hung on side " + side);
        minimizeWindow(w, side);
        return;
      }
      log("[FloatWin] moved to " + Math.round(w.frame[0]) + "," + Math.round(w.frame[1]));
      return;
    }
    layoutWindow(w, [rawX, rawY, fw, 0]);
  }
}

// ---------- 缩放：左下角把手 + 左/右/下边沿（拉过极限 → 迷你 / 全屏） ----------
function resizeStart(w, kind, pt) {
  if (w.navOpen) closeNav(w);
  lastDragAt = Date.now();
  w.resize = { kind: kind, pt: pt, frame: w.frame.slice(), raw: w.frame[2], over: "" };
  log("[FloatWin] resize start (" + kind + ") w=" + Math.round(w.frame[2]));
}
function applyResizeWidth(w, width, bottom) {
  layoutWindow(w, [w.frame[0], 0, width, 0], true);          // 先得到新的总高
  var th = w.frame[3];
  layoutWindow(w, [w.frame[0], bottom - th, width, 0], true); // 左下角钉住：底部不动
}
function resizeMove(w, p, st) {
  var r = w.resize;
  if (!r) return;
  var fr = r.frame;
  var dx = p[0] - r.pt[0], dy = p[1] - r.pt[1];
  var lim = widthLimits();
  var nw, raw;
  if (r.kind === "grip") {
    raw = fr[2] + ((-dx) + dy * 0.45); // 往左下（外）为正 → 变大；往右上（里）为负 → 变小
    nw = clamp(raw, lim.min, lim.max);
    applyResizeWidth(w, nw, fr[1] + fr[3]);
  } else if (r.kind === "right") {
    raw = fr[2] + dx;
    nw = clamp(raw, lim.min, lim.max);
    layoutWindow(w, [fr[0], fr[1], nw, 0], true);
  } else if (r.kind === "left") {
    raw = fr[2] - dx;
    nw = clamp(raw, lim.min, lim.max);
    layoutWindow(w, [fr[0] + (fr[2] - nw), fr[1], nw, 0], true);
  } else { // bottom：往下拉（dy>0）变大，顶部不动
    raw = fr[2] + dy * (fr[2] / Math.max(1, contentHeightFor(w, fr[2])));
    nw = clamp(raw, lim.min, lim.max);
    layoutWindow(w, [fr[0], fr[1], nw, 0], true);
  }
  r.raw = raw;
  var over = "";
  if (raw <= lim.min - OVER_PULL) over = "mini";
  else if (raw >= lim.max + OVER_PULL) over = "full";
  r.over = over;
  if (st === 3) resizeEnd(w);
}
function resizeEnd(w) {
  var r = w.resize;
  if (!r) return;
  var over = r.over;
  w.resize = null;
  lastDragAt = Date.now();
  if (over === "mini") {
    layoutWindow(w, [r.frame[0], r.frame[1], r.frame[2], 0], true); // 先还原挂起前的大小，迷你恢复时不变形
    log("[FloatWin] resize past min -> mini");
    minimizeWindow(w);
    return;
  }
  if (over === "full") {
    log("[FloatWin] resize past max -> fullscreen");
    fullscreenWindow(w, "resize");
    return;
  }
  var sc = screenRect();
  var best = 0, bd = 1e9;
  for (var i = 0; i < SIZE_LEVELS.length; i++) {
    var d = Math.abs(SIZE_LEVELS[i] * sc[2] - w.frame[2]);
    if (d < bd) { bd = d; best = i; }
  }
  w.level = best;
  log("[FloatWin] resized to " + Math.round(w.frame[2]) + "x" + Math.round(w.frame[3]) + " (" + r.kind + ")");
}
function gripDrag(g) {
  var w = win;
  if (!w || w.releasing || w.mode !== "win") return;
  var st = gState(g);
  if (st === 1) { resizeStart(w, "grip", gPoint(g)); return; }
  if (st === 2 || st === 3) { if (w.resize) resizeMove(w, gPoint(g), st); return; }
  if (st === 4 || st === 5) { w.resize = null; }
}
function edgeDrag(g) {
  var w = win;
  if (!w || w.releasing || w.mode !== "win") return;
  var st = gState(g);
  if (st === 1) {
    var v = safe("edgeView", function () { return g.view(); }, null);
    var tag = Number(safe("edgeTag", function () { return v ? v.tag() : 0; }, 0));
    var kind = tag === 1 ? "left" : (tag === 2 ? "right" : (tag === 3 ? "bottom" : null));
    if (!kind) return;
    resizeStart(w, kind, gPoint(g));
    return;
  }
  if (st === 2 || st === 3) { if (w.resize) resizeMove(w, gPoint(g), st); return; }
  if (st === 4 || st === 5) { w.resize = null; }
}

// ---------- 键盘焦点（在小窗里打字） ----------
function lockKeyboard(w) {
  if (!w || !w.scene || w.keyboardLock || w.releasing) return;
  if ((w.lockTries || 0) > 12) return;
  w.lockTries = (w.lockTries || 0) + 1;
  var lock = safe("kbLock", function () {
    var app = C("UIApplication").sharedApplication();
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

// ---------- 系统 hook：防止系统把托管场景切后台 / 被全屏打开时先释放 ----------
safe("sceneHook", function () {
  hook("FBScene", "updateSettings:withTransitionContext:completion:", function (scene, orig, settings) {
    if (ownSceneUpdate > 0) return orig();
    var w = win;
    if (!active || !w || w.releasing || !w.scene || !settings || isLockScreen()) return orig();
    var same = safe("sceneSame", function () { return !!scene.isEqual_(w.scene); }, false);
    if (!same) return orig();
    var takeover = safe("takeoverCheck", function () {
      if (!w.forward) return false;
      if (!settings.respondsToSelector_("isForeground") || !settings.isForeground()) return false;
      if (settings.respondsToSelector_("isOccluded") && settings.isOccluded()) return false;
      var f = settings.frame(), sc = screenRect();
      if (!f) return false;
      return Number(f[2]) >= sc[2] - 1 && Number(f[3]) >= sc[3] - 1;
    }, false);
    if (takeover) {
      releaseWindowToFullscreen(w, "sceneSettings");
      return orig();
    }
    var patch = safe("hostedPatch", function () {
      var bg = settings.respondsToSelector_("isForeground") && !settings.isForeground();
      var occ = settings.respondsToSelector_("isOccluded") && settings.isOccluded();
      var deact = settings.respondsToSelector_("deactivationReasons") && Number(settings.deactivationReasons()) !== 0;
      if (!bg && !occ && !deact) return null;
      var copy = settings.mutableCopy();
      if (!copy) return null;
      if (copy.respondsToSelector_("setForeground:")) copy.setForeground_(true);
      if (copy.respondsToSelector_("setOccluded:")) copy.setOccluded_(false);
      if (copy.respondsToSelector_("setDeactivationReasons:")) copy.setDeactivationReasons_(0);
      if (bg) w.forward = true;
      return copy;
    }, null);
    return patch ? orig(patch) : orig();
  });
});
var lastFrontBundle = null;
function checkFrontApp() {
  if (!active) { lastFrontBundle = frontAppBundle(); return; }
  var now = frontAppBundle();
  if (win && now && now !== lastFrontBundle && now === win.bundle) releaseHostedForFullscreen(now, "frontPoll");
  lastFrontBundle = now;
}
safe("frontHook", function () {
  hook("SpringBoard", "frontDisplayDidChange:", function (self, orig, display) {
    if (active && win && display) {
      var b = bundleOfDisplay(display);
      if (b) releaseHostedForFullscreen(b, "frontDisplay");
    }
    var result = orig(display);
    if (active) after(0.02, function () { if (active) checkFrontApp(); });
    return result;
  });
});

// ---------- 维护循环 ----------
function maintainWindow() {
  var w = win;
  if (!w || w.releasing) return;
  var valid = safe("sceneValid", function () { return !!(w.scene && w.scene.isValid()); }, false);
  if (!valid) {
    var replacement = sceneOf(w.bundle);
    if (replacement && attachScene(w, replacement)) {
      layoutWindow(w, w.frame);
      log("[FloatWin] scene reattached " + w.bundle);
    }
    return;
  }
  if (keepSceneActive(w.scene)) w.forward = true;
  var sz = sceneSize(w.scene);
  if (Math.abs(sz[0] - w.sceneSize[0]) > 0.5 || Math.abs(sz[1] - w.sceneSize[1]) > 0.5) {
    w.sceneSize = sz;
    w.aspect = Math.max(1, sz[1] - w.crop) / Math.max(1, sz[0]);
    if (w.pview) setFrame(w.pview, [0, 0, sz[0], sz[1]]);
    layoutWindow(w, w.frame);
    log("[FloatWin] scene size " + Math.round(sz[0]) + "x" + Math.round(sz[1]));
  }
  if (Pbool("keyboard", true)) lockKeyboard(w);
  else if (w.keyboardLock) unlockKeyboard(w);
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
  hideDelZone();
  if (handleView) { removeView(handleView); handleView = null; }
  log("[FloatWin] disabled");
}
onSwitch(function (on) {
  switchOn = !!on;
  if (!switchOn) { disableAll(); return; }
  applyActive();
});
onPrefs(function () {
  if (!switchOn || !Pbool("enabled", true)) { if (active) disableAll(); return; }
  active = true;
  if (!ensureHost()) return;
  handleYRatio = handlePrefRatio();
  ensureHandle();
  if (picker) closePicker();
  if (win) {
    layoutWindow(win, win.frame);
    if (!Pbool("keyboard", true)) unlockKeyboard(win);
  }
});
after(0.8, function () {
  applyActive();
  if (active && holder) showToast("FloatWin v" + FW_VERSION + " 已注入");
});
every(0.5, function () {
  if (!active) return;
  if (!ensureHost()) return;
  var sc = screenRect();
  if (!lastScreen || sc[2] !== lastScreen[2] || sc[3] !== lastScreen[3]) {
    lastScreen = sc;
    safe("hostResize", function () { holder.setFrame_([0, 0, sc[2], sc[3]]); });
    layoutHandle();
    if (picker) closePicker();
    if (win) { layoutWindow(win, win.frame); layoutMini(win); }
  }
  var locked = isLockScreen();
  if (handleView) setHidden(handleView, locked);
  if (win) {
    setHidden(win.group, locked || win.mode === "mini");
    if (win.mini) setHidden(win.mini, locked || win.mode !== "mini");
  }
  if (locked) {
    if (picker) closePicker();
    if (win && win.navOpen) closeNav(win);
    hideDelZone();
    return;
  }
  maintainWindow();
  checkFrontApp();
});
log("[FloatWin] " + FW_VERSION + " loaded on " + device.model + " " + device.system);
