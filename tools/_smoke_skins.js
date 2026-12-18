'use strict';
// 逐套皮肤在真实 Chrome 里跑一遍：抓控制台报错、未捕获异常，并抓 ?debug=1 输出的布局数值。
// 用法：先 node server/index.js（默认 5180），再
//   node tools/_smoke_skins.js [皮肤id...]
// 每套皮肤会启动一次 headless Chrome（--dump-dom 会等到 virtual-time-budget 结束）。
const { spawn } = require('node:child_process');
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.BASE || 'http://localhost:5180';
const ONLY = process.argv.slice(2);

function runOne(skinId) {
  return new Promise((resolve) => {
    const url = `${BASE}/?skin=${encodeURIComponent(skinId)}&debug=1`;
    const args = ['--headless=new', '--disable-gpu', '--enable-logging=stderr', '--v=0',
      '--window-size=1280,860', '--virtual-time-budget=4000', '--dump-dom', url];
    const cp = spawn(CHROME, args, { windowsHide: true });
    let out = '';
    let err = '';
    cp.stdout.on('data', (d) => { out += d; });
    cp.stderr.on('data', (d) => { err += d; });
    cp.on('close', () => {
      const consoleMsgs = err.split(/\r?\n/)
        .filter((l) => l.includes(':CONSOLE:'))
        .map((l) => l.replace(/^.*:CONSOLE:\d+\]\s*/, '').replace(/, source: .*$/, '').trim())
        .filter((l) => !/favicon|net::ERR_|Failed to load resource/i.test(l));
      const geo = (out.match(/data-list-geo="([^"]*)"/) || [])[1] || '';
      const player = (out.match(/data-player-geo="([^"]*)"/) || [])[1] || '';
      const lyric = (out.match(/data-lyric-geo="([^"]*)"/) || [])[1] || '';
      resolve({ skinId, consoleMsgs: [...new Set(consoleMsgs)], geo, player, lyric });
    });
  });
}

(async () => {
  let ids = ONLY;
  if (!ids.length) {
    const res = await fetch(`${BASE}/api/skins`);
    const data = await res.json();
    ids = (data.skins || []).filter((s) => s.ok !== false).map((s) => s.id);
  }
  console.log(`共 ${ids.length} 套皮肤待跑`);
  const problems = [];
  for (const id of ids) {
    const r = await runOne(id);
    const flag = r.consoleMsgs.length ? 'ERR ' : 'ok  ';
    console.log(`${flag}${id}  player=${r.player} list=${r.geo} lyric=${r.lyric}`);
    if (r.consoleMsgs.length) problems.push(r);
  }
  console.log('\n===== 汇总 =====');
  if (!problems.length) console.log(`全部 ${ids.length} 套无控制台报错`);
  else {
    console.log(`${problems.length} 套有问题：`);
    for (const p of problems) {
      console.log('— ' + p.skinId);
      for (const m of p.consoleMsgs.slice(0, 5)) console.log('    ' + m);
    }
  }
})();
