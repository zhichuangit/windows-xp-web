'use strict';
// 皮肤包自检：逐套装一遍并打印尺寸/素材统计，用来在改解析器后快速回归。
const path = require('path');
const { SkinLibrary } = require('./lib/skin');

const root = path.join(__dirname, 'skins');
const t0 = Date.now();
const library = new SkinLibrary(root);
const list = library.list();
let ok = 0, bad = 0;
const failures = [];
for (const item of list) {
  if (item.ok) {
    ok++;
  } else {
    bad++;
    failures.push(item.file);
  }
}
console.log(`共 ${list.length} 套，成功 ${ok}，失败 ${bad}，用时 ${Date.now() - t0}ms`);
for (const f of failures) console.log('  失败：', f);
const sample = list.slice(0, 8).map((s) => `${s.name} ${s.width}x${s.height}`);
console.log(sample.join('\n'));

const first = library.get(list[0].id);
const m = first.ensureLoaded();
console.log('样例清单：', JSON.stringify({
  id: m.id, name: m.name, windows: Object.keys(m.windows),
  player: { w: m.windows.player.width, h: m.windows.player.height, resize: m.windows.player.resize, buttons: m.windows.player.buttons.length },
  colors: m.colors.list, visual: m.colors.visual, windowRects: m.windowRects, assets: Object.keys(m.assets).length,
}, null, 2));
