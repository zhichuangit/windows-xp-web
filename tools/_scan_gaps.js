'use strict';
// 诊断：按网页版现有渲染逻辑，逐套皮肤统计「XML 声明了、但渲染器从不绘制/从未读取」的配置。
const path = require('path');
const { SkinLibrary } = require('../server/lib/skin');

const lib = new SkinLibrary(path.join(__dirname, '..', 'server', 'skins'));

// render.js 实际会去取的 tag（其余即"声明了却没人画"）
const DRAWN = {
  player: new Set(['icon', 'info', 'led', 'visual', 'stereo', 'status', 'progress', 'volume',
    'prev', 'play', 'pause', 'next', 'stop', 'open', 'browser', 'playlist', 'equalizer', 'lyric',
    'mute', 'set', 'minimize', 'minimode', 'exit',
    'mode_single', 'mode_loop', 'mode_slider', 'mode_circle', 'mode_random']),
  playlist: new Set(['title', 'toolbar', 'close', 'playlist', 'scrollbar', 'icon']),
  lyric: new Set(['title', 'close', 'ontop', 'desklrc', 'lyric', 'icon']),
  eq: new Set(['enabled', 'reset', 'profile', 'close', 'balance', 'surround', 'preamp', 'eqfactor', 'title']),
  mini: new Set(['prev', 'play', 'pause', 'next', 'stop', 'open', 'mute', 'minimode', 'minimize',
    'exit', 'close', 'lyric', 'led', 'info', 'progress', 'icon']),
  // 音乐窗网页版整个没做
  browser: new Set([]),
};

const undrawn = new Map();
const missingImage = new Map();
const icoIcons = [];
let total = 0;

for (const id of lib.order) {
  const skin = lib.get(id);
  let m;
  try { m = skin.ensureLoaded(); } catch { continue; }
  total++;
  for (const [key, layout] of Object.entries(m.windows)) {
    const drawn = DRAWN[key] || new Set();
    for (const [tag, element] of Object.entries(layout.elements || {})) {
      if (tag === layout.tag) continue;
      const hasImage = !!(element.attrs && element.attrs.image);
      if (!drawn.has(tag)) {
        if (!hasImage && !element.attrs.image) {
          // 只有矩形没有贴图的（info/led/visual 之类）不算，它们在别处被读取
          if (!['info', 'led', 'visual', 'status', 'stereo', 'progress', 'volume', 'balance',
            'surround', 'preamp', 'eqfactor', 'lyric', 'playlist', 'startup', 'linktxt', 'mini_border',
            'static_tip'].includes(tag)) continue;
        }
        const k = key + '>' + tag;
        undrawn.set(k, (undrawn.get(k) || 0) + 1);
      }
      const img = element.attrs && (element.attrs.image || element.attrs.icon);
      if (img && !skin.hasAsset(img)) {
        const k = img.toLowerCase();
        missingImage.set(k, (missingImage.get(k) || 0) + 1);
      }
      if (img && /\.ico$/i.test(img)) icoIcons.push(id + ' : ' + img);
    }
  }
}

const sorted = (mp) => [...mp.entries()].sort((a, b) => b[1] - a[1]);
console.log('可加载皮肤 ' + total + ' 套\n');
console.log('== 声明了但网页版从不绘制的元素 ==');
for (const [k, v] of sorted(undrawn)) console.log(String(v).padStart(4), k);
console.log('\n== 引用但包里不存在的素材（会被跳过） ==');
for (const [k, v] of sorted(missingImage)) console.log(String(v).padStart(4), k);
console.log('\n== 用 .ico 当程序图标（网页版解不出 ico） ==');
console.log('  共 ' + icoIcons.length + ' 处');
for (const x of icoIcons.slice(0, 12)) console.log('   ' + x);
