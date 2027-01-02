# jinsb 插件源（FloatWin 悬浮小窗）

- **jinsb 源地址**：`https://cdn.jsdelivr.net/gh/yifan147/ZZ@main/jinsb/repo.json`
- 备用地址：`https://raw.githubusercontent.com/yifan147/ZZ/main/jinsb/repo.json`
- 插件：**FloatWin 悬浮小窗**（`com.jinsb.floatwin` 1.0.0，`only: bar`，即非 Duo 设备）

在 jinsb 底部「源」→ 右上角 `+` → 粘贴上面地址 → 刷新 → 安装 → 打开开关 → 回日志页点「注入」。

## 用法

- 注入后屏幕右侧出现「小窗」按钮，点它选一个 App（不能是当前正在用的这个），App 以手机比例浮在左上角。
- 点小窗顶部「•••」：关闭 / 放大 / 缩小；长按「•••」拖动窗口。
- 设置项：启用开关、显示右侧按钮、键盘焦点锁定给小窗 App。

## 文件说明

| 路径 | 说明 |
|---|---|
| `repo.json` | 单文件内联源（脚本、图标、prefs 都在里面），jinsb 直接读这个 |
| `source.json` + `icon.png` + `tweaks/FloatWin/` | 可读源码（`tweak.js`），改完可用 jinsb 的 `tools/make_source.py --inline` 重新生成 `repo.json` |
