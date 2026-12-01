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

const ROOT = __dirname;
const WWW = process.env.FOLIA_WWW || path.join(ROOT, 'www');
const HOST = '127.0.0.1';
const PORT = Number(process.env.FOLIA_PORT || 8765);
const KUGOU_PORT = Number(process.env.FOLIA_KUGOU_PORT || 3100);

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
    target = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').searchParams.get('u') || '');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('bad url');
    return;
  }
  if (!/^https?:\/\//i.test(target)) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('unsupported url');
    return;
  }

  let aborted = false;
  res.on('close', () => { aborted = true; });

  const hop = (url, depth) => {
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
  providers: {
    kugou: {
      status: PROVIDER.status,
      port: PROVIDER.port,
      attempts: PROVIDER.attempts,
      error: PROVIDER.error,
      readyAt: PROVIDER.readyAt,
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
