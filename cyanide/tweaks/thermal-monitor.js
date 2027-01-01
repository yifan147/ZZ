// @param: slider | pollSeconds | 检测间隔（秒） | 10 | 5-60
// 温控状态监测（iPhone 14 标准版）：每隔几秒读一次系统温控等级并写进 Cyanide 日志。
// 只监测、不改温控。用途：验证内置 Powercuff 设为 nominal 后，
// 手机发烫时温控等级是否还会被顶上去（顶不上去 = 温控被压住）。
(() => {
  var names = ["nominal（正常）", "fair（微热）", "serious（发烫降频）", "critical（严重过热）"];
  var interval = (typeof pollSeconds !== "undefined" && pollSeconds >= 5) ? pollSeconds : 10;
  var last = -1;

  function readState() {
    var info = r_msg2(r_class("NSProcessInfo"), "processInfo");
    if (!info) return -1;
    var v = r_msg2(info, "thermalState");
    var n = parseInt(v);
    return isNaN(n) ? -1 : n;
  }

  function check() {
    var s = readState();
    if (s !== last) {
      last = s;
      log("[温控监测] 当前温控等级：" + (names[s] || ("未知(" + s + ")")));
      if (s >= 2) {
        log("[温控监测] 已进入降频区。如果 Powercuff 已设 nominal 还出现这一行，说明 nominal 压不住真实温控。");
      }
    }
  }

  log("[温控监测] 已启动，每 " + interval + " 秒检测一次，等级变化时记录。");
  check();
  setInterval(check, interval * 1000);
})();
