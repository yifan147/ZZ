// @param: text | greeting | 日志里打印的话 | 你好，木头！
// 连接测试插件：只往 Cyanide 日志打印，不碰任何系统界面。
(() => {
  var text = (typeof greeting !== "undefined" && greeting) ? greeting : "你好，木头！";
  log("[木头的源] 连接测试成功：" + text);
  log("[木头的源] 脚本已在 SpringBoard 里执行，源链路正常。");
})();
