'use strict';
// 检查 <volume>/<progress> 的 vertical 声明与矩形朝向是否一致。
const fs = require('fs');
const path = require('path');
const { ZipArchive } = require('../server/lib/zip');
const ROOT = path.join(__dirname, '..', 'server', 'skins');

function decodeText(buf) {
  let s = buf.toString('utf8');
  if ((s.match(/\uFFFD/g) || []).length) { try { s = new TextDecoder('gbk').decode(buf); } catch {} }
  return s.replace(/^\uFEFF/, '');
}
function rect(v) {
  if (!v) return null;
  const n = String(v).replace(/,/g, ' ').trim().split(/\s+/).map(Number);
  if (n.length < 4 || n.some((x) => !Number.isFinite(x))) return null;
  let [l, t, r, b] = n;
  if (r < l) [l, r] = [r, l];
  if (b < t) [t, b] = [b, t];
  return { w: r - l, h: b - t };
}

const rows = [];
for (const pack of fs.readdirSync(ROOT).filter((n) => /\.skn$/i.test(n))) {
  let zip;
  try { zip = ZipArchive.open(path.join(ROOT, pack)); } catch { continue; }
  const b = zip.read('Skin.xml') || zip.read('skin.xml');
  if (!b) continue;
  const xml = decodeText(b);
  const re = /<(volume|progress)\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(xml))) {
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    const v = /vertical\s*=\s*["']([^"']*)["']/i.exec(attrs);
    const p = /position\s*=\s*["']([^"']*)["']/i.exec(attrs);
    const r = rect(p && p[1]);
    if (!v || !r) continue;
    const declared = !(v[1] === '0' || v[1].toLowerCase() === 'false');
    const inferred = r.h > r.w;
    if (declared !== inferred) rows.push(`${pack} <${tag}> vertical=${v[1]} rect=${r.w}x${r.h}`);
  }
}
console.log('声明与朝向不一致的滑杆：' + rows.length);
for (const r of rows) console.log('  ' + r);
