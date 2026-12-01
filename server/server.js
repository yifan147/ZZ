'use strict';

// Folia iOS 内嵌服务端 —— 单音源（酷狗）版本。
//
//   GET  /                → www/ 静态资源（Folia 的 web 构建产物）
//   *    /api/kugou/*     → 127.0.0.1:3100/*
//   GET  /__audio?u=...   → 音频同源代理（Range / Referer / CORS）
//   GET  /__health        → Swift 壳轮询用
//
// 前端构建时注入 VITE_KUGOU_API_BASE=/api/kugou，页面与接口同源，因此不需要任何 CORS 处理。
//
// 为什么只有酷狗：这一版把网易云与 QQ 两家整个从包里拿掉了（依赖、路由、前端音源模块都不再打包）。
// 三家 Node 服务常驻要吃掉上百 MB，iOS 的 jetsam 上限会直接把 App 杀掉；而且两家的客服端
// 在手机上的可用性远不如酷狗。少两家 = 内存少一半、冷启动快一倍、包体小一截。
//
// iOS 沙盒的两条硬约束决定了下面这段「数据根」代码必须跑在任何第三方包之前：
//   1. bundle 目录只读——相对路径写入会 EACCES；
//   2. os.tmpdir() 默认是 /tmp，App 没有写权限。

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const https = require('https');
const crypto = require('crypto');

const ROOT = __dirname;
const WWW = process.env.FOLIA_WWW || path.join(ROOT, 'www');
const HOST = '127.0.0.1';
const PORT = Number(process.env.FOLIA_PORT || 8765);
const KUGOU_PORT = Number(process.env.FOLIA_KUGOU_PORT || 3100);

// 走酷狗概念版（lite）协议而不是标准版。
//
// 概念版是酷狗自己的一个客户端形态：它的「免费听」策略让**非会员**也能拿完整标准音质
// （标准版只给 60 秒试听），会员还能拿 320 / 无损。另外 /youth/* 这套权益接口只在
// 概念版 appid 下有效——前端登录后自动领当天 VIP 走的就是它。
//
// 这个环境变量必须在 KuGouMusicApi 被 require 之前设好：它的 util/helper.js、util/crypto.js
// 在模块顶层就把 appid / clientver / 签名密钥按 platform 定下来了，之后再改不生效。
// 想退回标准版：FOLIA_KUGOU_PLATFORM=standard。
const KUGOU_PLATFORM = process.env.FOLIA_KUGOU_PLATFORM || 'lite';
const KUGOU_IS_LITE = KUGOU_PLATFORM === 'lite';
process.env.platform = KUGOU_PLATFORM;

// 第三方包每个请求都打一行 [OK]，在 iOS 上这行会落到文件里，纯 I/O 开销。
const rawConsoleLog = console.log.bind(console);
if (process.env.FOLIA_QUIET !== '0') {
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^\[(OK|ERROR|WARN)\]/.test(args[0])) return;
    rawConsoleLog(...args);
  };
}

const log = (...args) => rawConsoleLog('[folia]', ...args);

const writable = (dir) => {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, '.write-probe');
    fs.writeFileSync(probe, '1');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
};

/** 选一个真的能写的根目录；顺序：注入值 → 沙盒 Library → 系统 tmp。 */
const resolveDataRoot = () => {
  const candidates = [];
  if (process.env.FOLIA_DATA) candidates.push(process.env.FOLIA_DATA);
  const home = process.env.HOME;
  if (home) candidates.push(path.join(home, 'Library', 'Application Support', 'folia'));
  candidates.push(path.join(os.tmpdir(), 'folia-data'));

  for (const dir of candidates) {
    if (writable(dir)) return { dir, from: dir === candidates[0] ? 'env' : 'probe' };
  }
  return { dir: ROOT, from: 'none' };
};

const dataRoot = resolveDataRoot();
const tmpRoot = path.join(dataRoot.dir, 'tmp');
writable(tmpRoot);

process.env.TMPDIR = tmpRoot;
process.env.TMP = tmpRoot;
process.env.TEMP = tmpRoot;
try {
  process.chdir(dataRoot.dir);
} catch (error) {
  log('chdir failed:', error.message);
}

const DATA = {
  root: dataRoot.dir,
  source: dataRoot.from,
  tmp: tmpRoot,
  tmpdir: os.tmpdir(),
  cwd: (() => { try { return process.cwd(); } catch { return '?'; } })(),
};

// ---------------------------------------------------------------- 设备身份
//
// 酷狗把「设备」当风控的第一道门。KuGouMusicApi 的 KUGOU_API_WEBGL 指纹默认每个请求
// 重新生成一次，等于每次请求都换一台机器——于是 /song/url 会间歇性回 20028
// 「本次请求需要验证」，严重时直接下发 ssaCode 要人机验证，表现就是「这首歌突然放不了」。
// 同一份身份用久了才像一台真机。首次启动生成一份落在数据目录，之后每次启动读同一份。
const deviceFile = path.join(dataRoot.dir, 'kugou-device.json');

const loadKugouDevice = () => {
  try {
    const saved = JSON.parse(fs.readFileSync(deviceFile, 'utf8'));
    if (saved && saved.guid && saved.dev && saved.webgl) return saved;
  } catch {
    // 首次启动，或者文件被清掉了：往下生成
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const dev = Array.from(crypto.randomBytes(10), (byte) => alphabet[byte % alphabet.length]).join('');
  // 19 位数字，形如真机上报的 webgl 指纹
  const webgl = `${crypto.randomInt(1, 10)}${Array.from(crypto.randomBytes(18), (byte) => byte % 10).join('')}`;
  const device = { guid: crypto.randomUUID(), dev, mac: '02:00:00:00:00:00', webgl };
  try {
    fs.writeFileSync(deviceFile, JSON.stringify(device, null, 2));
  } catch (error) {
    log('device identity not persisted:', error.message);
  }
  return device;
};

const KUGOU_DEVICE = loadKugouDevice();
process.env.KUGOU_API_GUID = KUGOU_DEVICE.guid;
process.env.KUGOU_API_DEV = KUGOU_DEVICE.dev;
process.env.KUGOU_API_MAC = KUGOU_DEVICE.mac;
process.env.KUGOU_API_WEBGL = KUGOU_DEVICE.webgl;
log('device identity:', KUGOU_DEVICE.guid.slice(0, 8), KUGOU_DEVICE.dev, KUGOU_DEVICE.webgl.slice(0, 6) + '…');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

// ---------------------------------------------------------------- 静态资源

const sendFile = (req, res, filePath, stat) => {
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const immutable = /\.[0-9a-f]{8,}\./i.test(path.basename(filePath));
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': stat.size,
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'Accept-Ranges': 'bytes',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  // 客户端提前断开（切歌、快速滚动）时立刻停止读盘，别把整块资源读完再丢
  res.on('close', () => stream.destroy());
  stream.on('error', () => res.destroy());
  stream.pipe(res);
};

const serveStatic = (req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  } catch {
    res.writeHead(400).end('bad request');
    return;
  }
  if (pathname === '/') pathname = '/index.html';

  const resolved = path.normalize(path.join(WWW, pathname));
  if (!resolved.startsWith(WWW)) {
    res.writeHead(403).end('forbidden');
    return;
  }

  fs.stat(resolved, (err, stat) => {
    if (!err && stat.isFile()) {
      sendFile(req, res, resolved, stat);
      return;
    }
    // SPA 回退：没有扩展名的路径交给前端路由
    if (!path.extname(pathname)) {
      const index = path.join(WWW, 'index.html');
      fs.stat(index, (e2, s2) => {
        if (e2 || !s2.isFile()) {
          res.writeHead(404).end('not found');
          return;
        }
        sendFile(req, res, index, s2);
      });
      return;
    }
    res.writeHead(404).end('not found');
  });
};

