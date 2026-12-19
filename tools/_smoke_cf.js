'use strict';
// CF（穿越火线 · 细节强化版）冒烟：登录器（公告页签/键盘选大区/连接进度）→ 大厅（横条卡/参数预览/双击装备/局部刷新/空态页签/设置）
// → 房间（军衔/房主/VIP/空位邀请/聊天频道/准备-取消-倒计时）→ 载入（名单/俯视图/贴士/百分比）→ 战斗（爆头/连杀/ACE/切枪/换弹/暂停/阵亡复活）
// → 结算（16 人战绩表/经验）→ 返回大厅 → 第二轮背包 3（AWM 开镜）→ 失败结算 → 再来一局 → 关闭重开。截图 + JSON。
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.QY_BASE || 'http://127.0.0.1:5180';
const SHOT_DIR = process.env.SHOT_DIR || path.join(__dirname, '..', '.audit-shots', 'cf');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const profile = path.join(process.env.TEMP || '/tmp', 'cf-cdp-' + Date.now());
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,900',
    '--user-data-dir=' + profile, '--remote-debugging-pipe',
  ], { stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });
  const cleanup = () => { try { chrome.kill(); } catch {} };
  process.on('exit', cleanup);

  let seq = 0; const pending = new Map(); const events = []; const reqUrl = new Map(); let buf = '';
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

  // 1) 启动 → 登录器
  step('launch', await evaluate(`
    window.__xp.launch('cf');
    for (let i = 0; i < 60; i++) { if (document.querySelector('.cf-login-main')) break; await new Promise(r => setTimeout(r, 100)); }
    await new Promise(r => setTimeout(r, 500));
    const win = [...document.querySelectorAll('.xp-window')].find(e => e.querySelector('.cf'));
    const r = win.getBoundingClientRect(); const st = document.querySelector('.cf').getBoundingClientRect();
    const row0 = document.querySelector('.cf-srv-row');
    return { hasLogin: !!document.querySelector('.cf-login-main'), winBox: [r.left, r.top, r.width, r.height].map(Math.round), stageBox: [st.width, st.height].map(Math.round),
      logo: document.querySelector('.cf-logo')?.textContent, chips: [...document.querySelectorAll('.cf-chip')].map(c => c.textContent),
      noticeTabs: [...document.querySelectorAll('.cf-notice-tabs .t')].map(t => t.textContent), noticeOn: document.querySelector('.cf-notice-tabs .t.on')?.textContent,
      newsCount: document.querySelectorAll('.cf-news').length, news0: document.querySelector('.cf-news')?.textContent.slice(0, 26),
      bannerHasBg: getComputedStyle(document.querySelector('.cf-login-banner')).backgroundImage.includes('bg-login-banner'),
      tabs: [...document.querySelectorAll('.cf-tab')].map(t => t.textContent), rows: document.querySelectorAll('.cf-srv-row').length,
      headCols: [...document.querySelectorAll('.cf-srv-head span')].map(s => s.textContent),
      row0: row0?.textContent, row0New: row0?.querySelector('.new')?.textContent, row0Load: row0?.querySelectorAll('.loadbar i').length, row0Ping: row0?.querySelector('.ping')?.textContent ?? null, row0Ver: row0?.querySelector('.ver')?.textContent, row0St: row0?.querySelector('.st')?.textContent, downTag: document.querySelector('.cf-srv-row.down .down-tag')?.textContent ?? null,
      regBtns: [...document.querySelectorAll('.cf-reg .cf-btn')].map(b => b.textContent),
      startBtn: document.querySelector('.cf-login-start')?.textContent, version: document.querySelector('.cf-ver')?.textContent, legalTxt: document.querySelector('.cf-legal-txt')?.textContent.slice(0, 40), legalLogos: [...document.querySelectorAll('.cf-legal-logos span')].map(s => s.textContent),
      imgsOk: [...document.querySelectorAll('.cf img')].every(im => im.complete && im.naturalWidth > 0) };
  `));
  await shot('01-login');

  // 2) 公告页签 + 选择大区 + 键盘 + 连接进度 → 大厅
  step('loginOps', await evaluate(`
    const rows = () => [...document.querySelectorAll('.cf-srv-row')];
    [...document.querySelectorAll('.cf-notice-tabs .t')].find(t => t.textContent === '活动').click(); await new Promise(r => setTimeout(r, 100));
    const actNews = { on: document.querySelector('.cf-notice-tabs .t.on')?.textContent, count: document.querySelectorAll('.cf-news').length, first: document.querySelector('.cf-news')?.textContent.slice(0, 20) };
    [...document.querySelectorAll('.cf-notice-tabs .t')].find(t => t.textContent === '公告').click(); await new Promise(r => setTimeout(r, 100));
    rows()[7].click(); await new Promise(r => setTimeout(r, 100));
    const downToast = [...document.querySelectorAll('.cf-toast')].map(t => t.textContent).pop();
    document.querySelector('.cf-login-start').click(); await new Promise(r => setTimeout(r, 100));
    const noSrvToast = [...document.querySelectorAll('.cf-toast')].map(t => t.textContent).pop();
    [...document.querySelectorAll('.cf-tab')][1].click(); await new Promise(r => setTimeout(r, 120));
    const unicomRows = rows().length; const unicomFirst = rows()[0].textContent;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); await new Promise(r => setTimeout(r, 80));
    const k1 = document.querySelector('.cf-srv-row.on')?.textContent.slice(0, 10);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); await new Promise(r => setTimeout(r, 80));
    const k2 = document.querySelector('.cf-srv-row.on')?.textContent.slice(0, 10);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); await new Promise(r => setTimeout(r, 80));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); await new Promise(r => setTimeout(r, 230));
    const conn = { btn: document.querySelector('.cf-login-start')?.textContent, disabled: document.querySelector('.cf-login-start')?.disabled, txt: document.querySelector('.cf-connect span')?.textContent, shown: getComputedStyle(document.querySelector('.cf-connect')).display !== 'none', rowConnecting: !!document.querySelector('.cf-srv-row.connecting') };
    return { actNews, downToast, noSrvToast, unicomRows, unicomFirst, k1, k2, conn };
  `));
  await shot('00-login-connect');
  step('toLobby', await evaluate(`
    for (let i = 0; i < 40; i++) { if (document.querySelector('.cf-lobby-left')) break; await new Promise(r => setTimeout(r, 80)); }
    await new Promise(r => setTimeout(r, 700));
    return { lobby: !!document.querySelector('.cf-lobby-left'), connGone: !document.querySelector('.cf-connect') };
  `));

  // 3) 大厅：横条武器卡 / 预览 / 双击装备 / 滚动保持 / 未拥有 / 防具 / 空态页签 / 设置
  step('lobby', await evaluate(`
    const cards = () => [...document.querySelectorAll('.cf-wh-cards .cf-wcard')];
    const card = (n) => cards().find(c => c.querySelector('.l1 b')?.textContent === n);
    const pvName = () => document.querySelector('.cf-preview .pv-name')?.textContent;
    const info = { navBtns: [...document.querySelectorAll('.cf-nav > .cf-btn')].map(b => b.textContent),
      pname: document.querySelector('.cf-nav .pname')?.textContent, pinfo: document.querySelector('.cf-pinfo')?.textContent.replace(/\\s+/g, ' '),
      subTabs: [...document.querySelectorAll('.cf-sub-tabs .t')].map(t => t.textContent),
      gear: [...document.querySelectorAll('.cf-gear .cf-gcard')].map(c => c.querySelector('.nm')?.textContent + '|' + c.querySelector('.ty')?.textContent),
      armorLine: document.querySelector('.cf-gear-gear .cf-strip')?.textContent,
      cardCount: cards().length, cardNames: cards().map(c => c.querySelector('.l1 b')?.textContent),
      card0: cards()[0]?.textContent.replace(/\\s+/g, ' '), card0Img: (() => { const im = cards()[0]?.querySelector('img'); return !!(im && im.complete && im.naturalWidth > 0); })(),
      lockedCount: document.querySelectorAll('.cf-wh-cards .cf-wcard.locked').length,
      tabs: [...document.querySelectorAll('.cf-panel-tabs .t')].map(t => t.textContent),
      pv: { name: pvName(), type: document.querySelector('.cf-preview .pv-type')?.textContent, desc: document.querySelector('.cf-preview .pv-desc')?.textContent,
        stats: [...document.querySelectorAll('.cf-preview .pv-stat')].map(s => s.textContent), price: document.querySelector('.cf-preview .pv-price')?.textContent, btn: document.querySelector('.pv-btn')?.textContent } };
    card('M4A1').click(); await new Promise(r => setTimeout(r, 120));
    info.afterClick = { pvName: pvName(), pvStats: [...document.querySelectorAll('.cf-preview .pv-stat')].map(s => s.textContent).join(' '), equipped: window.__cf.equipped.primary, btn: document.querySelector('.pv-btn')?.textContent };
    card('M4A1').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await new Promise(r => setTimeout(r, 150));
    info.afterDbl = { equipped: window.__cf.equipped.primary, gear0: document.querySelector('.cf-gear .cf-gcard .nm')?.textContent, badge: card('M4A1')?.querySelector('.st')?.textContent, toast: [...document.querySelectorAll('.cf-toast')].map(t => t.textContent).pop() };
    const box = document.querySelector('.cf-wh-cards'); box.scrollTop = 120;
    card('AWM狙击枪').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await new Promise(r => setTimeout(r, 150));
    info.scrollKept = { top: box.scrollTop, sameEl: box === document.querySelector('.cf-wh-cards'), equipped: window.__cf.equipped.primary };
    card('M4A1-迷彩').click(); await new Promise(r => setTimeout(r, 120));
    const lockBtn = document.querySelector('.pv-btn');
    info.locked = { btn: lockBtn?.textContent, disabled: lockBtn?.disabled, pv: pvName() };
    card('M4A1-迷彩').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await new Promise(r => setTimeout(r, 120));
    info.lockedAfterDbl = window.__cf.equipped.primary;
    card('防弹衣').click(); await new Promise(r => setTimeout(r, 120));
    const ab = document.querySelector('.pv-btn'); info.armorBtn1 = ab?.textContent; ab.click(); await new Promise(r => setTimeout(r, 150));
    info.armorOff = { equipped: window.__cf.equipped.armor, line: document.querySelector('.cf-gear-gear .cf-strip')?.textContent, toast: [...document.querySelectorAll('.cf-toast')].map(t => t.textContent).pop(), btn: document.querySelector('.pv-btn')?.textContent };
    document.querySelector('.pv-btn').click(); await new Promise(r => setTimeout(r, 150));
    info.armorOn = { equipped: window.__cf.equipped.armor, line: document.querySelector('.cf-gear-gear .cf-strip')?.textContent };
    [...document.querySelectorAll('.cf-panel-tabs .t')].find(t => t.textContent === '角色').click(); await new Promise(r => setTimeout(r, 120));
    info.emptyTab = { text: document.querySelector('.cf-empty')?.textContent, cards: cards().length, pvHidden: getComputedStyle(document.querySelector('.cf-preview')).display === 'none' };
    [...document.querySelectorAll('.cf-panel-tabs .t')].find(t => t.textContent === '武器').click(); await new Promise(r => setTimeout(r, 150));
    info.backWeapon = { cards: cards().length, pvShown: getComputedStyle(document.querySelector('.cf-preview')).display !== 'none' };
    card('AK-47').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await new Promise(r => setTimeout(r, 150));
    info.finalPrimary = window.__cf.equipped.primary;
    document.querySelector('.cf-nav .gear-btn').click(); await new Promise(r => setTimeout(r, 120));
    info.settings = !!document.querySelector('.cf-settings');
    [...document.querySelectorAll('.cf-settings .cf-btn')].find(b => b.textContent === '关 闭').click(); await new Promise(r => setTimeout(r, 100));
    info.settingsClosed = !document.querySelector('.cf-settings');
    return info;
  `));
  await shot('02-lobby');

  // 4) 房间
  step('room', await evaluate(`
    [...document.querySelectorAll('.cf-nav .cf-btn')].find(b => b.textContent === '开始游戏').click();
    for (let i = 0; i < 30; i++) { if (document.querySelector('.cf-room-right')) break; await new Promise(r => setTimeout(r, 80)); }
    await new Promise(r => setTimeout(r, 350));
    const bagNames = () => [...document.querySelectorAll('.cf-bagitem .n')].map(n => n.textContent);
    const info = { room: !!document.querySelector('.cf-room-right'),
      banner: { host: document.querySelector('.cf-room-banner .host')?.textContent, title: document.querySelector('.cf-room-banner b')?.textContent, cnt: document.querySelector('.cf-room-banner .cnt')?.textContent },
      roomno: document.querySelector('.cf-mapthumb .roomno')?.textContent, minimaps: [...document.querySelectorAll('.cf-minimaps .mm span')].map(s => s.textContent), mmOn: document.querySelectorAll('.cf-minimaps .mm.on').length,
      infos: [...document.querySelectorAll('.cf-info-row')].map(r => r.textContent.replace(/\\s+/g, '')), mapName: document.querySelector('.cf-mapthumb b')?.textContent,
      teams: [...document.querySelectorAll('.cf-team h6')].map(h => h.textContent), prowCounts: [...document.querySelectorAll('.cf-team')].map(t => t.querySelectorAll('.cf-prow').length),
      medals: document.querySelectorAll('.cf-prow .medal').length, vips: document.querySelectorAll('.cf-prow .vip').length, ownerTags: document.querySelectorAll('.cf-prow .ownertag').length,
      readyTags: document.querySelectorAll('.cf-prow .tag.ready').length, me: document.querySelector('.cf-prow.me')?.textContent, empties: document.querySelectorAll('.cf-prow.empty').length,
      bag1: bagNames(), bagTabs: [...document.querySelectorAll('.cf-bag-tabs .b')].map(b => b.textContent), acts: [...document.querySelectorAll('.cf-room-actions .cf-btn')].map(b => b.textContent),
      chatTabs: [...document.querySelectorAll('.cf-chat-tabs .ct')].map(t => t.textContent), chatOn: document.querySelector('.cf-chat-tabs .ct.on')?.textContent,
      imgsOk: [...document.querySelectorAll('.cf img')].every(im => im.complete && im.naturalWidth > 0) };
    [...document.querySelectorAll('.cf-bag-tabs .b')][1].click(); await new Promise(r => setTimeout(r, 120)); info.bag2 = bagNames();
    [...document.querySelectorAll('.cf-bag-tabs .b')][2].click(); await new Promise(r => setTimeout(r, 120)); info.bag3 = bagNames();
    [...document.querySelectorAll('.cf-bag-tabs .b')][0].click(); await new Promise(r => setTimeout(r, 120));
    document.querySelector('.cf-prow.empty').click(); await new Promise(r => setTimeout(r, 100));
    info.inviteToastEmpty = [...document.querySelectorAll('.cf-toast')].map(t => t.textContent).pop();
    const inp = document.querySelector('.cf-chatinput input');
    inp.value = '来，运输船单挑'; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise(r => setTimeout(r, 120));
    info.myChat = [...document.querySelectorAll('.cf-chatlog div')].map(d => d.textContent).pop();
    await new Promise(r => setTimeout(r, 700));
    info.botReply = [...document.querySelectorAll('.cf-chatlog div')].map(d => d.textContent).pop();
    [...document.querySelectorAll('.cf-chat-tabs .ct')].find(t => t.textContent === '战队').click(); await new Promise(r => setTimeout(r, 100));
    info.teamLog = [...document.querySelectorAll('.cf-chatlog div')].map(d => d.textContent);
    inp.value = '战队集合'; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await new Promise(r => setTimeout(r, 120));
    info.teamMine = [...document.querySelectorAll('.cf-chatlog div')].map(d => d.textContent).pop();
    [...document.querySelectorAll('.cf-chat-tabs .ct')].find(t => t.textContent === '普通').click(); await new Promise(r => setTimeout(r, 100));
    info.backNormalLast = [...document.querySelectorAll('.cf-chatlog div')].map(d => d.textContent).pop();
    const rbtn = () => document.querySelector('.cf-room-actions .cf-btn.green, .cf-room-actions .cf-btn.orange');
    rbtn().click(); await new Promise(r => setTimeout(r, 200));
    info.ready1 = { btn: rbtn()?.textContent, me: document.querySelector('.cf-prow.me')?.textContent, othersReady: document.querySelectorAll('.cf-prow .tag.ready').length };
    rbtn().click(); await new Promise(r => setTimeout(r, 700));
    info.readyCancel = { btn: rbtn()?.textContent, me: document.querySelector('.cf-prow.me')?.textContent, countdown: !!document.querySelector('.cf-countdown') };
    rbtn().click();
    for (let i = 0; i < 20; i++) { if (document.querySelector('.cf-countdown')) break; await new Promise(r => setTimeout(r, 80)); }
    info.countdownShown = { on: !!document.querySelector('.cf-countdown'), n: document.querySelector('.cf-countdown b')?.textContent, disabled: rbtn()?.disabled !== false };
    return info;
  `));
  await shot('03-room');
  step('countdown', await evaluate(`
    await new Promise(r => setTimeout(r, 1300));
    const mid = { text: document.querySelector('.cf-countdown b')?.textContent };
    for (let i = 0; i < 40; i++) { if (document.querySelector('.cf-load-stage')) break; await new Promise(r => setTimeout(r, 80)); }
    await new Promise(r => setTimeout(r, 150));
    return { mid, loading: !!document.querySelector('.cf-load-stage'), name: document.querySelector('.cf-load-info h2')?.textContent, mode: document.querySelector('.cf-load-info .mode')?.textContent,
      tip0: document.querySelector('.cf-load-tip')?.textContent, pct: document.querySelector('.cf-load-bar .pct')?.textContent,
      rosterT: [...document.querySelectorAll('.cf-lr-col.t .cf-lr-row .nm')].map(n => n.textContent), rosterB: [...document.querySelectorAll('.cf-lr-col.b .cf-lr-row .nm')].map(n => n.textContent),
      meRow: document.querySelector('.cf-lr-row.me')?.textContent, mini: document.querySelector('.cf-load-mini span')?.textContent, miniBlocks: document.querySelectorAll('.cf-load-mini i').length,
      bgOk: (() => { const b = document.querySelector('.cf-load-bg'); return !!(b && b.complete && b.naturalWidth > 0); })(),
      tipVisible: !!document.querySelector('.cf-load-tip') };
  `));
  await shot('04-loading');
  step('loadingTip', await evaluate(`
    const t0 = document.querySelector('.cf-load-tip')?.textContent;
    await new Promise(r => setTimeout(r, 1250));
    const t1 = document.querySelector('.cf-load-tip')?.textContent;
    return { changed: t0 !== t1, t0, t1 };
  `));

  // 5) 战斗
  step('battle', await evaluate(`
    for (let i = 0; i < 60; i++) { if (document.querySelector('.cf-fight')) break; await new Promise(r => setTimeout(r, 100)); }
    await new Promise(r => setTimeout(r, 1400));
    const b = window.__cf.b;
    return { fight: !!document.querySelector('.cf-fight'), enemies: document.querySelectorAll('.cf-ent').length, radarDots: document.querySelectorAll('.cf-radar .dot').length,
      gunOk: (() => { const g = document.querySelector('.cf-gun'); return !!(g && g.complete && g.naturalWidth > 0); })(),
      bgOk: (() => { const g = document.querySelector('.cf-fight img.bg'); return !!(g && g.complete && g.naturalWidth > 0); })(),
      weapon: document.querySelector('.cf-hud-br .wname')?.textContent, ammo: document.querySelector('.cf-hud-br .ammo')?.textContent,
      score: [...document.querySelectorAll('.cf-score .n')].map(n => n.textContent), clock: document.querySelector('.cf-clock')?.textContent,
      radarLabel: document.querySelector('.cf-radar-label')?.textContent, hp: b.hp, ac: b.ac,
      vit: [...document.querySelectorAll('.cf-vit span')].map(s => s.textContent) };
  `));
  await shot('05-battle');
  step('shoot', await evaluate(`
    const b = window.__cf.b; const fight = document.querySelector('.cf-fight');
    const fire = (cx, cy) => fight.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: cx, clientY: cy }));
    const waitEnemy = async () => { for (let i = 0; i < 50 && !b.enemies.length; i++) await new Promise(r => setTimeout(r, 100)); return b.enemies[0]; };
    const e1 = await waitEnemy(); const r1 = e1.el.getBoundingClientRect();
    fire(r1.left + r1.width / 2, r1.top + r1.height * 0.12);
    await new Promise(r => setTimeout(r, 100));
    const afterHead = { kills: b.kills, headshots: b.headshots, score: b.score, ammo: b.ammo, shots: b.shots, hits: b.hits,
      feed: document.querySelector('.cf-feed div')?.textContent, hitmark: !!document.querySelector('.cf-hitmark.head'), float: [...document.querySelectorAll('.cf-float')].map(d => d.textContent).pop(),
      shells: document.querySelectorAll('.cf-shell').length };
    await new Promise(r => setTimeout(r, 200));
    const e2 = await waitEnemy(); await new Promise(r => setTimeout(r, 120)); const r2 = e2.el.getBoundingClientRect();
    fire(r2.left + r2.width / 2, r2.top + r2.height * 0.62); await new Promise(r => setTimeout(r, 120));
    const afterBody = { kills: b.kills, headshots: b.headshots, score: b.score, ammo: b.ammo, hits: b.hits, streak: b.streak, streakText: document.querySelector('.cf-streak')?.textContent };
    await new Promise(r => setTimeout(r, 250));
    const e3 = await waitEnemy(); await new Promise(r => setTimeout(r, 120)); const r3 = e3.el.getBoundingClientRect();
    fire(r3.left + r3.width / 2, r3.top + r3.height * 0.2); await new Promise(r => setTimeout(r, 120));
    const aceEl = document.querySelector('.cf-ace');
    const afterThird = { kills: b.kills, streak: b.streak, streakText: document.querySelector('.cf-streak')?.textContent, aceShown: !!(aceEl && getComputedStyle(aceEl).display !== 'none'), score: b.score, headshots: b.headshots };
    return { afterHead, afterBody, afterThird };
  `));
  step('weapons', await evaluate(`
    const b = window.__cf.b; const fight = document.querySelector('.cf-fight');
    const fire = (cx, cy) => fight.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: cx, clientY: cy }));
    const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    key('2'); await wait(320);
    const sec = { slot: b.slot, wname: document.querySelector('.cf-hud-br .wname')?.textContent, ammo: document.querySelector('.cf-hud-br .ammo')?.textContent, pistolClass: document.querySelector('.cf-gun').classList.contains('pistol') };
    const shotsBefore = b.shots; fire(400, 130); await wait(380);
    sec.afterFire = { shotsInc: b.shots - shotsBefore, ammo: document.querySelector('.cf-hud-br .ammo')?.textContent };
    key('3'); await wait(320);
    const knife = { slot: b.slot, wname: document.querySelector('.cf-hud-br .wname')?.textContent, ammo: document.querySelector('.cf-hud-br .ammo')?.textContent, knifeOn: document.querySelector('.cf-knife').classList.contains('on'), gunHidden: document.querySelector('.cf-gun').classList.contains('hide') };
    for (let i = 0; i < 50 && !b.enemies.length; i++) await wait(100);
    let melee = null;
    if (b.enemies.length) { const r = b.enemies[0].el.getBoundingClientRect(); const k0 = b.kills; fire(r.left + r.width / 2, r.top + r.height / 2); await wait(120); melee = { killsInc: b.kills - k0, feed: document.querySelector('.cf-feed div')?.textContent }; }
    await wait(500); key('1'); await wait(320);
    const back = { slot: b.slot, wname: document.querySelector('.cf-hud-br .wname')?.textContent, ammo: document.querySelector('.cf-hud-br .ammo')?.textContent };
    key('r'); await wait(120);
    const reloading = { reloading: b.reloading, label: document.querySelector('.cf-reloading')?.textContent };
    await wait(1600);
    const reloaded = { reloading: b.reloading, label: document.querySelector('.cf-reloading')?.textContent, ammoUi: document.querySelector('.cf-hud-br .ammo')?.textContent, ammo: b.mags.primary.ammo, res: b.mags.primary.res };
    return { sec, knife, melee, back, reloading, reloaded };
  `));
  step('pause', await evaluate(`
    const b = window.__cf.b; const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    key('Escape'); await wait(150);
    const p = { paused: b.paused, modal: !!document.querySelector('.cf-pause'), title: document.querySelector('.cf-pause h4')?.textContent, btns: [...document.querySelectorAll('.cf-pause .cf-btn')].map(x => x.textContent) };
    const t0 = b.timeLeft; await wait(450); const frozen = Math.abs(b.timeLeft - t0) < 0.01;
    return { p, frozen };
  `));
  await shot('07-battle-pause');
  step('resume', await evaluate(`
    const b = window.__cf.b; const key = (k) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    key('Escape'); await wait(150);
    return { paused: b.paused, modalGone: !document.querySelector('.cf-pause') };
  `));
  step('death', await evaluate(`
    const b = window.__cf.b; const wait = (ms) => new Promise(r => setTimeout(r, ms));
    b.ac = 0; b.hp = 22; b.syncHud(); await wait(120);
    const lowOn = document.querySelector('.cf-low').classList.contains('on');
    b.hp = 4; b.dead = false;
    let deadUi = false;
    for (let i = 0; i < 70; i++) { await wait(100); if (b.dead) { deadUi = !!document.querySelector('.cf-dead'); break; } }
    const atDeath = { dead: b.dead, deadUi, deaths: b.deaths, botKills: b.botKills };
    for (let i = 0; i < 40; i++) { await wait(100); if (!b.dead) break; }
    return { lowOn, atDeath, respawned: { dead: b.dead, hp: b.hp, ac: b.ac, deadUi: !!document.querySelector('.cf-dead') } };
  `));
  // 6) 终局 → 结算
  step('result', await evaluate(`
    const b = window.__cf.b; const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const fight = document.querySelector('.cf-fight');
    b.kills = 19; b.score = 1500; b.headshots = 6; b.deaths = 1; b.best = 3;
    for (let i = 0; i < 50 && !b.enemies.length; i++) await wait(100);
    await wait(100); const e = b.enemies[0]; const r = e.el.getBoundingClientRect();
    fight.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height * 0.12 }));
    await wait(600);
    const res = document.querySelector('.cf-result');
    return { kills: b.kills, over: b.over, result: !!res, title: res?.querySelector('h2')?.textContent, titleClass: res?.querySelector('h2')?.className,
      scoreLine: res?.querySelector('.cf-result-score')?.textContent.replace(/\\s+/g, ' '),
      headCols: [...res.querySelectorAll('.cf-rt-head span')].map(s => s.textContent),
      rowCount: res.querySelectorAll('.cf-rt-row').length, sep: res.querySelector('.cf-rt-sep')?.textContent,
      meRow: res.querySelector('.cf-rt-row.me')?.textContent.replace(/\\s+/g, ' '), meRowPos: [...res.querySelectorAll('.cf-rt-row')].indexOf(res.querySelector('.cf-rt-row.me')),
      firstRow: res.querySelector('.cf-rt-row')?.textContent.replace(/\\s+/g, ' '),
      mine: res?.querySelector('.cf-result-mine .msum')?.textContent.replace(/\\s+/g, ' '), etxt: res?.querySelector('.etxt')?.textContent,
      expW: res?.querySelector('.mexp .exp i')?.style.width,
      btns: [...res.querySelectorAll('.cf-result-btns .cf-btn')].map(x => x.textContent), stateExp: Math.round(window.__cf.expPct) };
  `));
  await shot('06-result');

  // 7) 返回大厅 → 第二轮：房间选背包 3（AWM）→ 准备 → 载入 → 战斗开镜
  step('round2', await evaluate(`
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    [...document.querySelectorAll('.cf-result-btns .cf-btn')].find(x => x.textContent === '返回大厅').click(); await wait(450);
    const backLobby = !!document.querySelector('.cf-lobby-left');
    const expNow = document.querySelector('.cf-lobby-left .cf-pinfo .exp i')?.style.width;
    [...document.querySelectorAll('.cf-nav .cf-btn')].find(b => b.textContent === '开始游戏').click(); await wait(350);
    const room2 = !!document.querySelector('.cf-room-right');
    [...document.querySelectorAll('.cf-bag-tabs .b')][2].click(); await wait(150);
    const bagNames = [...document.querySelectorAll('.cf-bagitem .n')].map(n => n.textContent);
    [...document.querySelectorAll('.cf-room-actions .cf-btn')].find(b => b.textContent === '准备').click();
    for (let i = 0; i < 90; i++) { if (document.querySelector('.cf-fight')) break; await wait(100); }
    await wait(500);
    const b = window.__cf.b; const aceEl = document.querySelector('.cf-ace');
    return { backLobby, expNow, room2, bagNames, fight2: !!document.querySelector('.cf-fight'), fresh: { kills: b.kills, score: b.score, time: Math.round(b.timeLeft), weapon: document.querySelector('.cf-hud-br .wname')?.textContent, ammo: document.querySelector('.cf-hud-br .ammo')?.textContent, aceHidden: !aceEl || getComputedStyle(aceEl).display === 'none', gunSrc: document.querySelector('.cf-gun')?.getAttribute('src'), gunOk: (() => { const g = document.querySelector('.cf-gun'); return !!(g && g.complete && g.naturalWidth > 0); })() } };
  `));
  await shot('08a-awm-hip');
  step('awm', await evaluate(`
    const b = window.__cf.b; const fight = document.querySelector('.cf-fight'); const wait = (ms) => new Promise(r => setTimeout(r, ms));
    fight.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 520, clientY: 360 })); await wait(150);
    fight.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 520, clientY: 360 })); await wait(150);
    const sc = document.querySelector('.cf-scope'); const cr = document.querySelector('.cf-cross');
    return { scope: b.scope, scopeOn: sc.classList.contains('on'), crossHidden: cr ? cr.style.display === 'none' : null, sx: sc.style.getPropertyValue('--sx'), sy: sc.style.getPropertyValue('--sy') };
  `));
  await shot('08-battle-awm');
  step('awmShot', await evaluate(`
    const b = window.__cf.b; const fight = document.querySelector('.cf-fight'); const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const sc = document.querySelector('.cf-scope'); const cr = document.querySelector('.cf-cross');
    // 开镜直接打
    for (let i = 0; i < 50 && !b.enemies.length; i++) await wait(100);
    await wait(100); let e = b.enemies[0]; let r = e.el.getBoundingClientRect();
    const a0 = b.mags.primary.ammo;
    fight.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height * 0.65 })); await wait(150);
    const scopedFire = { ammoDec: a0 - b.mags.primary.ammo, ammoUi: document.querySelector('.cf-hud-br .ammo')?.textContent, cool: b.cool > 0, kills: b.kills };
    // 关镜
    await wait(950);
    fight.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); await wait(150);
    return { scopedFire, afterClose: { scope: b.scope, scopeOff: !sc.classList.contains('on'), crossBack: cr ? cr.style.display !== 'none' : null } };
  `));
  // 失败结算 + 再来一局
  step('lose', await evaluate(`
    const b = window.__cf.b; const wait = (ms) => new Promise(r => setTimeout(r, ms));
    b.deaths = 19; b.kills = 2; b.botKills = 19; b.ac = 0; b.hp = 1; b.dead = false; b.streak = 0;
    for (let i = 0; i < 80; i++) { await wait(100); if (b.over) break; }
    await wait(350);
    const res = document.querySelector('.cf-result');
    const out = { over: b.over, title: res?.querySelector('h2')?.textContent, loseClass: !!res?.querySelector('h2.lose'), rowCount: res?.querySelectorAll('.cf-rt-row').length };
    [...res.querySelectorAll('.cf-result-btns .cf-btn')].find(x => x.textContent === '再来一局').click();
    for (let i = 0; i < 60; i++) { if (document.querySelector('.cf-fight')) break; await wait(100); }
    await wait(300);
    out.again = window.__cf.b ? { kills: window.__cf.b.kills, botKills: window.__cf.b.botKills, time: Math.round(window.__cf.b.timeLeft) } : null;
    return out;
  `));
  step('exit', await evaluate(`
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    const win = [...document.querySelectorAll('.xp-window')].find(e => e.querySelector('.cf'));
    win.querySelector('.cap-close').click(); await wait(500);
    const gone = !document.querySelector('.cf');
    window.__xp.launch('cf'); await wait(900);
    const again = !!document.querySelector('.cf-login-main');
    return { gone, again };
  `));

  const NET_IGNORE = /\/media\/.*\.(mp3|wav)$/;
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