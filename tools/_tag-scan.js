// 统计 143 套皮肤 Skin.xml 里出现的元素标签，用来对照播放器实际能响应的标签，
// 找出「皮肤上有这个按钮、点了没反应」的死键。
const fs = require('fs');
const path = require('path');
const { ZipArchive } = require('../server/lib/zip.js');

const dir = path.join(__dirname, '..', 'server', 'skins');
const count = new Map();
for (const name of fs.readdirSync(dir)) {
  if (!name.toLowerCase().endsWith('.skn')) continue;
  let xml = '';
  try {
    const zip = ZipArchive.open(path.join(dir, name));
    const names = [...zip.entries.values()].map((e) => e.name);
    const x = names.find((n) => /(^|\/)skin\.xml$/i.test(n));
    if (!x) continue;
    xml = zip.read(x).toString('utf8');
  } catch { continue; }
  const re = /<([a-z_]+)\b/gi;
  let m;
  while ((m = re.exec(xml))) {
    const tag = m[1].toLowerCase();
    count.set(tag, (count.get(tag) || 0) + 1);
  }
}
const rows = [...count.entries()].sort((a, b) => b[1] - a[1]);
for (const [tag, n] of rows) console.log(String(n).padStart(4), tag);
console.log('tags', rows.length);
