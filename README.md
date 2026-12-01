# ZZ

Folia 的 **iOS 自包含版**完整源码：前端、音源、内嵌 Node 网关、Xcode 壳工程、打包流水线，全部在这一个仓库里。

没有服务器。App 启动时用内嵌的 Node（nodejs-mobile）在 `127.0.0.1:8765` 起一个网关，页面和接口同源，只跑酷狗一个音源——走的是**概念版（lite）协议**：非会员登录后也能拿到完整标准音质，并每天自动领一次概念版 VIP。

## 2.0 有什么

**新增：屏幕方向的锁。** 设置 → 通用 → 屏幕方向，选「跟随系统 / 竖屏 / 横屏」，选完就锁住，转动机身不再跟着转。选择存在原生端，启动时页面还没画出来就按它锁好，不会先横着闪一下。桌面端与浏览器里不显示这一项。

**修掉「换歌放不出声」。** 有两个根因：一是读账号时酷狗有时只回 userid、不回昵称，旧代码把「没昵称」当成「没人登录」，直接把账号清掉——之后这一整个会话的付费歌都是「未返回音频」，重开 App 才好；二是概念版取地址带上了搜索结果的专辑 id，那个 id 不保证属于这个 hash，`/song/auth` 直接给空。现在只要有 userid 就算登录（只有酷狗明确回 20017/20018 才登出），取地址失败会再用纯 hash 问一次。

**签到不再沉默。** 签不上会说清是哪一步：连不上酷狗、登录态过期、酷狗拒绝今天的领取、次数用完；附酷狗原始 errcode，提示里能点「重试」。断网不消耗当天次数，当天 VIP 领取失败也不再记成「今天办过了」。

**版本号 2.0。** 包内版本跟 tag 走，发布页和 App 里的版本号不会再对不上。

## 目录

```
app/                        前端源码（Vite + React），含酷狗/网易云/QQ 三套音源实现
  src/                      应用主体
  sources/                  音源适配层（core / web）
  dev/sources/              打包期音源选择插件（FOLIA_BUNDLED_SOURCES）
server/                     Node 网关：路由、反代、音频代理、缓存
ios/
  Sources/                  Swift：NodeRunner（起 Node）、ViewController（WKWebView）
  Resources/                启动页、AppIcon
  Runtime/node/             运行时目录（构建时注入 server.js + www + 依赖）
  project.yml               XcodeGen 工程描述
scripts/patch-web.py        构建期补丁：同源改写、内嵌标记、渲染热路径修复
.github/workflows/build.yml CI：构建 → 校验 → 出 IPA → 发 Release
```

## 本地开发

```bash
cd app
npm ci
cat > .env <<'EOF'
VITE_KUGOU_API_BASE=/api/kugou
EOF
npm run dev            # 纯前端，需另起 API 服务
```

## 打包 iOS

流水线做四件事：前端出 `dist` → 打补丁 → 组装进 `ios/Runtime/node` → xcodebuild 出未签名 IPA。

```bash
cd app
FOLIA_BUNDLED_SOURCES=kugou VITE_KUGOU_API_BASE=/api/kugou npm run build
python3 ../scripts/patch-web.py

cd ../ios/Runtime/node
npm install --omit=dev --omit=optional
cp ../../../server/server.js .
mkdir -p www && rsync -a ../../../app/dist/ www/

cd ../..
# 下载 nodejs-mobile 的 NodeMobile.xcframework 到 ios/Frameworks
cd ios && xcodegen generate
xcodebuild -project Folia.xcodeproj -scheme Folia -configuration Release \
  -sdk iphoneos -destination 'generic/platform=iOS' \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO build
```

在 Actions 里点 **Build Folia iOS IPA** 即可，产物推到 Release，`release_tag` 留空则按 run number 命名。

## 关键实现

| 位置 | 做法 |
|---|---|
| 音源 | `FOLIA_BUNDLED_SOURCES=kugou`，另两家的 core 不进 bundle；网关只起一个 Node 子进程 |
| 平台 | `FOLIA_KUGOU_PLATFORM=lite`（概念版协议），要退回标准版改成 `standard` |
| 播放地址 | 页面 `<audio crossOrigin="anonymous">` 走同源 `/__audio?u=`，透传 Range、补 Referer、加 CORS |
| 免费听 | 登录态下 `/song/url` 先换 auth 票据走 `/song/url/auth`，非会员也能拿完整标准音质；拿不到再回退原接口 |
| 音质 | 前端要哪一档就透传哪一档（`128` / `320` / `flac` / `high`），回包按上游真正给的标；领了当天 VIP 就能拿到 320 / 无损 |
| 设备身份 | guid / dev / webgl 指纹首次生成后落盘复用，避免「每次请求换一台机器」触发的 20028 风控 |
| 每日 VIP | 一打开 App 就签（读到账号/会员时后台跑），取址前再兜一次；`/youth/day/vip` → `/youth/day/vip/upgrade`，`131001` 认作「今天已领」；领到后清取址缓存（含回落到上游那份），一账号一天只打一次上游。本来就是会员单独记一格，不说成「签到成功」；升级失败也不回成功 |
| 签到提示 | 页面读到账号后问一次 `/api/kugou/__signday`（带上会话 cookie），按真实结果说「签到成功」「今日已签到」「VIP 有效」；**签不上就说失败并给原因**（连不上 / 登录态过期 / 酷狗拒绝 / 次数用完），附酷狗原始 errcode，提示里能点「重试」强制再签一次 |
| 签到排障 | 失败原因分两类：请求没送到（`*-unreachable`）不算次数，断网也不会把一天的三次机会烧光；酷狗明确拒绝才算一次。升级那一步失败不占领取次数，十分钟内不重复打上游 |
| 签到自查 | `GET /__vip`：今天签没签、走到哪一步、试了几次、最后一次失败的原因和 errcode、当前平台是不是 lite |
| 登录态 | 酷狗 cookie 合并：设备 cookie → 前端 cookie → 请求头补键，删掉 query 里的旧副本 |
| 冷启动 | 网关懒启动，只有一个 provider 时无额外等待；WKWebView 轮询 `/__health` |
| 闪退 | WebContent 进程终止自动重载；Node 侧只跑单服务，常驻约 69 MB |
| 画质 | 不写任何显示设置；只优化渲染热路径（不变的值不再写 Pixi 属性） |

## 已知限制

- 概念版的「免费听」给的是 **128 kbps 标准音质**；320 / 无损要等当天那一次 VIP 领到之后才有，并且要在音质设置里选到对应档位。
- 未登录只有 60 秒试听，要完整曲目必须登录概念版账号（概念版与标准版的 token 不通用，需重新登录）。
- 自动领 VIP 依赖概念版的活动接口，属于平台营销策略，接口或规则随时可能变；一天只领一次，别频繁调。
- 数字专辑、地区限制曲目，任何客户端都拿不到。
- 未签名 IPA，需自签（AltStore / TrollStore / Sideloadly）。

## 许可证

`app/` 下代码来自 [chthollyphile/folia-major](https://github.com/chthollyphile/folia-major)，遵循 **AGPL-3.0**，全文见 [LICENSE](LICENSE)。iOS 壳、网关与打包脚本同样以 AGPL-3.0 分发。