// ---------------------------------------------------------------- 子服务状态

const PROVIDER = { port: KUGOU_PORT, status: 'idle', error: null, attempts: 0, readyAt: null };

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const waitReady = async (timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (PROVIDER.status === 'ready') return true;
    if (PROVIDER.status === 'failed') return false;
    await delay(120);
  }
  return PROVIDER.status === 'ready';
};

// ---------------------------------------------------------------- 连接池
//
// 播放音频要走几十上百次 Range 请求（seek、下一段）。默认 Agent 每个请求都新建 TCP + TLS，
// 一次握手几百毫秒，拖动进度条就是一卡一卡的。这里给每个协议一条 keep-alive 池：
// 同一台 CDN 的后续请求直接复用已建立的安全连接。
const AGENTS = {
  'http:': new http.Agent({ keepAlive: true, maxSockets: 8, keepAliveMsecs: 20000 }),
  'https:': new https.Agent({ keepAlive: true, maxSockets: 8, keepAliveMsecs: 20000 }),
};
const API_AGENT = new http.Agent({ keepAlive: true, maxSockets: 8 });

// ---------------------------------------------------------------- 音频代理
//
// 播放链路必须走这里：Folia 用 Web Audio（createMediaElementSource）播放，音频元素带
// crossOrigin="anonymous"。酷狗 CDN 的响应头并不总是带 Access-Control-Allow-Origin，
// 而且它会校验 Referer。同源代理一次解决三件事：CORS 消失、Referer 由网关补上、
// 播放地址不暴露给页面之外。

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const REFERERS = [
  ['kugou.com', 'https://www.kugou.com/'],
  ['kgimg.com', 'https://www.kugou.com/'],
];

const refererFor = (hostname) => {
  const hit = REFERERS.find(([suffix]) => hostname === suffix || hostname.endsWith(`.${suffix}`));
  return hit ? hit[1] : null;
};

const AUDIO_PROXY_MAX_HOPS = 4;

const proxyAudio = (req, res) => {
  let target = '';
  try {
    // searchParams 已经解码过一次；只有拿到的还不是完整 URL 时才再解一次——
    // 对已经解码的串再 decodeURIComponent，遇到裸 % 会抛 URIError，整首歌就 400 了。
    const raw = new URL(req.url, 'http://127.0.0.1').searchParams.get('u') || '';
    if (/^https?:\/\//i.test(raw)) {
      target = raw;
    } else {
      try {
        target = decodeURIComponent(raw);
      } catch {
        target = raw;
      }
    }
  } catch {
    target = '';
  }
  if (!/^https?:\/\//i.test(target)) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('bad url');
    return;
  }

  let aborted = false;
  res.on('close', () => { aborted = true; });

  // 同一个域名不一定两个协议都开着：概念版把音频放在 fs.youthandroid*.kugou.com，
  // 那台机器只应答 http，拿 https 去问会稳定回 502（0 字节）。播放器收到空响应就是
  // MEDIA_ERR_SRC_NOT_SUPPORTED —— 界面上看起来像「每首歌都放不出来」。
  // 所以 5xx 或连不上时，换另一个协议再问一次，问的还是同一条音轨。
  const swapScheme = (raw) => {
    try {
      const swapped = new URL(raw);
      swapped.protocol = swapped.protocol === 'https:' ? 'http:' : 'https:';
      return swapped.toString();
    } catch {
      return '';
    }
  };

  const hop = (url, depth, schemeSwapped = false) => {
    if (aborted) return;
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      res.writeHead(400).end('bad url');
      return;
    }
    const lib = parsed.protocol === 'https:' ? https : http;
    const headers = {
      'user-agent': UA,
      accept: '*/*',
      'accept-encoding': 'identity',
    };
    const referer = refererFor(parsed.hostname);
    if (referer) headers.referer = referer;
    if (req.headers.range) headers.range = req.headers.range;

    const upstream = lib.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers,
        agent: AGENTS[parsed.protocol],
        timeout: 20000,
      },
      (answer) => {
        const status = answer.statusCode || 502;
        if ([301, 302, 303, 307, 308].includes(status) && answer.headers.location && depth < AUDIO_PROXY_MAX_HOPS) {
          answer.resume();
          hop(new URL(answer.headers.location, url).toString(), depth + 1);
          return;
        }
        if (status >= 500 && !schemeSwapped) {
          const other = swapScheme(url);
          if (other) {
            answer.resume();
            log('audio upstream', status, 'retry as', other.slice(0, 8));
            hop(other, depth, true);
            return;
          }
        }
        // 4xx 也要留痕：403 是签名/防盗链，404 是地址过期，看域名就能分辨该查哪一边。
        if (status >= 400) log('audio upstream', status, parsed.hostname);
        const out = {
          'Content-Type': answer.headers['content-type'] || 'audio/mpeg',
          'Accept-Ranges': answer.headers['accept-ranges'] || 'bytes',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Expose-Headers': 'Content-Length,Content-Range,Accept-Ranges',
          // 地址里带着平台签名，签名不变时内容就不变，让 WebKit 自己缓存，
          // 回退/重播时不用再走一趟网络。
          'Cache-Control': 'public, max-age=3600',
        };
        if (answer.headers['content-length']) out['Content-Length'] = answer.headers['content-length'];
        if (answer.headers['content-range']) out['Content-Range'] = answer.headers['content-range'];
        if (answer.headers['etag']) out['ETag'] = answer.headers['etag'];
        res.writeHead(status, out);
        if (req.method === 'HEAD') {
          answer.resume();
          res.end();
          return;
        }
        answer.pipe(res);
        res.on('close', () => answer.destroy());
      },
    );

    const startedAt = Date.now();
    // 连接阶段的兜底：CDN 域名被劫持或 DNS 卡住时，socket 的 timeout 不会触发，
    // 播放器就会一直转圈。超过 12 秒还没有响应头，直接放弃，让页面的 onerror 走降级。
    const watchdog = setTimeout(() => {
      upstream.destroy(new Error('audio upstream connect timeout'));
    }, 12000);

    upstream.on('response', () => clearTimeout(watchdog));
    upstream.on('timeout', () => upstream.destroy(new Error('audio upstream timeout')));
    upstream.on('error', (error) => {
      clearTimeout(watchdog);
      if (aborted) return;
      if (!schemeSwapped) {
        const other = swapScheme(url);
        if (other) {
          log('audio proxy failed:', error.message, '- retry as', other.slice(0, 8));
          hop(other, depth, true);
          return;
        }
      }
      log('audio proxy failed:', error.message, `(${Date.now() - startedAt}ms)`);
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`audio proxy failed: ${error.message}`);
    });
    upstream.end();
  };

  hop(target, 0);
};

// ---------------------------------------------------------------- 酷狗登录态

// 酷狗的 /song/url 会间歇性返回 20028「本次请求需要验证」：随机 dfid 被风控识别。
// 启动后注册一次设备，拿到 dfid 与配套 cookie，之后每个请求都带上。
let kugouCookie = '';

