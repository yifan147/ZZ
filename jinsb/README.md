# jinsb 插件源（FloatWin 悬浮小窗 2.0.0 · vivo 风格）

- **jinsb 源地址（带版本，推荐）**：`https://cdn.jsdelivr.net/gh/yifan147/ZZ@floatwin-2.0.0/jinsb/repo.json`
- 跟随 main：`https://cdn.jsdelivr.net/gh/yifan147/ZZ@main/jinsb/repo.json`
- 备用地址：`https://raw.githubusercontent.com/yifan147/ZZ/main/jinsb/repo.json`
- 插件：**FloatWin 悬浮小窗**（`com.jinsb.floatwin` 2.0.0，`only: bar`，即非 Duo 设备）

> jsDelivr 对 `@main` 有最长约 12 小时缓存，刚推完建议用带标签的 `@floatwin-2.0.0` 地址。  
> 标签前缀 `floatwin-` 是为了避开仓库里已有的 App 版本标签 `v2.0.0`；请用 `@floatwin-2.0.0`（带 v 的 `@floatwin-v2.0.0` 被 jsDelivr 缓存了旧内容，不要用）。

在 jinsb 底部「源」→ 右上角 `+` → 粘贴上面地址 → 刷新 → 安装或更新 → 回日志页点「注入」。

## 用法（2.0.0）

- 屏幕侧边白色**小白条**（默认贴右）：上下拖动可移动它（位置会记住）；设置里可换到左边。
- **长按小白条 → 往屏幕里滑**：弹出选择面板，选一个 App（不能选当前前台 App），它就以实时画面浮在左上角。
- 小窗内容铺满圆角窗口（无标题栏）；顶部正中有一条**白色短横指示条**：
  - **点一下** → 展开三个圆形按钮：**全屏** / **最小化** / **关闭**；
  - **按住拖动** → 移动小窗；
  - 拖到**屏幕底部**（出现红色「松手关闭小窗」）松手 → 关闭；
  - 拖到**屏幕左/右边缘**松手 → 侧边挂起成**迷你小窗**（设置里 `edgeHang` 可关）。
- **迷你小窗**（App 图标小圆球，贴边）：**单击**恢复小窗、**双击**全屏、按住可拖动并自动吸边（位置记住）。
- **缩放**：拖小窗左/右/下边沿（对边固定），或按住左下角「↙」圆钮（底边固定）；
  - 缩到最小极限（110pt）再往里拉 18pt 松手 → 迷你小窗；
  - 放到最大极限（93% 屏宽）再往外拉 18pt 松手 → 全屏。
- 设置项：启用开关、显示侧边小白条、小白条贴左侧、小白条位置滑块、边缘挂起、键盘焦点锁定给小窗 App。

## 文件说明

| 路径 | 说明 |
|---|---|
| `repo.json` | 单文件内联源（压缩脚本、图标、prefs 都在里面），jinsb 直接读这个 |
| `source.json` + `icon.png` + `tweaks/FloatWin/` | 可读源码（`tweak.js`），改完用 jinsb 的 `tools/make_source.py --inline` 重新生成 |

> 重启 / respring 后需要重新打开 jinsb 注入；保持 iOS 27.0，不要升级。
