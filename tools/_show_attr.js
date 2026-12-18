'use strict';
const path = require('path');
const { ZipArchive } = require('../server/lib/zip');
const ROOT = path.join(__dirname, '..', 'server', 'skins');
function dec(buf) {
  let s = buf.toString('utf8');
  if ((s.match(/\uFFFD/g) || []).length) { try { s = new TextDecoder('gbk').decode(buf); } catch {} }
  return s.replace(/^\uFEFF/, '');
}
const want = process.argv[2] || 'hilight';
for (const pack of require('fs').readdirSync(ROOT).filter((n) => /\.skn$/i.test(n))) {
  let zip; try { zip = ZipArchive.open(path.join(ROOT, pack)); } catch { continue; }
  const b = zip.read('Skin.xml') || zip.read('skin.xml');
  if (!b) continue;
  const xml = dec(b);
  const lines = xml.split(/\r?\n/).filter((l) => l.toLowerCase().includes(want.toLowerCase()));
  if (!lines.length) continue;
  console.log('--- ' + pack);
  for (const l of lines.slice(0, 4)) console.log('   ' + l.trim().slice(0, 220));
}
