'use strict';
// 皮肤 XML 结构盘点：看看 143 套皮肤到底给歌词窗/迷你条/桌面歌词留了什么配置。
const fs = require('fs');
const path = require('path');
const { ZipArchive } = require('../server/lib/zip');

const dir = path.join(__dirname, '..', 'server', 'skins');
const files = fs.readdirSync(dir).filter((f) => /\.skn$/i.test(f));

const attrCount = new Map();
const childCount = new Map();
const attrValues = new Map();
let deskHits = [];
let deskrcButtons = 0;
let lyricWindow = 0;
let miniWindow = 0;
let lyricXml = 0;
const colorKeys = new Map();

const bump = (map, k) => map.set(k, (map.get(k) || 0) + 1);
const note = (key, value) => {
  if (!attrValues.has(key)) attrValues.set(key, new Map());
  const m = attrValues.get(key);
  m.set(value, (m.get(value) || 0) + 1);
};

for (const f of files) {
  const z = ZipArchive.open(path.join(dir, f));
  const buf = z.read('Skin.xml') || z.read('skin.xml');
  const txt = buf ? buf.toString('utf8') : '';
  if (/desk/i.test(txt)) deskHits.push(f);
  if (/desklrc/i.test(txt)) deskrcButtons++;
  if (z.has('Lyric.xml')) lyricXml++;
  const m = /<lyric_window([\s\S]*?)>([\s\S]*?)<\/lyric_window>/i.exec(txt);
  if (m) {
    lyricWindow++;
    const head = m[1];
    for (const a of head.matchAll(/([a-z_0-9]+)\s*=\s*"([^"]*)"/gi)) {
      const k = a[1].toLowerCase();
      bump(attrCount, k);
      if (k !== 'image' && k !== 'position') note(k, a[2]);
    }
    for (const c of m[2].matchAll(/<([a-z_0-9]+)/gi)) bump(childCount, c[1].toLowerCase());
  }
  if (/<mini_window/i.test(txt)) miniWindow++;
  const lyr = z.read('Lyric.xml');
  if (lyr) {
    for (const a of lyr.toString('utf8').matchAll(/([a-z_0-9]+)\s*=\s*"([^"]*)"/gi)) {
      bump(colorKeys, a[1].toLowerCase());
    }
  }
}

console.log('skin 文件数', files.length);
console.log('含 desk 关键字的皮肤', deskHits.length, deskHits.slice(0, 8));
console.log('有 desklrc 按钮', deskrcButtons);
console.log('有 lyric_window', lyricWindow, ' 有 mini_window', miniWindow, ' 带 Lyric.xml', lyricXml);
console.log('\nlyric_window 属性频次', [...attrCount.entries()].sort((a, b) => b[1] - a[1]));
console.log('\nlyric_window 子节点频次', [...childCount.entries()].sort((a, b) => b[1] - a[1]));
console.log('\nlyric_window 属性取值样例');
for (const [k, m] of attrValues) {
  console.log(' ', k, [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6));
}
console.log('\nLyric.xml 属性频次', [...colorKeys.entries()].sort((a, b) => b[1] - a[1]));