const registerKugouDevice = async () => {
  try {
    const { body, cookies } = await new Promise((resolve, reject) => {
      const request = http.request(
        { host: HOST, port: KUGOU_PORT, path: '/register/dev', method: 'GET', timeout: 15000, agent: API_AGENT },
        (answer) => {
          let raw = '';
          answer.on('data', (chunk) => { raw += chunk; });
          answer.on('end', () => resolve({ body: raw, cookies: answer.headers['set-cookie'] || [] }));
        },
      );
      request.on('timeout', () => request.destroy(new Error('register timeout')));
      request.on('error', reject);
      request.end();
    });

    const parts = cookies.map((item) => String(item).split(';')[0]).filter(Boolean);
    try {
      const dfid = JSON.parse(body)?.data?.dfid;
      if (dfid) parts.push(`dfid=${dfid}`);
    } catch { /* 忽略：没有 dfid 也能用，只是风控概率高一点 */ }

    kugouCookie = parts.join('; ');
    log('kugou device registered:', kugouCookie.length, 'bytes');
  } catch (error) {
    log('kugou device register failed:', error.message);
  }
};

const parseCookieHeader = (raw) => {
  const map = new Map();
  String(raw || '').split(';').forEach((entry) => {
    const cut = entry.indexOf('=');
    if (cut <= 0) return;
    const key = entry.slice(0, cut).trim().toLowerCase();
    if (key) map.set(key, entry.slice(cut + 1).trim());
  });
  return map;
};

// 酷狗这一层有三个 cookie 来源：
//   1. 网关自己注册的设备凭证（dfid 等），保证不被风控拦；
//   2. 前端把登录态塞进 query 的 cookie= 参数（token / userid / 它存下来的 cookie）；
//   3. 浏览器自己带回来的 Cookie 头——登录时 API 用 Set-Cookie 下发的那些，原样回传。
// KuGouMusicApi 用 query 覆盖 header：只要前端那份少了某个键，浏览器手里更新的那份就被盖掉，
// 其中就包括决定会员曲目能不能出地址的 vip_token / vip_type。这里合并成一份再转发：
// 设备打底，前端次之，浏览器独有的键补进来，然后把 query 里的 cookie 摘掉，避免二次覆盖。
const mergeKugouCookies = (req) => {
  let url;
  try {
    url = new URL(req.url, 'http://127.0.0.1');
  } catch {
    return;
  }

  const fromQuery = parseCookieHeader(url.searchParams.get('cookie') || '');
  if (url.searchParams.has('cookie')) {
    url.searchParams.delete('cookie');
    req.url = `${url.pathname}${url.search}`;
  }

  const merged = new Map();
  parseCookieHeader(kugouCookie).forEach((value, key) => merged.set(key, value));
  fromQuery.forEach((value, key) => merged.set(key, value));
  parseCookieHeader(req.headers.cookie).forEach((value, key) => {
    // 浏览器那份优先补齐缺失的键（vip_token 通常只在它这里），已有的不覆盖
    if (!merged.has(key)) merged.set(key, value);
  });

  if (merged.size) {
    req.headers.cookie = Array.from(merged, ([key, value]) => `${key}=${value}`).join('; ');
  }
};

// ---------------------------------------------------------------- 响应缓存
//
// 手机上「卡」有很大一部分不是掉帧，而是点一下要等：酷狗一次搜索要串两三个上游请求，
// 每次进同一个页面都重来一遍。这里给只读接口加一层短缓存（同一个登录态才命中），
// 返回上一页、重复搜索、重新点开同一首歌都不再等网络。
const CACHE_TTL_MS = 3 * 60 * 1000;
const CACHE_LIMIT = 240;
const responseCache = new Map();

const cacheKeyOf = (req, cookie) => `${req.method} ${req.url}\u0000${cookie || ''}`;

const cacheGet = (key) => {
  const hit = responseCache.get(key);
  if (!hit) return null;
  if (hit.expires < Date.now()) {
    responseCache.delete(key);
    return null;
  }
  // 命中就挪到队尾：Map 保序，队头是最久没用的那条
  responseCache.delete(key);
  responseCache.set(key, hit);
  return hit;
};

const cacheSet = (key, entry) => {
  if (responseCache.size >= CACHE_LIMIT) {
    const oldest = responseCache.keys().next().value;
    if (oldest !== undefined) responseCache.delete(oldest);
  }
  responseCache.set(key, entry);
};

/** 只有查询类接口值得缓存：搜索、详情、歌单、歌词。播放地址单独一条更短的规则。 */
const CACHEABLE = [
  [/^\/search\//, CACHE_TTL_MS],
  [/^\/song\/detail/, CACHE_TTL_MS],
  [/^\/album\//, CACHE_TTL_MS],
  [/^\/playlist\//, CACHE_TTL_MS],
  [/^\/lyric/, CACHE_TTL_MS],
  [/^\/song\/url/, 15 * 60 * 1000],
];

const cacheRuleFor = (pathname) => CACHEABLE.find(([pattern]) => pattern.test(pathname))?.[1] ?? 0;

// ---------------------------------------------------------------- 每日 VIP
//
// 概念版的「一天 VIP」是领了才有：没领的时候取址只给 128，320 / 无损一律拿不到。
// 前端只在读账号那一刻领一次，App 挂着过夜就再没人领；读账号和播放之间也没有先后保证。
// 所以把「保证今天有 VIP」收进网关：登录态取址前先看账本，今天没走过就自己领一次，
// 领完清掉取址缓存。前端即使完全不碰这件事，第二天的 320 / 无损也照样能出。
//
// 账本按 userid + 北京自然日记，领取和升级各占一格：一天里无论前端先到还是网关先到，
// 都只真打一次上游——酷狗对这两个接口有频率风控，多问只会把账号问进黑名单。
const VIP_CLAIM_PATHS = new Set(['/youth/day/vip', '/youth/day/vip/upgrade']);

// 登录态刚就绪时会打的那几个请求。在这里就把今天的签到跑掉，
// 不用等用户点播放——概念版 App 一进去也是这个时机。
const LOGIN_READY_PATHS = new Set(['/user/detail', '/user/vip/detail', '/youth/union/vip']);
const vipClaimFile = path.join(DATA.root, 'kugou-vip-claim.json');

const beijingDay = () => new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);

// 账本常驻内存，只在变化时落盘：这段代码在每首歌的取址路径上，同步读文件会挡住事件循环。
let vipLedger = null;

const readVipLedger = () => {
  const day = beijingDay();
  if (vipLedger && vipLedger.day === day) return vipLedger;
  let accounts = {};
  try {
    const saved = JSON.parse(fs.readFileSync(vipClaimFile, 'utf8'));
    if (saved && saved.day === day && saved.accounts && typeof saved.accounts === 'object') {
      accounts = saved.accounts;
    }
  } catch {
    // 首次，或跨天了
  }
  vipLedger = { day, accounts };
  return vipLedger;
};

const writeVipLedger = () => {
  try {
    fs.writeFileSync(vipClaimFile, JSON.stringify(vipLedger));
  } catch (error) {
    log('vip ledger not saved:', error.message);
  }
};

const vipAccountOf = (cookie) => {
  const map = parseCookieHeader(cookie);
  return map.get('userid') || map.get('kugouid') || '';
};

const vipEntryOf = (cookie) => {
  const account = vipAccountOf(cookie);
  if (!account) return null;
  const entry = readVipLedger().accounts[account];
  return { account, entry: entry && typeof entry === 'object' ? entry : {} };
};

/** slot 是 'claim'（领当天）、'upgrade'（升级奖励）或 'member'（账号本来就是会员）。 */
const vipSlotClaimed = (cookie, slot) => {
  const found = vipEntryOf(cookie);
  return Boolean(found) && found.entry[slot] === beijingDay();
};

const markVipSlot = (cookie, slot) => {
  const found = vipEntryOf(cookie);
  if (!found) return;
  found.entry[slot] = beijingDay();
  readVipLedger().accounts[found.account] = found.entry;
  writeVipLedger();
};

// 一天里失败最多试这么多次：接口挂了或网络抖，下一首还能再试；但不会一直问，免得进风控
const VIP_ATTEMPT_LIMIT = 3;

// 升级那一步失败后多久再补：签到已经到账，不必每首歌都去问一次
const UPGRADE_RETRY_MS = 10 * 60 * 1000;

const vipAttemptsOf = (cookie) => {
  const found = vipEntryOf(cookie);
  return found ? Number(found.entry.attempts || 0) : 0;
};

const bumpVipAttempts = (cookie) => {
  const found = vipEntryOf(cookie);
  if (!found) return;
  found.entry.attempts = Number(found.entry.attempts || 0) + 1;
  readVipLedger().accounts[found.account] = found.entry;
  writeVipLedger();
};

/**
 * 前端自己也会打 /youth/day/vip（provider 读账号时那一套），这条请求也由网关接管：
 * 两边各打一次上游、各写一次账本时，任何一边失败都会把另一边弄脏——最坏的情况是
 * 上游这次只回了个错误，账本却已经记成「今天领过」，当天再也补不上，整天退回 128。
 * 所以这里不转发，而是真的走一遍签到，等它走完再按真实结果回包：拿到权益才回
 * status 1，没拿到就回 status 0。返回 true 表示已经答完，调用方直接结束。
 */
const answerDailyVipClaim = async (req, res, pathname) => {
  if (!KUGOU_IS_LITE || !VIP_CLAIM_PATHS.has(pathname)) return false;
  if (!hasKugouSession(req.headers.cookie)) return false;

  // 两条路径各自的答案：领当天看 claim 那一格，升级看 upgrade 那一格。
  // 升级失败时不能回成功——前端会以为换到了概念版权益。
  const wantsUpgrade = pathname.endsWith('/upgrade');
  const outcome = await ensureDailyVip(req.headers.cookie, true);
  const gained = outcome === 'already-member'
    || (wantsUpgrade ? vipSlotClaimed(req.headers.cookie, 'upgrade') : vipSlotClaimed(req.headers.cookie, 'claim'));
  const body = JSON.stringify(gained
    ? { status: 1, error_code: 0, data: [], note: outcome }
    : { status: 0, error_code: -1, data: [], note: outcome });
  if (!res.headersSent) {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'X-Folia-Vip': gained ? 'claimed' : 'failed',
      'Cache-Control': 'no-store',
    });
  }
  res.end(body);
  return true;
};

