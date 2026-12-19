'use strict';
// 把 H:\2000首歌 里的华语歌曲压缩迁移为「音乐窗」在线曲库。
// 只保留三个华语区块（1-660 / 861-1140 / 1341-1600）里歌名含中文的曲目，
// 转成 48kHz 双声道 Opus（.ogg，20kbps VBR），并生成歌单索引 online-music/index.json。
//
//   node tools/import-online-music.js [--force]
//
// 可用环境变量：
//   QY_ONLINE_SRC   源歌曲目录，默认 H:\2000首歌
//   QY_ONLINE_OUT   输出目录，默认仓库根目录下的 online-music
//   FFMPEG_BIN      ffmpeg 路径，默认 Winxvideo AI 自带版本
//   FFPROBE_BIN     ffprobe 路径
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SRC_DIR = process.env.QY_ONLINE_SRC || 'H:\\2000首歌';
const OUT_DIR = process.env.QY_ONLINE_OUT || path.join(ROOT, 'online-music');
const AUDIO_DIR = path.join(OUT_DIR, 'audio');
const FFMPEG = process.env.FFMPEG_BIN || 'C:\\Program Files (x86)\\Digiarty\\Winxvideo AI\\ffmpeg.exe';
const FFPROBE = process.env.FFPROBE_BIN || path.join(path.dirname(FFMPEG), 'ffprobe.exe');
const FORCE = process.argv.includes('--force');
const BITRATE = '20k';
const CJK_RE = /[\u4e00-\u9fff]/;
const CONCURRENCY = Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2) || 4));

function inChineseBlock(id) {
  return id <= 660 || (id >= 861 && id <= 1140) || (id >= 1341 && id <= 1600);
}

function parseName(name) {
  const m = String(name).match(/^(\d{4})_(.+)_([^_]+)\.mp3$/i);
  if (!m) return null;
  return { id: m[1], title: m[2].trim(), artist: m[3].trim() };
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.on('data', (buf) => { out += buf.toString(); });
    child.stderr.on('data', (buf) => { err += buf.toString(); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(`${path.basename(cmd)} exit ${code}: ${err.slice(-400)}`));
    });
  });
}

