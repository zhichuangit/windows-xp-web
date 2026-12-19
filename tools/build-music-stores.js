#!/usr/bin/env node
// 把下载好的原始 MP3（默认 E:\music-store-originals\raw）按分类转码为 Opus/Ogg，
// 生成 6 个可独立发布到 GitHub Pages 的音乐仓（music-store-0001 ~ 0006）与主站注册表。
// 原始 MP3 始终保留在 --raw 目录，不会被删除或覆盖。
//
// 用法：
//   node tools/build-music-stores.js
//   node tools/build-music-stores.js --workers 8 --limit 10   # 先做小批量验证
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
function arg(name, fallback) {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
}
const flag = (name) => args.includes('--' + name);

const SONGS_FILE = path.resolve(arg('songs', 'E:\\music-store-originals\\songs.json'));
const WORK_DIR = path.resolve(arg('work', 'E:\\music-store-originals\\work-dl'));
const RAW_DIR = path.resolve(arg('raw', 'E:\\music-store-originals\\raw'));
const OUT_DIR = path.resolve(arg('out', 'E:\\music-stores'));
const FFMPEG = arg('ffmpeg', 'C:\\Program Files (x86)\\Digiarty\\Winxvideo AI\\ffmpeg.exe');
const FFPROBE = arg('ffprobe', 'C:\\Program Files (x86)\\Digiarty\\Winxvideo AI\\ffprobe.exe');
const WORKERS = Math.max(1, Number(arg('workers', '6')) || 6);
const LIMIT = Math.max(0, Number(arg('limit', '0')) || 0);
const FORCE = flag('force');
const REGISTRY_FILE = path.resolve(arg('registry', path.join(ROOT, 'public', 'music-stores.json')));
const BASE_PREFIX = arg('base-url', 'https://zhichuangit.github.io/').replace(/\/+$/, '') + '/';

const STORES = [
  { num: '0001', id: 'hk-male', name: '香港男声·经典金曲', group: '香港 · 男声', description: '港台怀旧经典 · 香港男歌手' },
  { num: '0002', id: 'hk-female', name: '香港女声·经典金曲', group: '香港 · 女声', description: '港台怀旧经典 · 香港女歌手' },
  { num: '0003', id: 'hk-group', name: '港乐组合·对唱金曲', group: '香港 · 组合 / 对唱', description: '港台怀旧经典 · 香港组合与对唱' },
  { num: '0004', id: 'tw-male', name: '宝岛男声·经典金曲', group: '台湾 · 男声', description: '港台怀旧经典 · 台湾男歌手' },
  { num: '0005', id: 'tw-female', name: '宝岛女声·经典金曲', group: '台湾 · 女声', description: '港台怀旧经典 · 台湾女歌手' },
  { num: '0006', id: 'tw-group', name: '宝岛组合·对唱金曲', group: '台湾 · 组合 / 对唱', description: '港台怀旧经典 · 台湾组合与对唱' },
];
const BY_CATEGORY = new Map(STORES.map((s) => [s.id, s]));

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function run(bin, argv, timeoutMs = 120000) {
  return new Promise((resolve) => {
    const child = spawn(bin, argv, { windowsHide: true });
    let out = '';
    let err = '';
    let timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, timeoutMs);
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { if (err.length < 4000) err += d.toString(); });
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, code: -1, out, err: String(e.message || e) }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, code, out, err }); });
  });
}
async function probeDuration(file) {
  const r = await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], 30000);
  const n = parseFloat(String(r.out || '').trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : 0;
}
async function transcode(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = dest + '.tmp.ogg';
  const argv = [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', src,
    '-vn', '-map_metadata', '-1',
    '-c:a', 'libopus', '-b:a', '20k', '-vbr', 'on', '-compression_level', '8', '-application', 'audio',
    '-ar', '48000', '-ac', '2',
    '-f', 'ogg', tmp,
  ];
  let r = await run(FFMPEG, argv, 180000);
  if (!r.ok || !fs.existsSync(tmp) || fs.statSync(tmp).size < 1024) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    r = await run(FFMPEG, argv, 180000);
  }
  if (!r.ok || !fs.existsSync(tmp) || fs.statSync(tmp).size < 1024) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    return { ok: false, reason: String(r.err || `ffmpeg exit ${r.code}`).split(/\r?\n/).filter(Boolean).pop() || '转码失败' };
  }
  fs.renameSync(tmp, dest);
  return { ok: true };
}

