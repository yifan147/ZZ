# ZZ

Folia 的 **iOS 自包含版**完整源码：前端、音源、内嵌 Node 网关、Xcode 壳工程、打包流水线，全部在这一个仓库里。

没有服务器。App 启动时用内嵌的 Node（nodejs-mobile）在 `127.0.0.1:8765` 起一个网关，页面和接口同源，只跑酷狗一个音源。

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
| 播放地址 | 页面 `<audio crossOrigin="anonymous">` 走同源 `/__audio?u=`，透传 Range、补 Referer、加 CORS |
| 登录态 | 酷狗 cookie 合并：设备 cookie → 前端 cookie → 请求头补键，删掉 query 里的旧副本 |
| 冷启动 | 网关懒启动，只有一个 provider 时无额外等待；WKWebView 轮询 `/__health` |
| 闪退 | WebContent 进程终止自动重载；Node 侧只跑单服务，常驻约 69 MB |
| 画质 | 不写任何显示设置；只优化渲染热路径（不变的值不再写 Pixi 属性） |

## 已知限制

- 付费 / 版权受限曲目拿不到播放地址，平台侧限制，不是链路问题。登录会员后权益内曲目正常。
- 数字专辑、地区限制曲目，任何客户端都拿不到。
- 未签名 IPA，需自签（AltStore / TrollStore / Sideloadly）。

## 许可证

`app/` 下代码来自 [chthollyphile/folia-major](https://github.com/chthollyphile/folia-major)，遵循 **AGPL-3.0**，全文见 [LICENSE](LICENSE)。iOS 壳、网关与打包脚本同样以 AGPL-3.0 分发。