// ---------------------------------------------------------------- 概念版取地址
//
// 标准版 /song/url 对付费曲目只回 60 秒试听（hash_offset + fail_process: pkg/buy）。
// 概念版登录态下多一条路：/song/auth 换票据，再 /song/url/auth 取 /tracker/v5/url。
// 这条路的权限跟着账号走：
//   · 领了当天「青年一日 VIP」的账号 → 320 / flac / hires 都能出；
//   · 没领或权益过期 → 至少还能出完整 128，而不是试听。
// 所以这里必须把前端要的 quality 原样透传，并且把上游真正给出的音质如实带回去；
// 早先写死 128 会让每天领到的 VIP 白领——前端按 standard 处理，320/无损永远用不上。

const LITE_AUDIO_TTL = 10 * 60 * 1000;
const liteAudioCache = new Map();
const liteAudioInflight = new Map();

/**
 * 权益变了就把「地址」这一层全部作废，两个缓存都要清：
 *   · liteAudioCache：概念版 auth 取到的地址（按 hash + 音质存）
 *   · responseCache：回落到上游 /song/url 时被通用缓存留下的那份，TTL 有 15 分钟。
 *     不清的话，刚领到 VIP 的那首歌还会接着播之前的 128，看起来像签到没生效。
 */
const invalidateAudioCaches = () => {
  liteAudioCache.clear();
  for (const key of Array.from(responseCache.keys())) {
    if (key.includes(' /song/url')) responseCache.delete(key);
  }
};

// 酷狗的音质代号与播放页排序；'high' 是 Hi-Res，比 flac 更高一档。
// 前端 qualityValue 只发 '128' / '320' / 'flac' / 'high' 四种，其余别名留给别处误传时兜底。
const LITE_QUALITY_RANK = { '128': 0, '320': 1, flac: 2, high: 3 };
const LITE_QUALITY_ALIAS = {
    '128': '128', standard: '128',
    '320': '320', ultra: '320',
    flac: 'flac', lossless: 'flac',
    high: 'high', hires: 'high', hi: 'high',
};

/** 前端传什么就理解成酷狗的代号；不认识的按标准音质处理。 */
const liteQualityOf = (raw) => LITE_QUALITY_ALIAS[String(raw || '').toLowerCase()] || '128';

const asksForSongUrl = (pathname) => pathname === '/song/url';

const hasKugouSession = (cookie) => {
  const map = parseCookieHeader(cookie);
  const token = map.get('token') || map.get('vip_token') || '';
  const userid = map.get('userid') || map.get('kugouid') || '';
  return Boolean(token && userid);
};

