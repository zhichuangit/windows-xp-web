'use strict';
// 纯静态部署的构建脚本：只做文件复制和文件名扫描，不解析任何皮肤包、不依赖任何后端。
// 名称/作者/尺寸等元数据由浏览器打开皮肤或浏览皮肤菜单时按需从 .skn 里读取。
//
//   node tools/build-static.js
//
// 源目录可用环境变量覆盖（未设置时默认读取仓库根目录下的对应目录）：
//   QY_SKIN_DIR   skins/
//   QY_MUSIC_DIR  music/
//   QY_OUT_DIR    默认 public
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = process.env.QY_OUT_DIR || path.join(ROOT, 'public');
const AUDIO_EXT = new Set(['.mp3', '.flac', '.wav', '.ogg', '.oga', '.m4a', '.aac', '.opus', '.wma', '.ape', '.aiff', '.aif']);

function pickSource(envName, folder) {
  const fromEnv = process.env[envName];
  if (fromEnv) return path.resolve(fromEnv);
  return path.join(ROOT, folder);
}

const SKIN_DIR = pickSource('QY_SKIN_DIR', 'skins');
const MUSIC_DIR = pickSource('QY_MUSIC_DIR', 'music');
const ONLINE_DIR = pickSource('QY_ONLINE_DIR', 'online-music');

function cleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function skinIdOf(base, used) {
  const baseId = base.replace(/[^\w\u4e00-\u9fa5.\- ]+/g, '_');
  let id = baseId;
  let n = 2;
  while (used.has(id)) id = baseId + '-' + (n++);
  used.add(id);
  return id;
}

function buildSkins() {
  if (!fs.existsSync(SKIN_DIR)) {
    throw new Error(`找不到皮肤目录：${SKIN_DIR}（请把 .skn 放进 skins/，或用 QY_SKIN_DIR 指定）`);
  }
  const outDir = path.join(OUT_DIR, 'skins');
  cleanDir(outDir);

  const files = fs.readdirSync(SKIN_DIR).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
  const used = new Set();
  const skins = [];
  let copied = 0;
  for (const name of files) {
    // .skn 原样复制；随包的外置清单（xxx.skn.xml / manifest.xml）也原样复制，由前端按需读取。
    if (/\.skn$/i.test(name) || /\.xml$/i.test(name)) {
      fs.copyFileSync(path.join(SKIN_DIR, name), path.join(outDir, name));
      copied++;
    }
    if (!/\.skn$/i.test(name)) continue;
    const base = name.slice(0, -4);
    skins.push({
      id: skinIdOf(base, used),
      file: base,
      skn: `skins/${encodeURIComponent(base)}.skn`,
    });
  }
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify({ version: 4, skins }));
  console.log(`[static] 皮肤：${skins.length} 套（复制 ${copied} 个文件，索引仅含文件名）`);
}

function buildMusic() {
  const outDir = path.join(OUT_DIR, 'music');
  cleanDir(outDir);
  const tracks = [];
  if (fs.existsSync(MUSIC_DIR)) {
    const entries = fs.readdirSync(MUSIC_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!AUDIO_EXT.has(ext)) continue;
      const full = path.join(MUSIC_DIR, entry.name);
      let stat;
      try { stat = fs.statSync(full); } catch { continue; }
      const stem = entry.name.slice(0, -ext.length);
      const lrcName = stem + '.lrc';
      const hasLrc = fs.existsSync(path.join(MUSIC_DIR, lrcName));
      const parts = stem.split(/\s+-\s+/);
      fs.copyFileSync(full, path.join(outDir, entry.name));
      if (hasLrc) fs.copyFileSync(path.join(MUSIC_DIR, lrcName), path.join(outDir, lrcName));
      tracks.push({
        name: entry.name,
        url: `music/${encodeURIComponent(entry.name)}`,
        title: parts[0] || stem,
        artist: parts.length > 1 ? parts.slice(1).join(' - ') : '',
        size: stat.size,
        lrc: hasLrc ? `music/${encodeURIComponent(lrcName)}` : null,
      });
    }
  }
  tracks.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify({ tracks }));
  console.log(`[static] 曲库：${tracks.length} 首`);
}

function buildOnlineMusic() {
  const outDir = path.join(OUT_DIR, 'online-music');
  cleanDir(outDir);
  const indexPath = path.join(ONLINE_DIR, 'index.json');
  if (!fs.existsSync(indexPath)) {
    console.log('[static] 在线音乐：未找到 online-music/index.json，跳过（先运行 node tools/import-online-music.js）');
    return;
  }
  let catalog;
  try { catalog = JSON.parse(fs.readFileSync(indexPath, 'utf8')); } catch { catalog = {}; }
  // 在线曲库已经由导入脚本转码完成，这里原样复制音频与歌单索引，不再重新压缩。
  fs.cpSync(ONLINE_DIR, outDir, { recursive: true });
  console.log(`[static] 在线音乐：${catalog.trackCount || 0} 首，${(catalog.playlists || []).length} 个歌单`);
}

buildSkins();
buildMusic();
buildOnlineMusic();
// GitHub Pages 默认会跑 Jekyll，禁止它处理静态站点（避免忽略下划线开头的文件/目录）
fs.writeFileSync(path.join(OUT_DIR, '.nojekyll'), '');
console.log(`[static] 完成，静态站点目录：${OUT_DIR}`);