'use strict';
// 桌面歌词条（<desklrc_bar>）专项体检：
// 逐套皮肤把 Skin.xml 里那 13 个控件的坐标和贴图拉出来，检查
//   1) 按钮超出条形区域   2) 按钮互相压住   3) 贴图在包里找不到
//   4) 条比视口还宽       5) 没声明 transparent_color
//   6) 条图尺寸和控件外框不匹配
// 输出 JSON，方便逐条抄进审计文档。
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', 'server', 'skins');
const { SkinLibrary } = require('../server/lib/skin');

const lib = new SkinLibrary(ROOT);
const findings = [];
const summary = { skins: 0, withBar: 0, noBar: [], buttons: 0 };

const push = (skin, kind, detail) => findings.push({ skin, kind, detail });

for (const id of lib.order) {
  const skin = lib.get(id);
  let m;
  try { m = skin.ensureLoaded(); } catch (e) { push(id, 'load-fail', String(e.message || e)); continue; }
  summary.skins += 1;
  const bar = m.windows.desklrc;
  if (!bar) { summary.noBar.push(id); continue; }
  summary.withBar += 1;
  const W = bar.width;
  const H = bar.height;
  const bgInfo = skin.imageInfo(bar.background);
  if (!bgInfo) push(id, 'bar-image-missing', bar.background);
  else if (bgInfo.width !== W || bgInfo.height !== H) push(id, 'bar-size-mismatch', `${bar.background} ${bgInfo.width}x${bgInfo.height} vs ${W}x${H}`);
  if (!bar.transparentColor) push(id, 'bar-no-transparent-color', bar.background);
  if (W > 320) push(id, 'bar-too-wide', `${W}x${H}`);

  const list = [];
  for (const [tag, el] of Object.entries(bar.elements)) {
    summary.buttons += 1;
    if (!el.rect) { push(id, 'control-no-rect', tag); continue; }
    const r = el.rect;
    if (!el.attrs.image && tag !== 'icon') push(id, 'control-no-image', tag);
    if (el.attrs.image && !skin.hasAsset(el.attrs.image)) push(id, 'control-image-missing', `${tag}:${el.attrs.image}`);
    if (r.left < 0 || r.top < 0 || r.right > W || r.bottom > H) {
      push(id, 'control-out-of-bar', `${tag} ${r.left},${r.top},${r.right},${r.bottom} (bar ${W}x${H})`);
    }
    if (r.width < 8 || r.height < 8) push(id, 'control-too-small', `${tag} ${r.width}x${r.height}`);
    list.push({ tag, r });
  }
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      const twin = (a.tag === 'play' && b.tag === 'pause') || (a.tag === 'pause' && b.tag === 'play');
      const overlap = a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom;
      if (overlap && !twin) push(id, 'control-overlap', `${a.tag} / ${b.tag}`);
    }
  }
  // 控件右边界与条右边差得太多（条右侧一大片空白）说明这套皮肤坐标写歪了
  const maxRight = Math.max(...list.map((x) => x.r.right), 0);
  if (W - maxRight > 24) push(id, 'bar-right-gap', `${W - maxRight}px 空白`);
  if (list.length < 13) push(id, 'control-missing', `${list.length}/13`);
}

const byKind = {};
for (const f of findings) byKind[f.kind] = (byKind[f.kind] || 0) + 1;
console.log(JSON.stringify({ summary: { ...summary, noBarCount: summary.noBar.length, findings: findings.length, byKind }, findings }, null, 2));