const firstPlayableUrl = (payload) => {
  if (!payload || typeof payload !== 'object') return '';
  if (Number(payload.errcode ?? payload.error_code ?? 0) !== 0) return '';
  const raw = payload.url ?? payload.play_url ?? payload.data?.url;
  const list = Array.isArray(raw) ? raw : [raw];
  for (const item of list) {
    const text = Array.isArray(item) ? item[0] : item;
    if (typeof text === 'string' && /^https?:\/\//i.test(text.trim())) return text.trim();
  }
  return '';
};

/**
 * 上游 /tracker/v5/url 真正给的是哪一档。
 *
 * 有的版本直接带 quality（'128' / '320' / 'flac' / 'high'），有的只给 bitrate 和 extName。
 * 前端靠这几个字段决定「这是标准音质还是无损」，猜错就会把 128 当 flac 播、或者把 flac 降级重取。
 * 判不出来就退回请求时那一档——至少不会凭空拔高。
 */
const liteAudioQualityOf = (payload, requested, url = '') => {
  const explicit = String(payload?.quality ?? payload?.data?.quality ?? '').toLowerCase();
  if (explicit in LITE_QUALITY_RANK) return explicit;

  // 文件名里写着真实档位：…_pi411_mx0_qu320_… 是 320kbps，_mx0_ 表示没有 Hi-Res。
  // 这是最硬的一条证据，比回包的 bitrate 字段可靠（概念版经常不给 bitrate）。
  const named = /_qu(\d+)_/i.exec(url);
  if (named) {
    const kbps = Number(named[1]);
    // 酷狗自己的档位号：128 / 320 / 1000 起是无损（FLAC），2000 上下是 Hi-Res。
    if (Number.isFinite(kbps) && kbps > 0) return kbps >= 1000 ? 'flac' : kbps >= 300 ? '320' : '128';
  }

  let bitrate = Number(payload?.bitrate ?? payload?.bitRate ?? payload?.data?.bitrate ?? 0);
  if (!Number.isFinite(bitrate) || bitrate <= 0) return requested;
  if (bitrate < 1000) bitrate *= 1000; // 有的回 kbps
  const ext = String(payload?.extName ?? payload?.extname ?? payload?.data?.extName ?? '').toLowerCase();
  const kbps = bitrate / 1000;

  // 有损容器永远不会是无损，无论码率数字多好看
  if (['ogg', 'mp3', 'aac', 'm4a', 'wma'].includes(ext)) return kbps <= 200 ? '128' : '320';
  if (kbps <= 200) return '128';
  if (kbps <= 500) return '320';
  return kbps > 1500 ? 'high' : 'flac';
};

/** 中间层要回给前端的音频应答：地址 + 上游真实音质 + 能让人自己算码率的数字。 */
const liteAudioAnswer = (payload, requested) => {
  const url = firstPlayableUrl(payload);
  if (!url) return null;
  const source = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
  const quality = liteAudioQualityOf(source, requested, url);
  const fileSize = Number(source?.fileSize ?? source?.file_size ?? 0);
  const timeLength = Number(source?.timeLength ?? source?.time_length ?? 0);
  const bitrate = Number(source?.bitrate ?? source?.bitRate ?? 0);
  return {
    url,
    quality,
    ...(fileSize > 0 ? { fileSize } : {}),
    ...(timeLength > 0 ? { timeLength } : {}),
    ...(bitrate > 0 ? { bitrate } : {}),
    ...(source?.extName || source?.extname ? { extName: source.extName || source.extname } : {}),
  };
};

const kugouUpstreamJson = (path, cookie, timeoutMs = 9000, options = {}) => new Promise((resolve) => {
  let settled = false;
  const done = (value) => {
    if (settled) return;
    settled = true;
    resolve(value);
  };
  const headers = { ...(options.headers || {}) };
  if (cookie) headers.cookie = cookie;
  if (options.body) headers['content-length'] = Buffer.byteLength(options.body);
  const request = http.request(
    { host: HOST, port: KUGOU_PORT, path, method: options.method || 'GET', headers, agent: API_AGENT },
    (answer) => {
      const chunks = [];
      let size = 0;
      answer.on('data', (chunk) => {
        size += chunk.length;
        if (size > 512 * 1024) return;
        chunks.push(chunk);
      });
      answer.on('end', () => {
        try {
          done(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          done(null);
        }
      });
      answer.on('error', () => done(null));
    },
  );
  request.setTimeout(timeoutMs, () => {
    request.destroy();
    done(null);
  });
  request.on('error', () => done(null));
  request.end(options.body || undefined);
});

/**
 * 取这个账号在这首歌上能拿到的音轨；拿不到返回 null。同一 hash 的并发请求合并成一次上游调用。
 *
 * 缓存只按 hash 存、不按音质存：同一个账号在同一时刻能拿到的上限是固定的，
 * 前端按 flac→320→128 逐档降级时，后两次直接命中第一档的结果，不用再打三次上游。
 * 代价是「刚领完 VIP」的十分钟内还会听到旧音质，所以领取成功会清掉这份缓存。
 */
const resolveLiteAudio = async (hash, albumId, albumAudioId, cookie, quality) => {
  // 缓存必须区分音质：只按 hash 存的话，用户把设置从标准调到高音质后，
  // 同一首歌会命中先前那份 128 的地址，界面看着像设置没生效。
  const key = `${hash}:${quality}`;
  const cached = liteAudioCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.answer;

  const inflight = liteAudioInflight.get(key);
  if (inflight) return inflight;

  // 分两步而不是直接用 /song/url/auth/merge：那个聚合接口在换票据失败时会往下走一步
  // 取 undefined.body，抛一个没被 catch 的 rejection。先确认票据拿到了，再取地址。
  const task = (async () => {
    // 带上 album / album_audio_id 更准，但搜索结果的这两个 id 不保证属于这个 hash：
    // 不匹配时 /song/auth 直接给空，整首歌就「未返回音频」了。带 id 失败再用纯 hash 问一次，
    // 这是「有的歌能放、有的歌不能」最常见的来源。
    const askAuth = async (withAlbum) => {
      const authQuery = new URLSearchParams({ hash });
      if (withAlbum && albumAudioId) authQuery.set('album_audio_id', albumAudioId);
      const authPayload = await kugouUpstreamJson(`/song/auth?${authQuery.toString()}`, cookie, 6000);
      const auth = authPayload?.data?.auth;
      const openTime = authPayload?.data?.open_time;
      if (!auth || openTime === undefined || openTime === null) return null;

      const urlQuery = new URLSearchParams({
        hash,
        auth: String(auth),
        open_time: String(openTime),
        // 关键：不传就是 128，领了 VIP 也只能听标准音质
        quality,
      });
      if (withAlbum && albumId) urlQuery.set('album_id', albumId);
      if (withAlbum && albumAudioId) urlQuery.set('album_audio_id', albumAudioId);
      const urlPayload = await kugouUpstreamJson(`/song/url/auth?${urlQuery.toString()}`, cookie, 6000);
      return liteAudioAnswer(urlPayload, quality);
    };

    let answer = await askAuth(true);
    if (!answer && albumAudioId) {
      answer = await askAuth(false);
      if (answer) log('lite audio: hash-only retry worked', hash.slice(0, 10));
    }
    if (answer) {
      liteAudioCache.set(key, { answer, expires: Date.now() + LITE_AUDIO_TTL });
      if (liteAudioCache.size > 200) liteAudioCache.delete(liteAudioCache.keys().next().value);
    }
    return answer;
  })();

  liteAudioInflight.set(key, task);
  try {
    return await task;
  } finally {
    liteAudioInflight.delete(key);
  }
};

// 概念版会员状态：老版直给 vip_type，新版把权益放在 busi_vip 列表里
const unionVipTypeOf = (payload) => {
  const data = payload?.data;
  if (!data || typeof data !== 'object') return 0;
  const direct = Number(data.vip_type ?? data.vipType ?? data.is_vip ?? 0);
  if (direct > 0) return direct;
  const list = Array.isArray(data.busi_vip) ? data.busi_vip : [];
  return list.some((entry) => Number(entry?.is_vip ?? entry?.vip_type ?? 0) > 0) ? 1 : 0;
};

const vipSuccessful = (payload) => (
  Number(payload?.errcode ?? payload?.error_code ?? 0) === 0
  && Number(payload?.status ?? payload?.data?.status ?? 1) === 1
);

const vipClaims = new Map(); // userid → Promise：同一账号并发取址只领一次
// 最近一次签到走到了哪一步，给 /__vip 看
let vipLastOutcome = null;
const noteVipOutcome = (account, action, detail = {}) => {
  // detail 里带着失败记录自己的时间戳（毫秒数），别拿它盖掉这里的 ISO 时间
  const { at: _at, ...rest } = detail;
  vipLastOutcome = {
    at: new Date().toISOString(),
    account: String(account || '').slice(0, 8),
    action,
    ...rest,
  };
};

// 概念版把「今天已经领过」当成一个正常结果回 131001（升级接口同样），不是错误。
// 不认这个码就会被当成失败、记一次重试，一天能被自己的重试打进风控。
const VIP_ALREADY_DONE = new Set([131001, 131002]);

/**
 * 失败要说得清楚：是连不上酷狗、酷狗明确拒绝、还是升级那一步没过。
 * 「签到失败」四个字对用户没有用——他要知道是网络、登录态还是今天真没名额。
 * 这里按账号记住最后一次失败的原因和上游错误码，/__signday 原样带回给界面。
 */
const vipFailures = new Map(); // account → { reason, code, at }
// 账本按 cookie 里的 userid 记，而 /__signday 的账号可能只来自 query：
// 两边对不上时至少还能拿到「刚刚那次失败」的 errcode，不至于只剩一句干巴巴的失败。
let vipLastFailure = null;
const noteVipFailure = (cookie, reason, code) => {
  const record = {
    reason,
    code: code === null || code === undefined || code === '' ? '' : String(code),
    at: Date.now(),
  };
  vipLastFailure = record;
  const account = vipAccountOf(cookie);
  if (account) vipFailures.set(account, record);
};
const vipFailureOf = (account) => {
  const known = account ? vipFailures.get(account) : undefined;
  if (known) return known;
  // 一分钟内的兜底：跨一次请求的并发里，账号来源可能不同，但失败是同一件事
  return vipLastFailure && Date.now() - vipLastFailure.at < 60 * 1000 ? vipLastFailure : undefined;
};
/** 只要这个账号自己的失败记录：节流判断不能借别人刚才那次失败。 */
const vipFailureExact = (account) => (account ? vipFailures.get(account) : undefined);

/**
 * 走一遍「查会员 → 领当天 → 升级」，和酷狗概念版 App 里点「签到」是同一条链：
 *   /youth/union/vip           看是不是已经有会员
 *   /youth/day/vip             领今天那 1 天畅听 VIP（source_id 90139）
 *   /youth/day/vip/upgrade     把这次签到换成概念版 VIP（更高音质）
 * 已经是会员就什么都不用做——领了也是 131001。
 * 返回结果字符串，调用方据此决定要不要记账（只有成功才记）。
 */
/** 把今天的签到换成概念版 VIP。失败不影响已经到手的那一天。返回是否真的升级成功。 */
const upgradeDailyVip = async (cookie, account) => {
  // userid 显式带上：库从 params.userid 取，缺了会退化成 0，升级直接失败。
  const query = new URLSearchParams({ ad_type: '1' });
  if (account) query.set('userid', account);
  const upgrade = await kugouUpstreamJson(`/youth/day/vip/upgrade?${query.toString()}`, cookie, 8000, { method: 'POST' });
  const upgradeCode = Number(upgrade?.errcode ?? upgrade?.error_code ?? 0);
  const ok = vipSuccessful(upgrade) || VIP_ALREADY_DONE.has(upgradeCode);
  if (!ok) {
    // upgrade 为 null：请求根本没到酷狗（超时/断网）；有包但不对：酷狗明确拒绝
    noteVipFailure(cookie, upgrade ? 'upgrade-refused' : 'upgrade-unreachable', upgrade ? upgradeCode : '');
    log('vip upgrade refused:', upgradeCode || null);
  }
  return ok;
};

const claimDailyVip = async (cookie) => {
  const union = await kugouUpstreamJson('/youth/union/vip', cookie, 6000);
  const unionCode = Number(union?.errcode ?? union?.error_code ?? 0);
  if (!union) {
    noteVipFailure(cookie, 'union-unreachable');
    log('vip union unreachable');
    return 'union-unreachable';
  }
  if (unionCode !== 0 || !union?.data) {
    noteVipFailure(cookie, 'union-refused', unionCode);
    log('vip union refused:', unionCode || null);
    return 'union-refused';
  }

  if (unionVipTypeOf(union) > 0) {
    log('vip: already a member, nothing to claim');
    return 'already-member';
  }

  const day = encodeURIComponent(beijingDay());
  const claim = await kugouUpstreamJson(`/youth/day/vip?receive_day=${day}`, cookie, 8000, { method: 'POST' });
  const claimCode = Number(claim?.errcode ?? claim?.error_code ?? 0);
  if (!claim) {
    noteVipFailure(cookie, 'claim-unreachable');
    log('vip claim unreachable');
    return 'claim-unreachable';
  }
  if (VIP_ALREADY_DONE.has(claimCode)) {
    log('vip: already signed today');
  } else if (!vipSuccessful(claim)) {
    noteVipFailure(cookie, 'claim-refused', claimCode || claim?.status || '');
    log('vip claim refused:', claimCode || claim?.status || null);
    return 'claim-refused';
  } else {
    log('vip: signed today, +1 day');
  }

  // 升级把这次签到换成概念版 VIP；失败不影响已经到手的那一天。
  const upgraded = await upgradeDailyVip(cookie, vipAccountOf(cookie));
  if (VIP_ALREADY_DONE.has(claimCode)) return 'already-signed';
  return upgraded ? 'signed' : 'signed-no-upgrade';
};

/**
 * 播放前保证今天有 VIP。一天只走一次流程，成不成都记账——失败了重试大概率还是失败，
 * 只会把账号问进风控。前端那条 /youth/day/vip 走同一本账，谁先到算谁领过。
 * 返回结果字符串：账本为什么是这个状态，界面可以照着说。
 *
 * force = 用户在提示里点了「重试」：绕过当天的次数上限，这是他明确要求的这一次。
 */
const ensureDailyVip = async (cookie, waitFully = false, force = false) => {
  if (!KUGOU_IS_LITE) return 'unsupported';
  if (!hasKugouSession(cookie)) return 'signed-out';

  const account = vipAccountOf(cookie);
  if (!account) return 'signed-out';

  const claimDone = vipSlotClaimed(cookie, 'claim');
  const upgradeDone = vipSlotClaimed(cookie, 'upgrade');
  if (claimDone && upgradeDone) return 'already-signed';
  // 账号本来就是会员：今天不用签，也不该说成「签到成功」
  if (!claimDone && vipSlotClaimed(cookie, 'member')) return 'already-member';

  // 签到已经到手、只差「换成概念版权益」：上一轮升级失败后先歇十分钟。
  // 不歇的话每播一首歌都要打一次升级接口，一整天能把账号问进风控。
  const lastFailure = vipFailureExact(account);
  if (claimDone && !upgradeDone && !force
    && lastFailure && lastFailure.reason.startsWith('upgrade-')
    && Date.now() - lastFailure.at < UPGRADE_RETRY_MS) {
    return 'signed-no-upgrade';
  }

  if (!force && vipAttemptsOf(cookie) >= VIP_ATTEMPT_LIMIT) return claimDone ? 'already-signed' : 'exhausted';

  // 领取要串三次上游（查会员 → 领 → 升级），慢网下三五秒。第一首歌不能为它干等：
  // 超过这个时间就先放行，让这首歌按现有权益播，领取在后台跑完再清缓存，下一首生效。
  // 用户主动问「今天签没签」时（/__signday）要等到底，不然答案还没写进账本就回了。
  const SETTLE_MS = 2500;
  const settle = (promise) => (waitFully ? promise : Promise.race([
    promise,
    new Promise((resolve) => setTimeout(resolve, SETTLE_MS).unref?.()),
  ]));

  const running = vipClaims.get(account);
  if (running) {
    // 等别的请求跑完，结果以账本为准（它可能是刚签上的，也可能是失败的）
    await settle(running);
    if (vipSlotClaimed(cookie, 'claim')) return 'already-signed';
    return vipFailureOf(account)?.reason || 'failed';
  }

  const task = (async () => {
    // 签过了但升级没成（上一次升级接口失败）：只补升级，不再去领一次
    const outcome = claimDone
      ? (await upgradeDailyVip(cookie, account) ? 'already-signed' : 'upgrade-failed')
      : await claimDailyVip(cookie);

    // 只有真正拿到权益才记账：失败也写「已领」的话，当天就再也补不上了。
    // 「本来就是会员」单独记一格，不写成签到——那是两件事，界面上不能混。
    if (outcome === 'signed' || outcome === 'already-signed') {
      markVipSlot(cookie, 'claim');
      markVipSlot(cookie, 'upgrade');
      // 权益变了，已经取到的地址（可能是非会员档）全部作废，下一首立即生效
      invalidateAudioCaches();
    } else if (outcome === 'signed-no-upgrade') {
      markVipSlot(cookie, 'claim');
      invalidateAudioCaches();
    } else if (outcome === 'already-member') {
      markVipSlot(cookie, 'member');
    } else {
      // 失败分两种：酷狗明确拒绝（拒绝本身就说明账号被问过了）才计一次；
      // 请求根本没送到（断网、上游超时）不该消耗次数——启动那一瞬间没网，
      // 三次机会全烧光，用户这一整天就再也没人替他签了。
      // 升级那一步也不计数：签到已经到手，升级是补的，不该反过来把领取次数用光。
      const failureReason = vipFailureOf(account)?.reason || outcome;
      const upgradeStep = failureReason.startsWith('upgrade-') || outcome === 'upgrade-failed';
      if (!upgradeStep && !failureReason.endsWith('-unreachable')) bumpVipAttempts(cookie);
    }
    // 只清 полностью成功的那些：「签到了但没升级」要留着升级那次失败，
    // 界面靠它说「权益没换到」，下一轮也靠它决定十分钟后再补。
    if (outcome === 'signed' || outcome === 'already-signed' || outcome === 'already-member') {
      const exact = vipFailures.get(account);
      if (exact) {
        if (vipLastFailure === exact) vipLastFailure = null;
        vipFailures.delete(account);
      }
    }
    log('vip ensured:', outcome, `${account.slice(0, 6)} attempts=${vipAttemptsOf(cookie)}`);
    noteVipOutcome(account, outcome, vipFailureOf(account) ? { ...vipFailureOf(account) } : {});
    return outcome;
  })().catch((error) => {
    log('vip ensure failed:', error && error.message ? error.message : error);
    return 'failed';
  }).finally(() => vipClaims.delete(account));

  vipClaims.set(account, task);
  const settled = await settle(task);
  // 超时先放行时 settled 是 undefined：账本还没写，如实说「还没定」
  return typeof settled === 'string' ? settled : 'pending';
};

/**
 * 前端打开 App 时问一句「今天签了没」。等流程真正走完再答，界面才好说
 * 「今日已签到」还是「签到成功，获得 1 天 VIP」。userid 由页面带上：浏览器侧的
 * cookie 不一定在，账本按 userid 记，有它就够判断。
 */
const answerDailySign = async (req, res, target) => {
  const account = target.searchParams.get('userid') || vipAccountOf(req.headers.cookie);
  const force = target.searchParams.get('force') === '1';
  const entryOf = () => (account ? readVipLedger().accounts[account] : undefined);
  const signedToday = () => entryOf()?.claim === beijingDay();
  const upgradedToday = () => entryOf()?.upgrade === beijingDay();
  const memberToday = () => entryOf()?.member === beijingDay();

  let action;
  // 失败要说清为什么：reason 是失败原因，code 是酷狗自己给的错误码（有就带上）
  let reason = '';
  let code = '';
  if (!KUGOU_IS_LITE) {
    action = 'unsupported';
  } else if (!account) {
    action = 'signed-out';
    reason = 'no-account';
  } else if (signedToday()) {
    // 签过了、但当天那次升级没成：这就是「签到成功、概念版权益没到」的状态，
    // 说成「今日已签到」会让用户以为音质应该已经是会员档，所以照实说。
    const lastFail = vipFailureExact(account);
    const upgradeStuck = !upgradedToday() && lastFail
      && lastFail.reason.startsWith('upgrade-')
      && Date.now() - lastFail.at < UPGRADE_RETRY_MS;
    if (upgradeStuck) {
      action = 'signed-partial';
      reason = 'upgrade-failed';
      code = lastFail.code || '';
    } else {
      action = 'already-signed';
    }
    // 升级还差一步就后台补一次，不拖住这次回答
    if (!upgradedToday() && hasKugouSession(req.headers.cookie)) {
      ensureDailyVip(req.headers.cookie, false, force).catch(() => {});
    }
  } else if (memberToday()) {
    action = 'member';
  } else if (hasKugouSession(req.headers.cookie)) {
    // 等「查会员 → 领当天 → 升级」真正走完再答；结果以账本为准
    const outcome = await ensureDailyVip(req.headers.cookie, true, force);
    if (outcome === 'signed') {
      action = 'signed';
    } else if (outcome === 'signed-no-upgrade') {
      // 那 1 天 VIP 到手了，但没换成概念版权益：分两句话说，不冒充全成功
      action = 'signed-partial';
      reason = 'upgrade-failed';
      code = vipFailureExact(account)?.code || '';
    } else if (outcome === 'already-signed') {
      action = 'already-signed';
    } else if (outcome === 'already-member') {
      action = 'member';
    } else if (outcome === 'upgrade-failed' || outcome === 'upgrade-refused' || outcome === 'upgrade-unreachable') {
      // 今天的 VIP 早就到手了，差的只是「换成概念版权益」这一步
      action = 'signed-partial';
      reason = 'upgrade-failed';
      code = vipFailureExact(account)?.code || vipFailureOf(account)?.code || '';
    } else if (signedToday()) {
      action = 'already-signed';
    } else {
      action = 'failed';
      // outcome 本身就是原因（union-refused / claim-refused / exhausted…）；
      // 只有并发等待那种含糊的 'failed' 才去翻最近的记录。错误码要跟原因对得上，
      // 否则会把上一个账号的 errcode 挂到这一次失败上。
      const failure = vipFailureOf(account);
      reason = outcome && outcome !== 'failed' ? outcome : (failure?.reason || 'failed');
      code = failure && failure.reason === reason ? (failure.code || '') : '';
    }
  } else {
    // 浏览器侧没带 cookie（token 不在 127.0.0.1 这个域上）：可能是网关刚在
    // 别的请求里签着，等它落地再答；等不到就如实说不知道，不编一个结果。
    const running = vipClaims.get(account);
    if (running) await running.catch(() => {});
    action = signedToday() ? 'already-signed' : memberToday() ? 'member' : 'unknown';
    if (action === 'unknown') reason = 'no-cookie';
  }

  const body = JSON.stringify({
    status: 1,
    signed: signedToday(),
    action,
    day: beijingDay(),
    ...(reason ? { reason } : {}),
    ...(code ? { code } : {}),
  });
  if (!res.headersSent) {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
  }
  res.end(body);
};

const tryLiteAuthAudio = async (req, res, targetPath) => {
  let parsed;
  try {
    parsed = new URL(targetPath, 'http://127.0.0.1');
  } catch {
    return false;
  }
  if (!asksForSongUrl(parsed.pathname)) return false;

  const hash = (parsed.searchParams.get('hash') || '').toLowerCase();
  if (!hash) return false;
  if (!hasKugouSession(req.headers.cookie)) return false;

  // 概念版的一天 VIP：今天还没走过就先领，领完这一首先按新权益取
  await ensureDailyVip(req.headers.cookie);

  const quality = liteQualityOf(parsed.searchParams.get('quality'));
  const answer = await resolveLiteAudio(
    hash,
    parsed.searchParams.get('album_id') || '',
    parsed.searchParams.get('album_audio_id') || '',
    req.headers.cookie,
    quality,
  );
  if (!answer) return false;

  // 账号权限不够时上游会自己降到 128：如实标回去，前端才不会把标准音质当无损播
  const actual = answer.quality || quality;
  log('lite audio:', hash.slice(0, 10), `q=${actual}`, answer.url.slice(0, 44));
  const body = JSON.stringify({
    status: 1,
    url: [answer.url],
    quality: actual,
    // 让前端的 actualKugouQuality 也能自己算：上游有这些数字时一起带上
    ...(answer.fileSize ? { fileSize: answer.fileSize } : {}),
    ...(answer.timeLength ? { timeLength: answer.timeLength } : {}),
    ...(answer.bitrate ? { bitrate: answer.bitrate } : {}),
    ...(answer.extName ? { extName: answer.extName } : {}),
    priv_status: 1,
    is_free_part: 0,
    lite_auth: 1,
  });
  if (!res.headersSent) {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'X-Folia-Lite': actual === quality ? 'auth' : 'auth-degraded',
      'Cache-Control': 'no-store',
    });
  }
  res.end(body);
  return true;
};

