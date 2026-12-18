'use strict';
// <scrollbar bar_image/thumb_image/buttons_image> 声明的素材名 vs 客户端写死查找的
// scrollbar_bar / scrollbar_thumb / scrollbar_button 词干。
const fs = require('fs');
const path = require('path');
const { ZipArchive } = require('../server/lib/zip');
const ROOT = path.join(__dirname, '..', 'server', 'skins');
function dec(b) {
  let s = b.toString('utf8');
  if ((s.match(/\uFFFD/g) || []).length) { try { s = new TextDecoder('gbk').decode(b); } catch {} }
  return s.replace(/^\uFEFF/, '');
}
let total = 0, mismatch = 0;
const samples = [];
for (const pack of fs.readdirSync(ROOT).filter((n) => /\.skn$/i.test(n))) {
  let zip; try { zip = ZipArchive.open(path.join(ROOT, pack)); } catch { continue; }
  const b = zip.read('Skin.xml') || zip.read('skin.xml');
  if (!b) continue;
  const xml = dec(b);
  const m = /<scrollbar\b([^>]*)>/i.exec(xml);
  if (!m) continue;
  total++;
  const attrs = m[1];
  const get = (k) => { const r = new RegExp(k + '\\s*=\\s*["\']([^"\']*)["\']', 'i').exec(attrs); return r ? r[1].trim() : ''; };
  const bar = get('bar_image'), thumb = get('thumb_image'), btn = get('buttons_image');
  const stem = (f) => f.replace(/\.[^.]+$/, '').toLowerCase();
  const ok = [['bar_image', bar, 'scrollbar_bar'], ['thumb_image', thumb, 'scrollbar_thumb'], ['buttons_image', btn, 'scrollbar_button']]
    .every(([, v, want]) => !v || stem(v) === want);
  if (!ok) {
    mismatch++;
    if (samples.length < 12) samples.push(`${pack}: bar=${bar || '-'} thumb=${thumb || '-'} buttons=${btn || '-'}`);
  }
}
console.log(`声明 <scrollbar> 的皮肤 ${total} 套，其中素材名与写死词干不一致 ${mismatch} 套`);
for (const s of samples) console.log('  ' + s);
