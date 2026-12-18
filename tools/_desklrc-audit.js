'use strict';
// 盘点 33 套带 <desklrc_bar> 的皮肤：这节到底有哪些属性/子节点，图片多大，缺哪个按钮。
const fs = require('fs');
const path = require('path');
const { ZipArchive } = require('../server/lib/zip');

const dir = path.join(__dirname, '..', 'server', 'skins');
const files = fs.readdirSync(dir).filter((f) => /\.skn$/i.test(f));

const attrs = new Map();
const kids = new Map();
const kidValues = new Map();
const sizes = new Map();
const missing = new Map();
const samples = [];

const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);

function imgSize(z, name) {
  // 只读 BMP 头拿宽高，避免依赖解码器
  const b = z.read(name);
  if (!b || b.length < 26) return null;
  if (b[0] === 0x42 && b[1] === 0x4d) {
    return { w: b.readInt32LE(18), h: b.readInt32LE(22) };
  }
  if (b[0] === 0x89 && b[1] === 0x50) {
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  }
  return null;
}

for (const f of files) {
  const z = ZipArchive.open(path.join(dir, f));
  const buf = z.read('Skin.xml') || z.read('skin.xml');
  const txt = buf ? buf.toString('utf8') : '';
  const m = /<desklrc_bar([\s\S]*?)>([\s\S]*?)<\/desklrc_bar>/i.exec(txt);
  if (!m) continue;
  const head = m[1];
  const body = m[2];
  for (const a of head.matchAll(/([a-z_0-9]+)\s*=\s*"([^"]*)"/gi)) {
    bump(attrs, a[1].toLowerCase());
    if (a[1].toLowerCase() === 'image') {
      const s = imgSize(z, a[2]);
      if (s) bump(sizes, s.w + 'x' + s.h);
    }
    if (!kidValues.has(a[1].toLowerCase())) kidValues.set(a[1].toLowerCase(), new Map());
    kidValues.get(a[1].toLowerCase()).set(a[2], (kidValues.get(a[1].toLowerCase()).get(a[2]) || 0) + 1);
  }
  const names = new Set();
  for (const c of body.matchAll(/<([a-z_0-9]+)/gi)) { bump(kids, c[1].toLowerCase()); names.add(c[1].toLowerCase()); }
  for (const need of ['play', 'prev', 'next', 'lock', 'close']) {
    if (!names.has(need)) missing.set(f + ':' + need, 1);
  }
  if (samples.length < 3) samples.push({ f, head: head.replace(/\s+/g, ' ').slice(0, 200), kids: [...names] });
}

console.log('带 desklrc_bar 的皮肤数', [...sizes.values()].reduce((a, b) => a + b, 0));
console.log('\ndesklrc_bar 属性', [...attrs.entries()].sort((a, b) => b[1] - a[1]));
console.log('\nbar 图片尺寸分布', [...sizes.entries()].sort((a, b) => b[1] - a[1]));
console.log('\n子节点频次', [...kids.entries()].sort((a, b) => b[1] - a[1]));
console.log('\n缺按钮的组合', [...missing.keys()].slice(0, 20));
console.log('\n样例', JSON.stringify(samples, null, 2));