// ---------------------------------------------------------------- 反向代理

const proxyToKugou = async (req, res) => {
  const booted = await ensureProvider();
  const ok = booted && await waitReady(30000);
  if (!ok) {
    if (!res.headersSent) {
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({
      code: 503,
      msg: `service unavailable: kugou api did not start${PROVIDER.error ? ` (${PROVIDER.error})` : ''}`,
      provider: 'kugou',
    }));
    return;
  }

  mergeKugouCookies(req);
  const targetPath = req.url.slice('/api/kugou'.length) || '/';
  const targetUrl = new URL(targetPath, 'http://x');
  const pathname = targetUrl.pathname;

  // 打开 App 时问一句「今天签了没」：这是唯一会等签到跑完再答的入口
  if (pathname === '/__signday') {
    await answerDailySign(req, res, targetUrl);
    return;
  }

  // 前端那条 /youth/day/vip（读账号时自己会调）交给同一套流程，账号状态只有一个来源
  if (await answerDailyVipClaim(req, res, pathname)) return;

  // 一打开 App 就开始签：读账号 / 查会员是登录态刚就绪的信号。不等结果，也不影响
  // 这次响应；成不成都记在账本里，失败的话下一首取址还有机会再试。
  if (KUGOU_IS_LITE && LOGIN_READY_PATHS.has(pathname) && hasKugouSession(req.headers.cookie)) {
    ensureDailyVip(req.headers.cookie).catch(() => {});
  }

  // 概念版：登录态下先试 auth 接口取完整音轨，拿不到再走原来的 /song/url
  if (KUGOU_IS_LITE && req.method === 'GET' && (await tryLiteAuthAudio(req, res, targetPath))) return;

  const headers = { ...req.headers, host: `${HOST}:${KUGOU_PORT}` };
  delete headers.connection;

  const ttl = req.method === 'GET' ? cacheRuleFor(new URL(targetPath, 'http://x').pathname) : 0;
  const cacheKey = ttl ? cacheKeyOf(req, req.headers.cookie) : '';

  if (cacheKey) {
    const hit = cacheGet(cacheKey);
    if (hit) {
      res.writeHead(200, { ...hit.headers, 'X-Folia-Cache': 'hit' });
      res.end(hit.body);
      return;
    }
  }

  const upstream = http.request(
    { host: HOST, port: KUGOU_PORT, path: targetPath, method: req.method, headers, agent: API_AGENT },
    (answer) => {
      // 上游若自己带了 CORS 头，去掉；同源下它们只会互相打架
      const out = { ...answer.headers };
      delete out['access-control-allow-origin'];
      delete out['access-control-allow-credentials'];

      const status = answer.statusCode || 502;
      if (cacheKey && status === 200) {
        // 小响应才缓存（搜索结果、详情、地址）：攒够了再发，顺带存一份。
        // 超过 1MB 的（大歌单）立刻转成边收边发，不为它多占内存。
        const MAX_CACHE_BYTES = 1024 * 1024;
        const chunks = [];
        let size = 0;
        let streaming = false;

        answer.on('data', (chunk) => {
          if (streaming) {
            res.write(chunk);
            return;
          }
          size += chunk.length;
          chunks.push(chunk);
          if (size > MAX_CACHE_BYTES) {
            streaming = true;
            res.writeHead(status, out);
            chunks.forEach((part) => res.write(part));
            chunks.length = 0;
          }
        });

        answer.on('end', () => {
          if (streaming) {
            res.end();
            return;
          }
          const body = Buffer.concat(chunks);
          cacheSet(cacheKey, { body, headers: out, expires: Date.now() + ttl });
          res.writeHead(status, { ...out, 'X-Folia-Cache': 'miss' });
          res.end(body);
        });

        answer.on('error', () => res.destroy());
        return;
      }

      res.writeHead(status, out);
      answer.pipe(res);
    },
  );

  upstream.on('error', (error) => {
    log('proxy kugou failed:', error.message);
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ code: 502, msg: `service unavailable: ${error.message}`, provider: 'kugou' }));
  });

  req.pipe(upstream);
};

