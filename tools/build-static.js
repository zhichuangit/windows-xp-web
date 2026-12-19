'use strict';
// 纯静态部署的构建脚本：把 .skn 皮肤包、预览图和曲库复制到 public/ 下，并生成静态索引。
// 只在本地/CI 构建时运行一次，部署产物（public/）不需要任何 Node 常驻服务。
//
//   node tools/build-static.js
//
// 源目录可用环境变量覆盖：
//   QY_SKIN_DIR   默认 server/skins
//   QY_MUSIC_DIR  默认 server/music
//   QY_OUT_DIR    默认 public
const fs = require('fs');
const path = require('path');
const { SkinLibrary } = require('../server/lib/skin');

const ROOT = path.join(__dirname, '..');
const SKIN_DIR = process.env.QY_SKIN_DIR || path.join(ROOT, 'server', 'skins');
const MUSIC_DIR = process.env.QY_MUSIC_DIR || path.join(ROOT, 'server', 'music');
const OUT_DIR = process.env.QY_OUT_DIR || path.join(ROOT, 'public');

const AUDIO_EXT = new Set(['.mp3', '.flac', '.wav', '.ogg', '.oga', '.m4a', '.aac', '.opus', '.wma', '.ape', '.aiff', '.aif']);
const PREVIEW_VERSION = 3;

function cleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function buildSkins() {
  if (!fs.existsSync(SKIN_DIR)) {
    throw new Error(`找不到皮肤目录：${SKIN_DIR}（可用 QY_SKIN_DIR 指定）`);
  }
  const outDir = path.join(OUT_DIR, 'skins');
  const previewDir = path.join(outDir, 'previews');
  cleanDir(outDir);
  fs.mkdirSync(previewDir, { recursive: true });

  // 1) 原样复制 .skn 与随包的外置清单（xxx.skn.xml / manifest.xml）
  const files = fs.readdirSync(SKIN_DIR);
  let copied = 0;
  for (const name of files) {
    if (/\.skn$/i.test(name) || /\.xml$/i.test(name)) {
      fs.copyFileSync(path.join(SKIN_DIR, name), path.join(outDir, name));
      copied++;
    }
  }

  // 2) 用现有的 Node 解析器生成列表元数据与干净预览图（构建期一次性完成）
  const library = new SkinLibrary(SKIN_DIR);
  const skins = [];
  for (const item of library.list()) {
    const skin = library.get(item.id);
    const base = skin ? skin.base : item.file;
    const previewFile = item.id + '.png';
    const previewName = encodeURIComponent(previewFile);
    let preview = '';
    try {
      const png = skin && item.ok ? skin.previewPNG() : null;
      if (png) {
        fs.writeFileSync(path.join(previewDir, previewFile), png);
        preview = `skins/previews/${previewName}?v=${PREVIEW_VERSION}`;
      }
    } catch { preview = ''; }
    skins.push({
      id: item.id,
      file: base,
      name: item.name,
      author: item.author || '',
      width: item.width || 0,
      height: item.height || 0,
      ok: !!item.ok,
      skn: `skins/${encodeURIComponent(base)}.skn`,
      preview,
    });
  }
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify({ version: PREVIEW_VERSION, skins }));
  console.log(`[static] 皮肤：${skins.length} 套（复制 ${copied} 个文件，预览 ${skins.filter((s) => s.preview).length} 张）`);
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

buildSkins();
buildMusic();
console.log(`[static] 完成，静态站点目录：${OUT_DIR}`);