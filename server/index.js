'use strict';
// windows-xp-web —— 皮肤服务端。
// 只做两件事：把 .skn 在内存里解析成「皮肤清单 JSON」，以及按需把素材转成 PNG 发出去。
// 不解压到磁盘、不依赖任何第三方包。
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const { SkinLibrary } = require('./lib/skin');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, '..', 'public');
const SKIN_DIR = process.env.QY_SKIN_DIR || path.join(ROOT, 'skins');
const MUSIC_DIR = process.env.QY_MUSIC_DIR || path.join(ROOT, 'music');
const PORT = Number(process.env.PORT || 5180);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.aac': 'audio/aac',
  '.opus': 'audio/ogg; codecs=opus',
  '.wma': 'audio/x-ms-wma',
  '.ape': 'audio/x-ape',
  '.lrc': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const AUDIO_EXT = new Set(['.mp3', '.flac', '.wav', '.ogg', '.oga', '.m4a', '.aac', '.opus', '.wma', '.ape', '.aiff', '.aif']);

const library = new SkinLibrary(SKIN_DIR);
let listCache = null;
// 皮肤清单要逐套开包读 XML，143 套约 1 秒；列表接口缓存到 rescan 为止。
function skinListCache() {
  if (!listCache) listCache = library.list();
  return listCache;
}

// 路径归一 + 越界判断：以前用 startsWith 前缀比较，
// 「…/music-evil」这种同前缀目录、以及 %2e%2e/ 编码穿越都能绕过。
function insideDir(baseDir, rel) {
  const base = path.resolve(baseDir);
  const target = path.resolve(base, '.' + path.sep + rel);
  if (target === base) return null;
  if (!target.startsWith(base + path.sep)) return null;
  return target;
}

function sendJSON(res, status, body, req) {
  const payload = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': payload.length,
    'Cache-Control': 'no-store',
  });
  // HEAD 只回头，不带体（以前会带体，某些代理会因此把连接挂住）
  if (req && req.method === 'HEAD') return res.end();
  res.end(payload);
}

function sendPNG(res, buffer, maxAge = 86400) {
  res.writeHead(200, {
    'Content-Type': 'image/png',
    'Content-Length': buffer.length,
    'Cache-Control': `public, max-age=${maxAge}`,
    'Access-Control-Allow-Origin': '*',
  });
  res.end(buffer);
}

function serveStatic(req, res, filePath, maxAge = 0) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) return sendJSON(res, 404, { error: 'not found' }, req);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      // 前端代码改完必须立刻生效（皮肤素材另有带版本号的缓存策略），这里直接不落缓存
      'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  });
}

// 音频流：支持 Range，拖动进度条时浏览器才不会重新下一整首。
function serveMedia(req, res, filePath) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) return sendJSON(res, 404, { error: 'not found' }, req);
    const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      let start = m && m[1] ? parseInt(m[1], 10) : 0;
      let end = m && m[2] ? parseInt(m[2], 10) : stat.size - 1;
      if (!m || Number.isNaN(start) || Number.isNaN(end) || start >= stat.size || end < start) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        return res.end();
      }
      end = Math.min(end, stat.size - 1);
      res.writeHead(206, {
        'Content-Type': type,
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=3600',
      });
      if (req.method === 'HEAD') return res.end();
      const stream = fs.createReadStream(filePath, { start, end });
      stream.on('error', () => res.destroy());
      stream.pipe(res);
      return;
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=3600',
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  });
}

// 曲库目录不大，但每个请求都同步 stat 一遍会随曲目数变慢；
// 用「目录 mtime + 条目数」做键，增删文件时自动失效。
let musicCache = { key: '', tracks: [] };