async function main() {
  if (!fs.existsSync(SONGS_FILE)) throw new Error(`找不到歌单清单：${SONGS_FILE}`);
  const songs = readJson(SONGS_FILE, []);
  const done = readJson(path.join(WORK_DIR, 'done.json'), {});
  const doneList = songs.filter((s) => s && done[String(Number(s.no))] && BY_CATEGORY.has(s.category));
  if (LIMIT) doneList.length = Math.min(doneList.length, LIMIT);
  console.log(`[store] 已下载 ${Object.keys(done).length} 首；待转码 ${doneList.length} 首；workers=${WORKERS}`);

  const buckets = new Map(STORES.map((s) => [s.id, []]));
  const skipped = [];
  let index = 0;
  let finished = 0;
  let failed = 0;
  let reused = 0;
  const t0 = Date.now();

  async function processSong(song) {
    const info = done[String(Number(song.no))];
    const store = BY_CATEGORY.get(song.category);
    const src = path.join(RAW_DIR, info.file || '');
    if (!info.file || !fs.existsSync(src)) {
      skipped.push({ no: song.no, title: song.title, reason: '原文件不存在' });
      return;
    }
    const id = String(Number(song.no)).padStart(5, '0');
    const rel = `audio/v1/${id}.ogg`;
    const dest = path.join(OUT_DIR, `music-store-${store.num}`, rel);
    const existed = fs.existsSync(dest) && fs.statSync(dest).size > 1024;
    if (!existed || FORCE) {
      const r = await transcode(src, dest);
      if (!r.ok) {
        failed += 1;
        skipped.push({ no: song.no, title: song.title, reason: r.reason || '转码失败' });
        console.log(`[store][FAIL #${id}] ${song.title}-${song.artist}: ${r.reason}`);
        return;
      }
    } else {
      reused += 1;
    }
    const size = fs.statSync(dest).size;
    const duration = (await probeDuration(dest)) || Number(song.duration) || 0;
    buckets.get(store.id).push({
      id, no: Number(song.no), title: song.title || '', artist: song.artist || '',
      album: song.album || '', duration, size, file: rel,
    });
  }

  async function workerLoop() {
    while (true) {
      const i = index++;
      if (i >= doneList.length) return;
      await processSong(doneList[i]);
      finished += 1;
      if (finished % 50 === 0 || finished === doneList.length) {
        const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(`[store] 进度 ${finished}/${doneList.length}（失败 ${failed}，复用 ${reused}，${elapsed}s）`);
      }
    }
  }
  await Promise.all(Array.from({ length: WORKERS }, () => workerLoop()));

  const registryStores = [];
  let totalTracks = 0;
  let totalBytes = 0;
  let totalDuration = 0;
  for (const store of STORES) {
    const tracks = buckets.get(store.id).sort((a, b) => a.no - b.no);
    const storeDir = path.join(OUT_DIR, `music-store-${store.num}`);
    fs.mkdirSync(storeDir, { recursive: true });
    const bytes = tracks.reduce((n, t) => n + t.size, 0);
    const duration = tracks.reduce((n, t) => n + t.duration, 0);
    const catalog = {
      version: 1,
      storeId: store.id,
      repo: `music-store-${store.num}`,
      name: store.name,
      group: store.group,
      description: store.description,
      format: 'ogg-opus',
      bitrate: '20k',
      trackCount: tracks.length,
      totalSize: bytes,
      totalDuration: Math.round(duration),
      updatedAt: new Date().toISOString(),
      tracks,
    };
    fs.writeFileSync(path.join(storeDir, 'catalog.json'), JSON.stringify(catalog));
    fs.writeFileSync(path.join(storeDir, '.nojekyll'), '');
    fs.writeFileSync(path.join(storeDir, 'index.html'), `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(store.name)} - 在线音乐仓</title>
<style>body{margin:0;background:#0f2740;color:#e8f2fa;font:16px/1.7 "Microsoft YaHei",sans-serif;display:grid;place-items:center;min-height:100vh}main{max-width:620px;padding:32px}a{color:#6ec8ff}</style></head>
<body><main><h1>${escHtml(store.name)}</h1>
<p>${escHtml(store.description)}</p>
<p>曲目：<b>${tracks.length}</b> 首 · 压缩音频：${(bytes / 1024 / 1024).toFixed(1)} MB · 格式：Ogg Opus 20 kbps</p>
<p>这是「千音爱听 / Windows XP Web」音乐窗调用的纯静态在线音乐仓，音频文件位于 <a href="catalog.json">catalog.json</a> 与 <code>audio/v1/</code>。</p>
<p><a href="../../windows-xp-web/">打开主站音乐窗</a></p></main></body></html>`);
    const baseUrl = `${BASE_PREFIX}music-store-${store.num}/`;
    registryStores.push({
      id: store.id, name: store.name, group: store.group, description: store.description,
      repo: `music-store-${store.num}`, trackCount: tracks.length,
      baseUrl, manifest: `${baseUrl}catalog.json`, enabled: true,
    });
    totalTracks += tracks.length;
    totalBytes += bytes;
    totalDuration += duration;
    console.log(`[store] music-store-${store.num} ${store.name}: ${tracks.length} 首，${(bytes / 1024 / 1024).toFixed(1)} MB`);
  }
  const registry = {
    version: 1,
    updatedAt: new Date().toISOString(),
    totalTracks,
    stores: registryStores,
  };
  fs.mkdirSync(path.dirname(REGISTRY_FILE), { recursive: true });
  fs.writeFileSync(REGISTRY_FILE, JSON.stringify(registry, null, 2) + '\n');
  const summary = {
    generatedAt: registry.updatedAt,
    totalTracks,
    totalBytes,
    totalDuration: Math.round(totalDuration),
    skipped,
    stores: registryStores.map((s) => ({ id: s.id, repo: s.repo, trackCount: s.trackCount })),
  };
  fs.writeFileSync(path.join(OUT_DIR, 'build-summary.json'), JSON.stringify(summary, null, 2));
  console.log(`[store] 完成：${totalTracks} 首，${(totalBytes / 1024 / 1024).toFixed(1)} MB，跳过/失败 ${skipped.length}，复用 ${reused}`);
  console.log(`[store] 注册表：${REGISTRY_FILE}`);
}

main().catch((err) => {
  console.error('[store] 构建失败：', err && err.stack ? err.stack : err);
  process.exit(1);
});