// ---------------------------------------------------------------- 子服务启动

const startKugou = async () => {
  const { startService } = require('kugoumusicapi/server');
  const previous = { PORT: process.env.PORT, HOST: process.env.HOST };
  process.env.PORT = String(KUGOU_PORT);
  process.env.HOST = HOST;
  try {
    await startService();
  } finally {
    if (previous.PORT === undefined) delete process.env.PORT; else process.env.PORT = previous.PORT;
    if (previous.HOST === undefined) delete process.env.HOST; else process.env.HOST = previous.HOST;
  }
};

const bootProvider = async () => {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    PROVIDER.attempts = attempt;
    PROVIDER.status = 'starting';
    try {
      await startKugou();
      PROVIDER.status = 'ready';
      PROVIDER.error = null;
      PROVIDER.readyAt = new Date().toISOString();
      log(`kugou api ready on ${KUGOU_PORT}`);
      return true;
    } catch (error) {
      PROVIDER.error = (error && error.message ? error.message : String(error)).split('\n')[0];
      log(`kugou api failed (attempt ${attempt}):`, PROVIDER.error);
      if (attempt < 2) await delay(1500);
    }
  }
  PROVIDER.status = 'failed';
  return false;
};

let booting = null;

/** 幂等启动：并发请求只会拉起一次；失败后允许下一个请求重试。 */
const ensureProvider = () => {
  if (PROVIDER.status === 'ready') return Promise.resolve(true);
  if (booting) return booting;
  booting = (async () => {
    const ok = await bootProvider();
    booting = null;
    // 设备凭证要趁启动后补上，否则前几个请求会撞风控
    if (ok && !kugouCookie) await registerKugouDevice();
    return ok;
  })();
  return booting;
};