function listMusic() {
  if (!fs.existsSync(MUSIC_DIR)) return [];
  let dirStat;
  try {
    dirStat = fs.statSync(MUSIC_DIR);
  } catch {
    return [];
  }
  const entries = fs.readdirSync(MUSIC_DIR, { withFileTypes: true });
  const key = `${dirStat.mtimeMs}:${entries.length}`;
  if (musicCache.key === key) return musicCache.tracks;
  const tracks = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!AUDIO_EXT.has(ext)) continue;
    const stem = entry.name.slice(0, -ext.length);
    const full = path.join(MUSIC_DIR, entry.name);
    let stat;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    const lrcPath = path.join(MUSIC_DIR, stem + '.lrc');
    // 文件名约定为「歌名 - 歌手」：第一段是歌名，其余拼接为歌手。
    const parts = stem.split(/\s+-\s+/);
    tracks.push({
      name: entry.name,
      url: '/media/' + encodeURIComponent(entry.name),
      title: parts[0] || stem,
      artist: parts.length > 1 ? parts.slice(1).join(' - ') : '',
      size: stat.size,
      lrc: fs.existsSync(lrcPath) ? '/media/' + encodeURIComponent(stem + '.lrc') : null,
    });
  }
  tracks.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
  musicCache = { key, tracks };
  return tracks;
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  // 只读接口以前对任何方法都应答：DELETE /api/health 也会返回 200。
  // 这里统一收口，非 GET/HEAD/POST 直接 405。
  if (!['GET', 'HEAD', 'POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD, POST');
    return sendJSON(res, 405, { error: 'method not allowed' }, req);
  }
  // URL 解码放在 try 里：像 /%zz 这种畸形转义会让 decodeURIComponent 直接抛，
  // 以前它在 try 外面，异常逃出 async 回调 → 请求永远收不到响应。
  let pathname;
  try {
    pathname = decodeURIComponent(url.parse(req.url).pathname || '/');
  } catch {
    return sendJSON(res, 400, { error: 'bad request path' }, req);
  }
  try {
    // 这三个是纯读接口，POST 上来直接 405，别让它照样回一份数据
    if (req.method === 'POST' && ['/api/health', '/api/skins', '/api/music'].includes(pathname)) {
      res.setHeader('Allow', 'GET, HEAD');
      return sendJSON(res, 405, { error: 'method not allowed' }, req);
    }
    if (pathname === '/api/health') {
      return sendJSON(res, 200, { ok: true, skins: library.list().length, root: SKIN_DIR }, req);
    }

    if (pathname === '/api/skins') {
      return sendJSON(res, 200, { skins: skinListCache() }, req);
    }

    if (pathname === '/api/skins/rescan' && req.method === 'POST') {
      await readBody(req);
      library.scan();
      listCache = null;
      musicCache = { key: '', tracks: [] };
      return sendJSON(res, 200, { skins: skinListCache() }, req);
    }

    if (pathname === '/api/music') {
      return sendJSON(res, 200, { tracks: listMusic() }, req);
    }

    const skinMatch = /^\/api\/skins\/([^/]+)(?:\/(.*))?$/.exec(pathname);
    if (skinMatch) {
      const id = skinMatch[1];
      const rest = skinMatch[2] || '';
      const skin = library.get(id);
      if (!skin) return sendJSON(res, 404, { error: '皮肤不存在：' + id }, req);

      if (!rest) {
        try {
          return sendJSON(res, 200, skin.ensureLoaded(), req);
        } catch (err) {
          return sendJSON(res, 500, { error: '皮肤解析失败', detail: String(err && err.message) }, req);
        }
      }

      if (rest === 'preview') {
        try {
          skin.ensureLoaded();
          const png = skin.previewPNG();
          if (!png) return sendJSON(res, 404, { error: '没有预览图' }, req);
          return sendPNG(res, png, 3600);
        } catch (err) {
          return sendJSON(res, 500, { error: String(err && err.message) }, req);
        }
      }

      if (rest === 'reload' && req.method === 'POST') {
        skin.clearCache();
        skin.manifest = null;
        try {
          return sendJSON(res, 200, skin.ensureLoaded(), req);
        } catch (err) {
          return sendJSON(res, 500, { error: String(err && err.message) }, req);
        }
      }

      const assetMatch = /^asset\/(.+)$/.exec(rest);
      if (assetMatch) {
        const name = assetMatch[1];
        try {
          const png = skin.assetPNG(name);
          if (!png) return sendJSON(res, 404, { error: '素材不存在：' + name }, req);
          return sendPNG(res, png);
        } catch (err) {
          return sendJSON(res, 500, { error: String(err && err.message) }, req);
        }
      }
      return sendJSON(res, 404, { error: '未知接口' }, req);
    }

    if (pathname.startsWith('/media/')) {
      const rel = pathname.slice('/media/'.length);
      const target = insideDir(MUSIC_DIR, rel);
      if (!target) return sendJSON(res, 403, { error: 'forbidden' }, req);
      return serveMedia(req, res, target);
    }

    // 静态页面
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const filePath = insideDir(PUBLIC_DIR, rel);
    if (!filePath) return sendJSON(res, 403, { error: 'forbidden' }, req);
    return serveStatic(req, res, filePath);
  } catch (err) {
    console.error('[server]', err);
    return sendJSON(res, 500, { error: String(err && err.message) }, req);
  }
});

// 端口被占时给一句人话，而不是抛一串 EADDRINUSE 堆栈
server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用：先关掉另一个 node server/index.js，或换 PORT=5181 启动`);
    process.exit(1);
  }
  console.error('[server]', err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('windows-xp-web 皮肤服务已启动');
  console.log(`  地址：http://localhost:${PORT}`);
  console.log(`  皮肤目录：${SKIN_DIR}`);
  console.log(`  音乐目录：${MUSIC_DIR}`);
  console.log(`  已索引皮肤：${library.list().length} 套`);
});
