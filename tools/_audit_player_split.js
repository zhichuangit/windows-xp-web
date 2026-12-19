'use strict';
// 播放器「多窗口拆分」交互审查：
//   1) 默认打开就是 2×2 四窗齐全（主窗 / 歌词秀 / 播放列表 / 均衡器），互不遮挡、全部在屏内；
//   2) 拖歌词秀窗口 → 只有歌词秀动，其它三扇不动（= 把它拆出去）；
//   3) 拆出去之后拖主窗口 → 主窗带着吸附的播放列表/均衡器走，被拆走的歌词秀原地不动；
//   4) 把歌词秀拖回主窗右侧 7px 内松手 → 吸回去；再拖主窗 → 歌词秀跟着走；
//   5) 子窗口里的点击/双击照常生效（列表选行、双击播放）；
//   6) 关掉均衡器（菜单开关）→ 它的窗口关掉；再打开 → 窗口回来；
//   7) 迷你模式 → 子窗口收起、主窗缩成迷你条；退出后恢复；
//   8) 关主窗口 → 所有子窗口一起关掉。
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.QY_BASE || 'http://127.0.0.1:5180';
const SHOT_DIR = path.join(__dirname, '..', '.audit-shots', 'player');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const profile = path.join(process.env.TEMP || '/tmp', 'player-split-' + Date.now());
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,900',
    '--user-data-dir=' + profile, '--remote-debugging-pipe',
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
  await sleep(1200);
  const created = await send('Target.createTarget', { url: 'about:blank' });
  sid = (await send('Target.attachToTarget', { targetId: created.targetId, flatten: true })).sessionId;
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text);
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOT_DIR, name + '.png'), Buffer.from(r.data, 'base64'));
  };
  const mouse = async (type, x, y, extra = {}) => {
    await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'mouse', ...extra });
  };
  const drag = async (x0, y0, x1, y1, steps = 10, hold = 30) => {
    await mouse('mouseMoved', x0, y0, { buttons: 0 });
    await mouse('mousePressed', x0, y0);
    for (let i = 1; i <= steps; i++) {
      await mouse('mouseMoved', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
      await sleep(12);
    }
    await sleep(hold);
    await mouse('mouseReleased', x1, y1);
    await sleep(120);
  };
  const click = async (x, y, count = 1) => {
    await mouse('mouseMoved', x, y, { buttons: 0 });
    await mouse('mousePressed', x, y, { clickCount: count });
    await mouse('mouseReleased', x, y, { clickCount: count });
    await sleep(120);
  };
  // 取某扇窗口（按 id）在页面上的位置
  const pos = (id) => evaluate(`
    const w = window.__xp.wm.windows.find((x) => x.id === ${JSON.stringify(id)});
    if (!w) return null;
    return { x: w.el.offsetLeft, y: w.el.offsetTop, w: w.el.offsetWidth, h: w.el.offsetHeight, disp: w.el.style.display || '' };
  `);
  const posAll = () => evaluate(`return Object.fromEntries(window.__xp.wm.windows.map((w) => [w.id, { x: w.el.offsetLeft, y: w.el.offsetTop, w: w.el.offsetWidth, h: w.el.offsetHeight, disp: w.el.style.display || '' }]));`);

  const steps = [];
  const check = (name, cond, detail) => { steps.push({ name, ok: !!cond, detail: detail === undefined ? '' : detail }); };
  const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;

  await send('Page.navigate', { url: BASE + '/' });
  await sleep(3500);
  await evaluate(`
    for (let i = 0; i < 100; i++) { const e = window.__player; if (e && e.skin && e.targets && Object.keys(e.targets).length >= 4) break; await new Promise(r => setTimeout(r, 100)); }
    await new Promise(r => setTimeout(r, 800));
  `);

  // 1) 默认四窗齐全且在屏内
  let all = await posAll();
  const ids = Object.keys(all).sort();
  check('默认打开 4 扇窗口', ids.join(',') === 'player,player-eq,player-lyric,player-playlist', ids.join(','));
  const inScreen = Object.values(all).every((p) => p.x >= 0 && p.y >= 0 && p.x + p.w <= 1280 && p.y + p.h <= 800 && p.disp !== 'none');
  check('四窗全部完整在屏内', inScreen, JSON.stringify(all));
  const m0 = all.player;
  const l0 = all['player-lyric'];
  const p0 = all['player-playlist'];
  const e0 = all['player-eq'];
  check('默认呈 2×2 紧贴排布', near(l0.x, m0.x + m0.w) && near(l0.y, m0.y) && near(p0.x, m0.x) && near(p0.y, m0.y + m0.h) && near(e0.x, m0.x + m0.w) && near(e0.y, m0.y + m0.h),
    JSON.stringify([m0, l0, p0, e0]));
  await shot('10-default-2x2');

  // 2) 拖歌词秀窗口 → 拆出去
  const lx = l0.x + 24; const ly = l0.y + 80; // 歌词左侧留白（歌词行文字之外的面板热区）
  await drag(lx, ly, lx + 260, ly + 170);
  let a1 = await posAll();
  check('拖歌词秀：歌词秀移动了 (+260,+170)',
    a1['player-lyric'].x !== l0.x && a1['player-lyric'].y > l0.y, JSON.stringify([l0, a1['player-lyric']]));
  check('拖歌词秀：主窗/播放列表/均衡器原地不动',
    a1.player.x === m0.x && a1.player.y === m0.y && a1['player-playlist'].x === p0.x && a1['player-playlist'].y === p0.y && a1['player-eq'].x === e0.x && a1['player-eq'].y === e0.y,
    JSON.stringify(a1));
  await shot('11-lyric-torn-off');

  // 3) 拆走之后拖主窗 → 主窗带播放列表/均衡器走，歌词秀原地
  const m1 = a1.player; const l1 = a1['player-lyric']; const p1 = a1['player-playlist']; const e1 = a1['player-eq'];
  const mx = m1.x + 150; const my = m1.y + 100; // 主窗频谱区（面板热区）
  await drag(mx, my, mx - 90, my - 40);
  let a2 = await posAll();
  const dmx = a2.player.x - m1.x; const dmy = a2.player.y - m1.y;
  check('拖主窗：主窗移动了', dmx !== 0 || dmy !== 0, JSON.stringify([m1, a2.player]));
  check('拖主窗：吸附的播放列表/均衡器跟着走', a2['player-playlist'].x - p1.x === dmx && a2['player-playlist'].y - p1.y === dmy && a2['player-eq'].x - e1.x === dmx && a2['player-eq'].y - e1.y === dmy,
    JSON.stringify([dmx, dmy, a2['player-playlist'], p1, a2['player-eq'], e1]));
  check('拖主窗：已拆出的歌词秀原地不动', a2['player-lyric'].x === l1.x && a2['player-lyric'].y === l1.y, JSON.stringify([l1, a2['player-lyric']]));
  await shot('12-main-moved-lyric-stays');

  // 4) 把歌词秀拖回主窗右侧 7px 内 → 吸附；再拖主窗 → 歌词秀跟着走
  const m2 = a2.player; const l2 = a2['player-lyric'];
  const lxC = l2.x + 24; const lyC = l2.y + 80;
  const targetX = m2.x + m2.w + 7; const targetY = m2.y;
  await drag(lxC, lyC, lxC + (targetX - l2.x), lyC + (targetY - l2.y));
  let a3 = await posAll();
  check('拖回主窗右边 7px：吸回贴边', near(a3['player-lyric'].x, m2.x + m2.w) && near(a3['player-lyric'].y, m2.y), JSON.stringify([m2, a3['player-lyric']]));
  const m3 = a3.player;
  await drag(m3.x + 150, m3.y + 100, m3.x + 150 + 60, m3.y + 100 + 50);
  let a4 = await posAll();
  const dmx2 = a4.player.x - m3.x; const dmy2 = a4.player.y - m3.y;
  check('再拖主窗：歌词秀跟着一起走', dmx2 === 60 && dmy2 === 50 && a4['player-lyric'].x - a3['player-lyric'].x === dmx2 && a4['player-lyric'].y - a3['player-lyric'].y === dmy2,
    JSON.stringify([dmx2, dmy2, a3['player-lyric'], a4['player-lyric']]));
  await shot('13-reattached');

  // 5) 子窗口里的点击照常生效：播放列表第 1 行单击选中、第 2 行双击播放
  const pl = a4['player-playlist'];
  await click(pl.x + 100, pl.y + 50 + 11);
  let sel = await evaluate(`return { size: window.__player.selection.size, has0: window.__player.selection.has(0) };`);
  check('子窗口单击列表行：选中第 1 行', sel.size === 1 && sel.has0, JSON.stringify(sel));
  await click(pl.x + 100, pl.y + 50 + 23 + 11, 1);
  await click(pl.x + 100, pl.y + 50 + 23 + 11, 2);
  await sleep(200);
  let cur = await evaluate(`return { idx: window.__player.state.currentIndex };`);
  check('子窗口双击列表行：开始播放第 2 首', cur.idx === 1, JSON.stringify(cur));

  // 6) 关掉均衡器窗口（引擎 toggleq）→ 窗口关掉；再开 → 回来
  await evaluate(`window.__player.runAction('toggleq'); await new Promise(r => setTimeout(r, 250));`);
  let a5 = await posAll();
  check('关闭均衡器：均衡器窗口关掉，其它三扇还在', !a5['player-eq'] && !!a5.player && !!a5['player-lyric'] && !!a5['player-playlist'], Object.keys(a5).join(','));
  await evaluate(`window.__player.runAction('toggleq'); await new Promise(r => setTimeout(r, 350));`);
  let a6 = await posAll();
  check('再开均衡器：窗口回来且尺寸正确', !!a6['player-eq'] && a6['player-eq'].w === 268 && a6['player-eq'].h === 165, JSON.stringify(a6['player-eq']));
  await shot('14-eq-reopened');

  // 7) 迷你模式 → 子窗口收起，主窗缩成细条；退出恢复
  await evaluate(`window.__player.setCompact(true); await new Promise(r => setTimeout(r, 350));`);
  let a7 = await posAll();
  const mini = a7.player;
  check('迷你模式：子窗口隐藏', ['player-lyric', 'player-playlist', 'player-eq'].every((k) => !a7[k] || a7[k].disp === 'none'), JSON.stringify(Object.fromEntries(Object.entries(a7).map(([k, v]) => [k, v.disp]))));
  await shot('15-compact');
  await evaluate(`window.__player.setCompact(false); await new Promise(r => setTimeout(r, 400));`);
  let a8 = await posAll();
  check('退出迷你：主窗恢复 268×165，三扇子窗口回来', a8.player.w === 268 && a8.player.h === 165 && !!a8['player-lyric'] && !!a8['player-playlist'] && !!a8['player-eq'],
    JSON.stringify(a8));

  // 8) 关主窗口 → 子窗口全关
  await evaluate(`window.__xp.wm.windows.find((w) => w.id === 'player').close(); await new Promise(r => setTimeout(r, 400));`);
  const left = await evaluate(`return window.__xp.wm.windows.map((w) => w.id);`);
  check('关主窗口：所有子窗口一起关闭', left.length === 0, JSON.stringify(left));

  // 9) 再启动一次：仍然四窗齐全（关掉重建不会残留/叠监听）
  await evaluate(`
    window.__xp.launch('player');
    for (let i = 0; i < 100; i++) { const e = window.__player; if (e && e.skin && e.targets && Object.keys(e.targets).length >= 4) break; await new Promise(r => setTimeout(r, 100)); }
    await new Promise(r => setTimeout(r, 700));
  `);
  let a9 = await posAll();
  check('关闭后重新打开：仍为 4 扇窗口 2×2 摆好',
    Object.keys(a9).sort().join(',') === 'player,player-eq,player-lyric,player-playlist'
    && near(a9['player-lyric'].x, a9.player.x + a9.player.w) && near(a9['player-playlist'].y, a9.player.y + a9.player.h),
    JSON.stringify(a9));

  const errs = events.filter((x) => x.method === 'Runtime.exceptionThrown' || (x.method === 'Runtime.consoleAPICalled' && x.params.type === 'error'))
    .map((x) => x.method === 'Runtime.exceptionThrown' ? (x.params.exceptionDetails.exception?.description || x.params.exceptionDetails.text) : x.params.args.map((a) => a.value || a.description).join(' '));
  const failed = steps.filter((s) => !s.ok);
  console.log(JSON.stringify({ passed: steps.length - failed.length, total: steps.length, failed, steps, errors: errs }, null, 1));
  fs.writeFileSync(path.join(SHOT_DIR, 'split-audit.json'), JSON.stringify({ steps, errors: errs }, null, 1));
  chrome.kill();
  process.exit(failed.length || errs.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
