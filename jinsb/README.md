# jinsb 插件源（FloatWin 悬浮小窗 3.0.0 · 完全按 vivo OriginOS 小窗机制 · 支持横屏）

- **jinsb 源地址（带版本，推荐）**：`https://cdn.jsdelivr.net/gh/yifan147/ZZ@floatwin-3.0.0/jinsb/repo.json`
- 跟随 main：`https://cdn.jsdelivr.net/gh/yifan147/ZZ@main/jinsb/repo.json`
- 备用地址：`https://raw.githubusercontent.com/yifan147/ZZ/main/jinsb/repo.json`
- 插件：**FloatWin 悬浮小窗**（`com.jinsb.floatwin` 3.0.0，`only: bar`，即非 Duo 设备）

> jsDelivr 对 `@main` 与被抓取过的旧标签有很长缓存且清不掉，所以每个版本用**全新标签名**。请用 `@floatwin-3.0.0`；`@floatwin-2.0.0` 是旧版内容，别再添加。

在 jinsb 底部「源」→ 右上角 `+` → 粘贴上面地址 → 刷新 → 安装或更新 → 回日志页点「注入」。

## 用法（3.0.0 · vivo OriginOS 小窗机制）

- 屏幕侧边白色**小白条**（默认贴右）：上下拖动可移动它（位置会记住）；设置里可换到左边。
- **长按小白条 → 往屏幕里滑**：弹出选择面板，选一个 App（不能选当前前台 App），它就以实时画面浮在屏幕上。
- 小窗内容铺满圆角窗口（无标题栏）；顶部正中**三个小点**：
  - **点一下** → 展开三个白底胶囊按钮：**关闭**（红字）/ **放大**（全屏）/ **缩小**（迷你小窗）；再点小点或点窗口内容收起；
  - **按住它拖动** → 自由移动小窗；
  - 拖到**屏幕底部**（靠近出现红色「松手关闭小窗」条并变亮）松手 → 关闭，App 回后台；
  - 拖到**屏幕左 / 右边缘**松手 → **侧边挂起**成迷你小窗（恒开）。
- **迷你小窗**（54pt 白圆 + App 图标，贴边）：**单击**放大恢复原大小；**双击**全屏打开；按住可拖动，松手自动吸到最近的左右边。
- 按住小窗**左 / 右 / 下边沿**拖动 → 等比缩放：
  - 缩到**最小极限**再往里拉 16pt 松手 → 迷你小窗（恢复时回到缩放前的位置与大小）；
  - 放到**最大极限**再往外拉 16pt 松手 → 全屏；
  - 放到最大极限后**继续外拉并停顿约 0.6s** → 直接全屏。
- 2.0.0 里自创的左下角「↙」圆钮、四档尺寸吸附、`edgeHang` 开关、图标按钮全部删除，只保留 vivo 机制。
- **横屏**：手机横过来时整套界面（小白条、小窗、迷你小窗、面板、删除区、提示）自动转成 844×390 逻辑屏并重排；小窗里支持横屏的 App 会跟着横屏（`scene orientation 3 frame 844x390`），只支持竖屏的 App（微信等）保持竖屏画面缩进横屏屏幕里（`scene refused orientation 3`）；转回竖屏自动恢复。设置项 `rotate` 可关掉横屏自动旋转。
- 设置项：启用、显示侧边小白条、小白条贴左、小白条位置、横屏时跟随手机自动旋转、键盘焦点锁定给小窗 App。

## 注意

- 适配 iPhone 14（iPhone14,7）/ iOS 27.0（24A437），390×844pt 刘海屏，`only: "bar"`。
- 尚未真机验证（特别是「让托管场景横屏」这一步）；第一次装请先备份手机，横屏异常时先关闭设置里的 `rotate`，把 `[FloatWin]` 开头的日志发出来。
- 重启 / 注销桌面后需要重新打开 jinsb 注入；请留在 iOS 27.0，不要升级。
- 预期日志：`[FloatWin] 3.0.0 loaded on iPhone14,7 27.0`、`[FloatWin] stage ready`、`[FloatWin] host ready 390x844 (portrait 390x844)`、`[FloatWin] handle ready`；横屏时 `[FloatWin] orientation 3 landscape 844x390`。

## 文件说明

| 路径 | 说明 |
|---|---|
| `repo.json` | 单文件内联源（压缩脚本、图标、prefs 都在里面），jinsb 直接读这个 |
| `source.json` + `icon.png` + `tweaks/FloatWin/` | 可读源码（`tweak.js`），改完用 jinsb 的 `tools/make_source.py --inline` 重新生成 |