async function probeDuration(file) {
  const out = await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  const n = parseFloat(String(out).trim());
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function buildPlaylists(tracks) {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const idsIn = (lo, hi) => tracks.filter((t) => {
    const n = Number(t.id);
    return n >= lo && n <= hi;
  }).map((t) => t.id);
  const playlists = [];
  playlists.push({
    id: 'all', name: '全部歌曲', group: '在线曲库',
    desc: `华语在线曲库 · 共 ${tracks.length} 首`,
    trackIds: tracks.map((t) => t.id),
  });
  playlists.push({
    id: 'classic', name: '华语经典老歌', group: '主题歌单',
    desc: '黄金年代：张学友、张国荣、Beyond、王菲、邓丽君……',
    trackIds: idsIn(1, 660),
  });
  playlists.push({
    id: 'millennium', name: '千禧流行金曲', group: '主题歌单',
    desc: '2000 年代华语流行：周杰伦、林俊杰、S.H.E、梁静茹、五月天……',
    trackIds: idsIn(861, 1140),
  });
  playlists.push({
    id: 'newera', name: '华语新声十年', group: '主题歌单',
    desc: '2010 年代以来的华语热门与独立新声。',
    trackIds: idsIn(1341, 1600),
  });
  const counts = new Map();
  for (const t of tracks) counts.set(t.artist, (counts.get(t.artist) || 0) + 1);
  let seq = 0;
  const artists = [...counts.entries()].filter(([, n]) => n >= 10)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hans-CN'));
  for (const [artist, n] of artists) {
    seq += 1;
    playlists.push({
      id: `artist-${seq}`, name: artist, group: '歌手歌单',
      desc: `${artist} · ${n} 首`,
      trackIds: tracks.filter((t) => t.artist === artist).map((t) => t.id),
    });
  }
  // 过滤掉空歌单（理论上不会有）
  return playlists.filter((p) => p.trackIds.every((id) => byId.has(id)) && p.trackIds.length > 0)
    .map((p) => ({ ...p, count: p.trackIds.length }));
}

async function main() {
  if (!fs.existsSync(SRC_DIR)) throw new Error(`找不到源歌曲目录：${SRC_DIR}`);
  if (!fs.existsSync(FFMPEG)) throw new Error(`找不到 ffmpeg：${FFMPEG}`);
  if (!fs.existsSync(FFPROBE)) throw new Error(`找不到 ffprobe：${FFPROBE}`);
  fs.mkdirSync(AUDIO_DIR, { recursive: true });

  const files = fs.readdirSync(SRC_DIR).filter((f) => /\.mp3$/i.test(f)).sort();
  const selected = [];
  let skippedEnglish = 0;
  for (const file of files) {
    const info = parseName(file);
    if (!info) continue;
    const idNum = Number(info.id);
    if (!inChineseBlock(idNum) || !CJK_RE.test(info.title)) { skippedEnglish += 1; continue; }
    selected.push({ ...info, src: path.join(SRC_DIR, file) });
  }
  console.log(`[online] 源 ${files.length} 首，选中中文歌曲 ${selected.length} 首，跳过 ${skippedEnglish} 首`);

  let next = 0;
  let done = 0;
  const total = selected.length;
  const tracks = new Array(total);
  const started = Date.now();
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= total) return;
      const it = selected[i];
      const out = path.join(AUDIO_DIR, `${it.id}.ogg`);
      try {
        let st = fs.existsSync(out) ? fs.statSync(out) : null;
        if (FORCE || !st || st.size < 5000) {
          const tmp = out + '.part.ogg';
          await run(FFMPEG, [
            '-y', '-hide_banner', '-loglevel', 'error', '-i', it.src,
            '-vn', '-map_metadata', '-1', '-ac', '2', '-ar', '48000',
            '-c:a', 'libopus', '-b:a', BITRATE, '-vbr', 'on',
            '-compression_level', '8', '-application', 'audio', '-f', 'ogg', tmp,
          ]);
          if (fs.existsSync(out)) fs.unlinkSync(out);
          fs.renameSync(tmp, out);
          st = fs.statSync(out);
        }
        const duration = await probeDuration(out);
        tracks[i] = {
          id: it.id, title: it.title, artist: it.artist,
          file: `${it.id}.ogg`, duration: Math.round(duration * 10) / 10, size: st.size,
        };
        done += 1;
        if (done % 50 === 0 || done === total) {
          const sec = Math.round((Date.now() - started) / 1000);
          console.log(`[online] 转码 ${done}/${total}（${sec}s）`);
        }
      } catch (err) {
        console.error(`[online] 失败 ${it.id}_${it.title}_${it.artist}: ${err.message}`);
        throw err;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, total) }, () => worker()));
  tracks.sort((a, b) => Number(a.id) - Number(b.id));
  const playlists = buildPlaylists(tracks);
  const totalDuration = tracks.reduce((s, t) => s + (t.duration || 0), 0);
  const totalSize = tracks.reduce((s, t) => s + (t.size || 0), 0);
  const catalog = {
    version: 1,
    format: 'ogg-opus',
    bitrate: BITRATE,
    trackCount: tracks.length,
    totalDuration: Math.round(totalDuration),
    totalSize,
    tracks,
    playlists,
  };
  fs.writeFileSync(path.join(OUT_DIR, 'index.json'), JSON.stringify(catalog));
  console.log(`[online] 完成：${tracks.length} 首，${playlists.length} 个歌单，${(totalSize / 1024 / 1024).toFixed(1)} MB，总时长 ${(totalDuration / 3600).toFixed(1)} 小时`);
}

main().catch((err) => { console.error(err); process.exit(1); });