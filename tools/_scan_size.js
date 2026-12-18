'use strict';
// 对照：网页版 nativeSize() 与客户端 app.cpp::NativePanelSize() 给出的窗体尺寸差异。
const path = require('path');
const { SkinLibrary } = require('../server/lib/skin');

const lib = new SkinLibrary(path.join(__dirname, '..', 'server', 'skins'));

function webSize(m, key) {
  const layout = m.windows[key];
  if (!layout) return null;
  const manifest = m.windowRects && m.windowRects[key];
  if (manifest && manifest.width > 0 && manifest.height > 0) return { w: manifest.width, h: manifest.height, src: 'manifest' };
  if (layout.resize && layout.width > 0) return { w: layout.width, h: layout.height, src: 'image(resize)' };
  const d = layout.declared;
  if (d && d.width > 0) {
    let w = d.width, h = d.height;
    if (layout.width > 0 && w * 3 < layout.width) w = layout.width;
    if (layout.height > 0 && h * 3 < layout.height) h = layout.height;
    return { w, h, src: 'position' };
  }
  return { w: layout.width, h: layout.height, src: 'image' };
}

function nativeSize(m, key) {
  const layout = m.windows[key];
  if (!layout) return null;
  const manifest = m.windowRects && m.windowRects[key];
  if (manifest && manifest.width > 0 && manifest.height > 0) return { w: manifest.width, h: manifest.height, src: 'manifest' };
  const d = layout.declared;
  if (d && d.width > 0 && d.height > 0) {
    let w = d.width, h = d.height;
    if (layout.width > 0 && w * 3 < layout.width) w = layout.width;
    if (layout.height > 0 && h * 3 < layout.height) h = layout.height;
    return { w, h, src: 'position' };
  }
  return { w: layout.width, h: layout.height, src: 'image' };
}

const diffs = [];
let checked = 0;
for (const id of lib.order) {
  const skin = lib.get(id);
  let m;
  try { m = skin.ensureLoaded(); } catch { continue; }
  checked++;
  for (const key of ['player', 'playlist', 'lyric', 'eq']) {
    const a = webSize(m, key);
    const b = nativeSize(m, key);
    if (!a || !b) continue;
    if (a.w !== b.w || a.h !== b.h) diffs.push({ id, key, web: a, native: b });
  }
}

console.log('检查 ' + checked + ' 套，窗体尺寸与客户端不一致：' + diffs.length + ' 处');
for (const d of diffs) {
  console.log(`  ${d.id.padEnd(22)} ${d.key.padEnd(9)} 网页 ${d.web.w}x${d.web.h}(${d.web.src})  客户端 ${d.native.w}x${d.native.h}(${d.native.src})`);
}