// ---------------------------------------------------------------- 网关

const STATUS_PAYLOAD = () => ({
  ok: PROVIDER.status === 'ready',
  // Swift 壳按这个字段判断「可以进应用了」
  booting: PROVIDER.status === 'idle' || PROVIDER.status === 'starting',
  eager: ['kugou'],
  data: DATA,
  platform: KUGOU_PLATFORM,
  providers: {
    kugou: {
      status: PROVIDER.status,
      port: PROVIDER.port,
      attempts: PROVIDER.attempts,
      error: PROVIDER.error,
      readyAt: PROVIDER.readyAt,
      platform: KUGOU_PLATFORM,
    },
  },
});

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  if (url.startsWith('/__audio')) return proxyAudio(req, res);
  if (url.startsWith('/api/kugou/') || url === '/api/kugou') return proxyToKugou(req, res);
  if (url === '/__status' || url === '/__health') {
    const payload = STATUS_PAYLOAD();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(payload));
    return;
  }
  // 今天到底签没签、有没有排到升级：出问题时先看这里，不用在一堆播放日志里翻。
  if (url === '/__vip') {
    const payload = {
      platform: KUGOU_PLATFORM,
      day: beijingDay(),
      attemptsPerDay: VIP_ATTEMPT_LIMIT,
      accounts: readVipLedger().accounts,
      last: vipLastOutcome,
      failures: Object.fromEntries(vipFailures),
    };
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(payload));
    return;
  }
  return serveStatic(req, res);
});

// 本地回环上的长连接既省握手也少 fd
server.keepAliveTimeout = 15000;
server.headersTimeout = 20000;
server.maxRequestsPerSocket = 0;

server.on('error', (error) => log('gateway error:', error.message));

server.listen(PORT, HOST, async () => {
  log(`gateway listening on http://${HOST}:${PORT}`);
  log('data root:', JSON.stringify(DATA));
  const started = await ensureProvider();
  log('kugou ready:', started, JSON.stringify(STATUS_PAYLOAD().providers));
});

process.on('unhandledRejection', (reason) => log('unhandled rejection:', reason));
process.on('uncaughtException', (error) => log('uncaught exception:', error && error.stack ? error.stack : error));
