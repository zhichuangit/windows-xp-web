'use strict';
// 只读统计：有多少套皮肤的 <browser_window> 真的给了非零尺寸（→ 网页版缺了会看得出来）
const list = async () => (await (await fetch('http://localhost:5180/api/skins')).json()).skins || [];

(async () => {
  const skins = await list();
  const rows = [];
  for (const s of skins) {
    const j = await (await fetch('http://localhost:5180/api/skins/' + encodeURIComponent(s.id))).json();
    const b = j.windows && j.windows.browser;
    if (!b) continue;
    rows.push({ id: s.id, w: b.width, h: b.height, bg: b.background });
  }
  const real = rows.filter((r) => r.w > 0 && r.h > 0);
  console.log(`带 <browser_window> 的皮肤：${rows.length} 套，其中尺寸非零：${real.length} 套`);
  for (const r of real) console.log(`  ${r.id}  ${r.w}x${r.h}  ${r.bg}`);
})();
