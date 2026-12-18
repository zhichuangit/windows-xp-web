'use strict';
// 临时分析脚本：统计所有 .skn 里 Skin.xml / Playlist.xml / Lyric.xml / Visual.xml / *.skn.xml
// 的标签与属性出现次数，用来对照 web 播放器实际读取了哪些。
const fs = require('fs');
const path = require('path');
const { ZipArchive } = require('../server/lib/zip');

const ROOT = path.join(__dirname, '..', 'server', 'skins');

function decodeText(buf) {
  let s = buf.toString('utf8');
  if ((s.match(/\uFFFD/g) || []).length) {
    try { s = new TextDecoder('gbk').decode(buf); } catch {}
  }
  return s.replace(/^\uFEFF/, '');
}

const tagCount = new Map();      // "section>tag" -> count
const attrCount = new Map();     // "section>tag@attr" -> count
const sectionCount = new Map();
const filesMissing = [];

function isSpace(c) { return c === ' ' || c === '\t' || c === '\r' || c === '\n'; }

function scanXml(xml, section, skinName) {
  // 极简扫描：找出所有 <tag ...> 与属性
  let i = 0;
  while ((i = xml.indexOf('<', i)) !== -1) {
    const next = xml[i + 1];
    if (!next || next === '/' || next === '?' || next === '!') {
      const close = xml.indexOf('>', i);
      i = close === -1 ? xml.length : close + 1;
      continue;
    }
    const end = xml.indexOf('>', i);
    if (end === -1) break;
    const body = xml.slice(i + 1, end);
    let p = 0;
    while (p < body.length && !isSpace(body[p]) && body[p] !== '/') p++;
    const tag = body.slice(0, p).toLowerCase();
    if (tag) {
      tagCount.set(`${section}>{${tag}}`, (tagCount.get(`${section}>{${tag}}`) || 0) + 1);
      // 属性
      while (p < body.length) {
        while (p < body.length && (isSpace(body[p]) || body[p] === '/')) p++;
        const ks = p;
        while (p < body.length && body[p] !== '=' && !isSpace(body[p])) p++;
        const key = body.slice(ks, p).toLowerCase();
        while (p < body.length && isSpace(body[p])) p++;
        if (body[p] === '=') {
          p++;
          while (p < body.length && isSpace(body[p])) p++;
          const q = body[p];
          let val = '';
          if (q === '"' || q === "'") {
            const e = body.indexOf(q, p + 1);
            val = body.slice(p + 1, e === -1 ? body.length : e);
            p = e === -1 ? body.length : e + 1;
          } else {
            const vs = p;
            while (p < body.length && !isSpace(body[p])) p++;
            val = body.slice(vs, p);
          }
          if (key) {
            const k = `${section}>{${tag}}@${key}`;
            attrCount.set(k, (attrCount.get(k) || 0) + 1);
          }
        }
      }
    }
    i = end + 1;
  }
}

const packs = fs.readdirSync(ROOT).filter((n) => /\.skn$/i.test(n));
let okSkins = 0;
for (const pack of packs) {
  let zip;
  try { zip = ZipArchive.open(path.join(ROOT, pack)); } catch (e) { filesMissing.push(pack + ' : ' + e.message); continue; }
  let skin = zip.read('Skin.xml') || zip.read('skin.xml');
  if (!skin) { filesMissing.push(pack + ' : 无 Skin.xml'); continue; }
  okSkins++;
  const xml = decodeText(skin);
  // 逐段扫
  const sections = ['player_window', 'playlist_window', 'lyric_window', 'equalizer_window', 'mini_window', 'browser_window'];
  for (const sec of sections) {
    const re = new RegExp('<' + sec + '[\\s>]', 'i');
    const m = re.exec(xml);
    if (!m) continue;
    sectionCount.set(sec, (sectionCount.get(sec) || 0) + 1);
    const closeTag = '</' + sec;
    let close = xml.toLowerCase().indexOf(closeTag);
    const seg = xml.slice(m.index, close > m.index ? close : xml.length);
    scanXml(seg, sec, pack);
  }
  for (const extra of ['Playlist.xml', 'Lyric.xml', 'Visual.xml']) {
    const b = zip.read(extra);
    if (!b) continue;
    sectionCount.set(extra, (sectionCount.get(extra) || 0) + 1);
    scanXml(decodeText(b), extra, pack);
  }
}

const sorted = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);
console.log('皮肤包总数', packs.length, '可解析', okSkins);
console.log('\n== 段落出现次数 ==');
for (const [k, v] of sorted(sectionCount)) console.log(String(v).padStart(4), k);
console.log('\n== 标签出现次数（按段落） ==');
for (const [k, v] of sorted(tagCount)) console.log(String(v).padStart(4), k);
console.log('\n== 属性出现次数 ==');
for (const [k, v] of sorted(attrCount)) console.log(String(v).padStart(4), k);
if (filesMissing.length) {
  console.log('\n== 读不到 Skin.xml 的包 ==');
  for (const f of filesMissing) console.log('  ' + f);
}
