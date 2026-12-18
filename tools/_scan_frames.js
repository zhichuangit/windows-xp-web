'use strict';
// 图标条切帧口径差异：网页版 w%4==0 && w>=8 判 4 帧；客户端 w%4==0 && w/4>=6（即 w>=24）才判 4 帧。
const path = require('path');
const { SkinLibrary } = require('../server/lib/skin');
const lib = new SkinLibrary(path.join(__dirname, '..', 'server', 'skins'));

const hits = new Map();
for (const id of lib.order) {
  const skin = lib.get(id);
  let m; try { m = skin.ensureLoaded(); } catch { continue; }
  for (const [key, layout] of Object.entries(m.windows)) {
    for (const b of layout.buttons || []) {
      const info = skin.imageInfo(b.image);
      if (!info) continue;
      const web4 = info.width % 4 === 0 && info.width >= 8;
      const nat4 = info.width % 4 === 0 && info.width / 4 >= 6;
      if (web4 && !nat4) {
        const k = `${b.image} ${info.width}x${info.height}`;
        hits.set(k, (hits.get(k) || 0) + 1);
      }
    }
  }
}
console.log('网页版会误切成 4 帧的按钮贴图：' + hits.size + ' 种');
for (const [k, v] of [...hits.entries()].sort((a, b) => b[1] - a[1])) console.log(String(v).padStart(3), k);
