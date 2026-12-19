'use strict';
// DNF 冒烟：无头 Chrome（--remote-debugging-pipe）里把 选择角色 → 载入 → 旅馆 → 对话 → 城镇 → 洛兰战斗 → 翻牌 → 结算 → 返回城镇 → 关闭 走一遍，出截图 + JSON。
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.QY_BASE || 'http://127.0.0.1:5180';
const SHOT_DIR = process.env.SHOT_DIR || path.join(__dirname, '..', '.audit-shots', 'dnf');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const profile = path.join(process.env.TEMP || '/tmp', 'dnf-cdp-' + Date.now());
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,900',
    '--user-data-dir=' + profile, '--remote-debugging-pipe',
  ], { stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });
  const cleanup = () => { try { chrome.kill(); } catch {} };
  process.on('exit', cleanup);

  let seq = 0; const pending = new Map(); const events = []; let buf = '';
  chrome.stdio[4].on('data', (d) => {
    buf += String(d); let idx;
    while ((idx = buf.indexOf('\0')) >= 0) {
      const chunk = buf.slice(0, idx); buf = buf.slice(idx + 1);
      if (!chunk) continue;
      let msg; try { msg = JSON.parse(chunk); } catch { continue; }
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject, method } = pending.get(msg.id); pending.delete(msg.id);
        if (msg.error) reject(new Error(method + ' -> ' + JSON.stringify(msg.error))); else resolve(msg.result);
      } else if (msg.method) { events.push(msg); if (msg.method === 'Network.requestWillBeSent') reqUrl.set(msg.params.requestId, msg.params.request.url); }
    }
  });
  chrome.on('exit', (c) => { for (const { reject } of pending.values()) reject(new Error('chrome exited ' + c)); pending.clear(); });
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
  const reqUrl = new Map();
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable'); await send('Network.enable');

  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) return { __error: r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text };
    return r.result.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOT_DIR, name + '.png'), Buffer.from(r.data, 'base64'));
  };
  const report = { steps: [] };
  const step = (name, v) => { report.steps.push({ name, value: v }); if (v && v.__error) console.error('ERR ' + name + ': ' + v.__error); };

  await send('Page.navigate', { url: BASE + '/?debug=1' });
  await sleep(3500);
  step('xp', await evaluate(`return { xp: !!window.__xp, deskIcons: [...document.querySelectorAll('.desk-icon .label')].map(e => e.textContent) };`));

  // 1) 启动 → 选择角色
  step('launch', await evaluate(`
    window.__xp.launch('dnf');
    for (let i = 0; i < 60; i++) { if (document.querySelector('.dnf .dnf-slot')) break; await new Promise(r => setTimeout(r, 100)); }
    await new Promise(r => setTimeout(r, 400));
    const win = [...document.querySelectorAll('.xp-window')].find(e => e.querySelector('.dnf'));
    const r = win.getBoundingClientRect(); const st = document.querySelector('.dnf').getBoundingClientRect();
    const slots = [...document.querySelectorAll('.dnf-slot')];
    return { hasSelect: !!document.querySelector('.dnf-select-title'),
      winBox: [r.left, r.top, r.width, r.height].map(Math.round), stageBox: [st.width, st.height].map(Math.round),
      title: document.querySelector('.dnf-select-title')?.textContent, slots: slots.length,
      onIdx: slots.findIndex(s => s.classList.contains('on')),
      names: slots.map(s => s.querySelector('.dnf-slot-lv').textContent.trim() + ' / ' + s.querySelector('.dnf-slot-cls').textContent),
      btns: [...document.querySelectorAll('.dnf-select-btns .dnf-btn')].map(b => b.textContent),
      imgsOk: [...document.querySelectorAll('.dnf img')].every(im => im.complete && im.naturalWidth > 0),
      bgOk: (() => { const b = document.querySelector('.dnf .dnf-bg'); return b.complete && b.naturalWidth === 800; })() };
  `));
  await shot('01-select');

  // 2) 选择角色交互 + 开始 → 载入 → 自动进旅馆
  step('selectOps', await evaluate(`
    const slots = () => [...document.querySelectorAll('.dnf-slot')];
    slots()[0].click(); await new Promise(r => setTimeout(r, 150));
    const afterClick = slots().findIndex(s => s.classList.contains('on'));
    document.querySelectorAll('.dnf-select-btns .dnf-btn')[0].click(); await new Promise(r => setTimeout(r, 120));
    const toast = document.querySelector('.dnf-toast')?.textContent;
    slots()[4].click(); await new Promise(r => setTimeout(r, 120));
    document.querySelector('.dnf-select-btns .dnf-btn.green').click();
    for (let i = 0; i < 30; i++) { if (document.querySelector('.dnf-loading')) break; await new Promise(r => setTimeout(r, 60)); }
    await new Promise(r => setTimeout(r, 200));
    const loading = { on: !!document.querySelector('.dnf-loading'), tip: document.querySelector('.dnf-loading-tip')?.textContent, name: document.querySelector('.dnf-loading-name')?.textContent,
      bgOk: (() => { const b = document.querySelector('.dnf .dnf-bg'); return b && b.complete && b.naturalWidth === 800; })() };
    return { afterClick, toast, loading };
  `));
  await shot('02-loading');
  step('room', await evaluate(`
    for (let i = 0; i < 60; i++) { if (document.querySelector('.dnf-roomlog')) break; await new Promise(r => setTimeout(r, 100)); }
    await new Promise(r => setTimeout(r, 700));
    const imgs = [...document.querySelectorAll('.dnf img')];
    return { room: !!document.querySelector('.dnf-roomlog'), lines: document.querySelectorAll('.dnf-roomlog p').length,
      first: document.querySelector('.dnf-roomlog p')?.textContent, chan: document.querySelector('.dnf-chan')?.textContent,
      fatigue: document.querySelector('.dnf-fatigue')?.textContent, serias: !!document.querySelector('.dnf-npc'),
      hotspots: [...document.querySelectorAll('.dnf-hotspot')].map(h => h.textContent), hud: !!document.querySelector('.dnf-hud'),
      imgsOk: imgs.every(im => im.complete && im.naturalWidth > 0), imgBad: imgs.filter(im => !(im.complete && im.naturalWidth > 0)).map(im => im.getAttribute('src')) };
  `));
  await shot('03-room');

  // 3) 赛丽亚对话 + 仓库提示
  step('dialog', await evaluate(`
    document.querySelector('.dnf-npc').click(); await new Promise(r => setTimeout(r, 200));
    const name = document.querySelector('.dnf-dialog-name')?.textContent, t0 = document.querySelector('.dnf-dialog-text')?.textContent;
    const portraitOk = (() => { const im = document.querySelector('.dnf-dialog-portrait'); return im && im.complete && im.naturalWidth > 0; })();
    const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    key(' '); await new Promise(r => setTimeout(r, 80)); const t1 = document.querySelector('.dnf-dialog-text')?.textContent;
    for (let i = 0; i < 5; i++) { key(' '); await new Promise(r => setTimeout(r, 60)); }
    const closed = !document.querySelector('.dnf-dialog');
    document.querySelectorAll('.dnf-hotspot')[0].click(); await new Promise(r => setTimeout(r, 100));
    const depotToast = [...document.querySelectorAll('.dnf-toast')].map(t => t.textContent).pop();
    return { name, t0: t0.slice(0, 16), changed: t0 !== t1, t1: t1.slice(0, 14), portraitOk, closed, depotToast };
  `));

  // 4) 去格兰之森
  step('town', await evaluate(`
    const go = [...document.querySelectorAll('.dnf-hotspot')].find(h => h.textContent.includes('格兰之森'));
    go.click(); await new Promise(r => setTimeout(r, 800));
    const mm = document.querySelector('.dnf-minimap');
    const imgs = [...document.querySelectorAll('.dnf img')];
    const info = { town: !!document.querySelector('.dnf-sign'), signRows: [...document.querySelectorAll('.dnf-sign-row')].map(r => r.textContent.trim()),
      msTitle: mm?.querySelector('h4')?.textContent, cells: [...document.querySelectorAll('.dnf-mapcell')].map(c => c.textContent),
      chan: document.querySelector('.dnf-chan')?.textContent, activity: document.querySelector('.dnf-activity')?.textContent,
      npc: document.querySelector('.dnf-npc-name')?.textContent, imgsOk: imgs.every(im => im.complete && im.naturalWidth > 0) };
    document.querySelector('.dnf-activity').click(); await new Promise(r => setTimeout(r, 100));
    info.actToast = [...document.querySelectorAll('.dnf-toast')].map(t => t.textContent).pop();
    document.querySelector('.dnf-npc').click(); await new Promise(r => setTimeout(r, 100));
    info.bubble = document.querySelector('.dnf-bubble')?.textContent || '';
    return info;
  `));
  await shot('04-town');

  // 5) 进入洛兰：移动 + 普攻 + 技能
  step('fight', await evaluate(`
    document.querySelector('.dnf-sign-row.main').click();
    for (let i = 0; i < 30; i++) { if (document.querySelector('.dnf-fight')) break; await new Promise(r => setTimeout(r, 60)); }
    await new Promise(r => setTimeout(r, 500));
    const st = window.__dnf.f;
    const hero = document.querySelector('.dnf-ent.hero');
    const info = { fight: !!document.querySelector('.dnf-fight'), loc: document.querySelector('.dnf-topbar .loc')?.textContent,
      heroName: hero.querySelector('.dnf-ename')?.textContent, enemies: document.querySelectorAll('.dnf-ent.goblin').length,
      hud: !!document.querySelector('.dnf-hud'), skillSlots: document.querySelectorAll('.dnf-hud-row .dnf-slotbox').length,
      bgOk: (() => { const b = document.querySelector('.dnf .dnf-bg'); return !!(b && b.complete && b.naturalWidth === 800); })(),
      heroOk: (() => { const im = hero.querySelector('img'); return im.complete && im.naturalWidth > 0; })(),
      px0: Math.round(st.px) };
    const kd = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    const ku = (k) => window.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true }));
    kd('ArrowRight'); await new Promise(r => setTimeout(r, 350)); ku('ArrowRight');
    info.px1 = Math.round(st.px); info.moved = info.px1 > info.px0 + 30; info.face = st.face;
    // 把最近的一只怪挪到刀口前面，按 X
    const e = st.enemies.find(e => !e.dead);
    st.px = 400; st.py = e.y; st.face = 1; e.x = 452;
    await new Promise(r => setTimeout(r, 40));
    kd('x'); ku('x'); await new Promise(r => setTimeout(r, 320));
    info.afterX = { ehp: Math.round(e.hp), combo: st.combo, killed: st.kills };
    // 技能 C
    kd('c'); ku('c'); await new Promise(r => setTimeout(r, 120));
    info.afterC = { cd: +st.cdC.toFixed(2), mp: Math.round(st.mp), ehp: Math.round(e.hp), dead: e.dead };
    info.comboUi = document.querySelector('.dnf-combo')?.textContent;
    info.rate = document.querySelector('.dnf-rate')?.innerText.replace(/\\n/g, ' | ');
    return info;
  `));
  await shot('05-fight');

  // 6) 打完 10 只 → 通关翻牌
  step('clear', await evaluate(`
    const st = window.__dnf.f;
    const kd = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    const ku = (k) => window.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true }));
    for (let round = 0; round < 14 && st.kills < st.total; round++) {
      for (const e of st.enemies) if (!e.dead) { e.x = 452; e.y = 470; e.hp = 1; }
      st.px = 400; st.py = 470; st.face = 1; st.attack = 0; st.mp = 100;
      await new Promise(r => setTimeout(r, 60));
      kd('x'); ku('x'); await new Promise(r => setTimeout(r, 300));
    }
    for (let i = 0; i < 30; i++) { if (document.querySelector('.dnf-overlay')) break; await new Promise(r => setTimeout(r, 100)); }
    await new Promise(r => setTimeout(r, 300));
    return { kills: st.kills, total: st.total, gold: st.gold, combo: st.combo, overlay: !!document.querySelector('.dnf-overlay'),
      title: document.querySelector('.dnf-clear-title')?.textContent, cards: document.querySelectorAll('.dnf-card').length,
      sub: document.querySelector('.dnf-flip-sub')?.textContent };
  `));
  await shot('06-flip');
  step('flip', await evaluate(`
    const cards = [...document.querySelectorAll('.dnf-card')];
    cards[1].click(); await new Promise(r => setTimeout(r, 120));
    cards[2].click(); // 第二张不该再能翻
    const flipped = cards.filter(c => c.classList.contains('flipped')).length;
    await new Promise(r => setTimeout(r, 550));
    const front = cards[1].querySelector('.dnf-card-front');
    const next = [...document.querySelectorAll('.dnf-overlay .dnf-btn')].find(b => b.textContent === '查看结算');
    const vis = next && next.style.display !== 'none';
    return { flipped, frontName: front.querySelector('.dnf-card-name')?.textContent, gold: front.querySelector('.dnf-card-gold')?.textContent, nextVisible: !!vis };
  `));
  step('result', await evaluate(`
    const next = [...document.querySelectorAll('.dnf-overlay .dnf-btn')].find(b => b.textContent === '查看结算');
    next.click(); await new Promise(r => setTimeout(r, 400));
    const res = document.querySelector('.dnf-result');
    return { result: !!res, rank: res?.querySelector('.dnf-rankbadge')?.textContent, rankName: res?.querySelector('.dnf-result-rankname')?.textContent.slice(0, 12),
      stats: [...res.querySelectorAll('.dnf-statlist > div')].map(d => d.textContent),
      rewards: [...res.querySelectorAll('.dnf-reward > div')].map(d => d.textContent),
      btns: [...res.querySelectorAll('.dnf-result-btns .dnf-btn')].map(b => b.textContent) };
  `));
  await shot('07-result');

  // 7) 返回城镇 → 再次进入 → 菜单按钮回选择角色 → 关闭
  step('nav', await evaluate(`
    [...document.querySelectorAll('.dnf-result-btns .dnf-btn')].find(b => b.textContent === '返回城镇').click();
    await new Promise(r => setTimeout(r, 500));
    const backTown = !!document.querySelector('.dnf-sign');
    document.querySelector('.dnf-sign-row.main').click(); await new Promise(r => setTimeout(r, 500));
    const inFight2 = !!document.querySelector('.dnf-fight');
    document.querySelector('.dnf-hud-center .cbtn').click(); await new Promise(r => setTimeout(r, 500));
    const backSelect = !!document.querySelector('.dnf-select-title');
    return { backTown, inFight2, backSelect };
  `));
  step('exit', await evaluate(`
    const win = [...document.querySelectorAll('.xp-window')].find(e => e.querySelector('.dnf'));
    win.querySelector('.cap-close').click(); await new Promise(r => setTimeout(r, 500));
    const gone = !document.querySelector('.dnf');
    window.__xp.launch('dnf'); await new Promise(r => setTimeout(r, 900));
    const again = !!document.querySelector('.dnf-select-title');
    return { gone, again };
  `));

  const NET_IGNORE = /\/media\/.*\.(mp3|wav)$/; // 页面上千千静听曲库在开局自行预读，被 DNF 窗口抢焦时浏览器会中断——与 DNF 无关
  const errors = events.filter((e) => (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') || (e.method === 'Runtime.exceptionThrown') || (e.method === 'Network.loadingFailed')).map((e) => {
    if (e.method === 'Log.entryAdded') return 'LOG ' + e.params.entry.text;
    if (e.method === 'Runtime.exceptionThrown') return 'EXC ' + (e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
    return 'NET ' + e.params.errorText + ' ' + (reqUrl.get(e.params.requestId) || e.params.requestId || '');
  }).filter((m) => !(m.startsWith('NET ') && NET_IGNORE.test(m)));
  report.errors = errors;
  console.log(JSON.stringify(report, null, 1));
  cleanup();
  process.exit(errors.length ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });