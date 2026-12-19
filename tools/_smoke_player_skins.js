'use strict';
// 多窗口版播放器逐套皮肤回归：每套皮肤 setSkin 后检查
//   · 没有控制台报错/未捕获异常；
//   · 外壳窗口数量 = 1 主窗 + 各已显示且有尺寸的面板；
//   · 每扇窗口的大小与 engine.panelSize 一致（不裁切、不留白）；
// 用法：先 npm run prepare:static && npm start，再 node tools/_smoke_player_skins.js
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.QY_BASE || 'http://127.0.0.1:5180';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const getJson = (url) => new Promise((resolve, reject) => {
  http.get(url, (res) => { let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } }); }).on('error', reject);
});

async function main() {
  const list = (await getJson(BASE + '/skins/index.json')).skins.filter((s) => s.ok !== false).map((s) => s.id);
  const profile = path.join(process.env.TEMP || '/tmp', 'player-skins-' + Date.now());
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--mute-audio',
    '--window-size=1280,900', '--user-data-dir=' + profile, '--remote-debugging-pipe',
  ], { stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });
  process.on('exit', () => { try { chrome.kill(); } catch {} });
  let seq = 0; const pending = new Map(); let buf = ''; const events = [];
  chrome.stdio[4].on('data', (d) => {
    buf += String(d); let idx;
    while ((idx = buf.indexOf('\0')) >= 0) {
      const chunk = buf.slice(0, idx); buf = buf.slice(idx + 1);
      if (!chunk) continue;
      let msg; try { msg = JSON.parse(chunk); } catch { continue; }
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject, method } = pending.get(msg.id); pending.delete(msg.id);
        if (msg.error) reject(new Error(method + ' -> ' + JSON.stringify(msg.error))); else resolve(msg.result);
      } else if (msg.method) events.push(msg);
    }
  });
  let sid = null;
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq; pending.set(id, { resolve, reject, method });
    const payload = { id, method, params }; if (sid) payload.sessionId = sid;
    chrome.stdio[3].write(JSON.stringify(payload) + '\0');
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('cdp timeout ' + method)); } }, 30000);
  });
  await sleep(1000);
  const created = await send('Target.createTarget', { url: 'about:blank' });
  sid = (await send('Target.attachToTarget', { targetId: created.targetId, flatten: true })).sessionId;
  await send('Runtime.enable'); await send('Page.enable');
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Page.navigate', { url: BASE + '/' });
  await sleep(3500);
  await evaluate(`
    for (let i = 0; i < 100; i++) { const e = window.__player; if (e && e.skin && e.targets && Object.keys(e.targets).length >= 4) break; await new Promise(r => setTimeout(r, 100)); }
    await new Promise(r => setTimeout(r, 600));
  `);

  const rows = [];
  for (const id of list) {
    const before = events.length;
    let r;
    try {
      r = await evaluate(`
        try { await window.__player.setSkin(${JSON.stringify(id)}); } catch (err) { return { err: String(err && err.stack || err) }; }
        await new Promise(r => setTimeout(r, 700));
        const e = window.__player;
        const wins = Object.fromEntries(window.__xp.wm.windows.map((w) => [w.id, { w: w.el.offsetWidth, h: w.el.offsetHeight, x: w.el.offsetLeft, y: w.el.offsetTop, disp: w.el.style.display || '' }]));
        const want = {};
        for (const k of ['lyric', 'playlist', 'eq']) { if (e.panelShown(k) && e.panelSize(k)) want['player-' + k] = e.panelSize(k); }
        want.player = e.preferredSize();
        const bad = [];
        for (const [k, s] of Object.entries(want)) {
          const w = wins[k];
          if (!w) { if (!e.state.compact) bad.push(k + ':missing'); continue; }
          if (w.disp === 'none') continue;
          if (Math.abs(w.w - s.w) > 1 || Math.abs(w.h - s.h) > 1) bad.push(k + ':' + w.w + 'x' + w.h + '!=' + s.w + 'x' + s.h);
          if (w.x < -s.w + 80 || w.y < 0 || w.y > 800) bad.push(k + ':offscreen ' + w.x + ',' + w.y);
        }
        return { skin: e.skin.id, targets: Object.keys(e.targets).join(','), windows: Object.keys(wins).join(','), bad, mini: e.miniFallback };
      `);
    } catch (err) { r = { err: String(err && err.message || err) }; }
    const errs = events.slice(before).filter((x) => x.method === 'Runtime.exceptionThrown' || (x.method === 'Runtime.consoleAPICalled' && x.params.type === 'error'))
      .map((x) => x.method === 'Runtime.exceptionThrown' ? (x.params.exceptionDetails.exception?.description || x.params.exceptionDetails.text) : x.params.args.map((a) => a.value || a.description).join(' '));
    rows.push({ id, ...r, errs });
  }
  const bad = rows.filter((x) => x.err || (x.errs && x.errs.length) || (x.bad && x.bad.length) || x.windows.split(',').length < 2);
  console.log(JSON.stringify({ total: rows.length, badCount: bad.length, bad, sample: rows.slice(0, 2) }, null, 1));
  if (process.env.SHOT_SKIN) {
    try {
      await evaluate(`await window.__player.setSkin(${JSON.stringify(rows.find((x) => x.id === process.env.SHOT_SKIN).id)}); await new Promise(r => setTimeout(r, 700));`);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(__dirname, '..', '.audit-shots', 'player', '20-skin.png'), Buffer.from(shot.data, 'base64'));
    } catch {}
  }
  chrome.kill();
  process.exit(bad.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });