// 扫描全部皮肤：playlist selected_image 的声明与位图尺寸，判断该素材是“整行底图”还是“小图案条”。
const fs = require('fs');
const path = require('path');
const { ZipArchive } = require('../server/lib/zip.js');

const dir = path.join(__dirname, '..', 'server', 'skins');
const rows = [];
for (const name of fs.readdirSync(dir)) {
  if (!name.toLowerCase().endsWith('.skn')) continue;
  try {
    const zip = ZipArchive.open(path.join(dir, name));
    const names = [...zip.entries.values()].map((e) => e.name);
    const xmlName = names.find((n) => /(^|\/)skin\.xml$/i.test(n));
    if (!xmlName) continue;
    const xml = zip.read(xmlName).toString('utf8');
    const all = xml.match(/<playlist\b[^>]*>/gi) || [];
    const lit = all.find((t) => /selected_image\s*=/i.test(t));
    if (!lit) continue;
    const sel = /selected_image\s*=\s*"([^"]+)"/i.exec(lit);
    const m = [lit];
    if (!sel) continue;
    const imgName = sel[1];
    const entry = zip.entry(imgName);
    let size = 'missing';
    if (entry) {
      const buf = zip.read(imgName);
      if (buf.length >= 26) size = `${buf.readInt32LE(18)}x${Math.abs(buf.readInt32LE(22))}`;
    }
    const pos = /position\s*=\s*"([^"]+)"/i.exec(m[0]);
    rows.push({ skin: name, image: imgName, size, position: pos ? pos[1] : '' });
  } catch (err) {
    rows.push({ skin: name, image: 'ERR', size: String(err.message).slice(0, 50) });
  }
}
rows.sort((a, b) => a.size.localeCompare(b.size));
for (const r of rows) console.log(`${r.size.padEnd(10)} ${r.image.padEnd(28)} ${r.position.padEnd(22)} ${r.skin}`);
console.log('total', rows.length);
