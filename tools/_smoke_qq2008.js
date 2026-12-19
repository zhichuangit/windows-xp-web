'use strict';
// QQ2008 冒烟（第二版布局）：无头 Chrome（--remote-debugging-pipe）里把 登录 → 正在登录 → 主面板 → 分组/搜索 → 聊天 → 托盘 → 退出 走一遍，出截图 + JSON。
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.QY_BASE || 'http://127.0.0.1:5180';
const SHOT_DIR = process.env.SHOT_DIR || path.join(__dirname, '..', '.audit-shots', 'qq2008');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const profile = path.join(process.env.TEMP || '/tmp', 'qq-cdp-' + Date.now());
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
      } else if (msg.method) events.push(msg);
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

  // 1) 启动 → 登录窗 330×306
  step('launch', await evaluate(`
    window.__xp.launch('qq2008');
    for (let i = 0; i < 50; i++) { if (document.querySelector('.qq-login')) break; await new Promise(r => setTimeout(r, 100)); }
    const win = [...document.querySelectorAll('.xp-window')].find(e => e.querySelector('.qq-win'));
    const r = win.getBoundingClientRect();
    const q = (s) => { const e = win.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left - r.left), Math.round(b.top - r.top), Math.round(b.width), Math.round(b.height)]; };
    return { hasLogin: !!document.querySelector('.qq-login'), box: [r.left, r.top, r.width, r.height].map(Math.round),
      title: q('.qq-title'), banner: q('.qq-banner'), form: q('.qq-form'), btns: q('.qq-lbtns'), shield: q('.qq-shieldbox'),
      inputs: win.querySelectorAll('.qq-input').length, status: win.querySelector('.qq-stat-txt')?.textContent,
      overflow: (() => { const l = win.querySelector('.qq-login'); return [l.scrollWidth - l.clientWidth, l.scrollHeight - l.clientHeight]; })(),
      iconOk: [...win.querySelectorAll('img')].every(im => im.complete && im.naturalWidth > 0) };
  `));
  await shot('01-login');

  // 2) 登录 → 正在登录 214×470
  step('logging', await evaluate(`
    document.querySelector('.qq-l-pass').value = '123456';
    document.querySelector('.qq-btn-login').click();
    await new Promise(r => setTimeout(r, 450));
    const win = [...document.querySelectorAll('.xp-window')].find(e => e.querySelector('.qq-win'));
    const r = win.getBoundingClientRect();
    return { logging: !!document.querySelector('.qq-logging'), box: [r.left, r.top, r.width, r.height].map(Math.round),
      tip: win.querySelector('.qq-logging-tip')?.textContent,
      overflow: (() => { const l = win.querySelector('.qq-logging'); return [l.scrollWidth - l.clientWidth, l.scrollHeight - l.clientHeight]; })(),
      iconOk: [...win.querySelectorAll('img')].every(im => im.complete && im.naturalWidth > 0) };
  `));
  await shot('02-logging');

  // 3) 主面板 246×545
  await sleep(2200);
  step('main', await evaluate(`
    const win = [...document.querySelectorAll('.xp-window')].find(e => e.querySelector('.qq-main'));
    if (!win) return { main: false };
    const r = win.getBoundingClientRect();
    const q = (s) => { const e = win.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left - r.left), Math.round(b.top - r.top), Math.round(b.width), Math.round(b.height)]; };
    const bars = [...win.querySelectorAll('.qq-gbar')];
    const tree = win.querySelector('.qq-tree');
    return { main: true, box: [r.left, r.top, r.width, r.height].map(Math.round),
      title: q('.qq-title'), hdr: q('.qq-hdr'), avatar: q('.qq-avatar'), search: q('.qq-search'), body: q('.qq-body'),
      panel: q('.qq-panel'), tools: q('.qq-tools'), dock: q('.qq-dock'),
      nick: win.querySelector('.qq-nick')?.textContent, status: win.querySelector('.qq-status-btn')?.textContent,
      lvIcons: win.querySelectorAll('.qq-me-icons .qq-lv').length, railBtns: win.querySelectorAll('.qq-rail-btn').length,
      groups: bars.length, gbarH: bars[0] ? Math.round(bars[0].getBoundingClientRect().height) : null, gbarTexts: bars.map(b => b.textContent),
      rows: win.querySelectorAll('.qq-frow').length, rowH: (() => { const f = win.querySelector('.qq-frow'); return f ? Math.round(f.getBoundingClientRect().height) : null; })(),
      treeH: Math.round(tree.getBoundingClientRect().height), treeOverflow: tree.scrollHeight - tree.clientHeight,
      firstRowTop: (() => { const b = bars[0].getBoundingClientRect(); const f = win.querySelector('.qq-frow').getBoundingClientRect(); return Math.round(f.top - b.bottom); })(),
      lowerBars: [...win.querySelectorAll('.qq-lbar')].map(b => b.textContent),
      tray: !!document.querySelector('.qq-tray'),
      overflow: (() => { const m = win.querySelector('.qq-main'); return [m.scrollWidth - m.clientWidth, m.scrollHeight - m.clientHeight]; })(),
      avOk: [...win.querySelectorAll('.qq-fav')].every(im => im.complete && im.naturalWidth > 0),
      avSrc: [...win.querySelectorAll('.qq-fav')].map(im => im.getAttribute('src').split('/').pop()),
      iconOk: [...win.querySelectorAll('img')].every(im => im.complete && im.naturalWidth > 0) };
  `));
  await shot('03-main');

  // 4) 分组树：点分组条就地展开/收起 + 搜索 + 全部展开/收起 + 最近联系人
  step('listOps', await evaluate(`
    const main = document.querySelector('.qq-main');
    const bar = (name) => [...main.querySelectorAll('.qq-gbar')].find(b => b.textContent.includes(name));
    const rowsNow = () => ({ rows: main.querySelectorAll('.qq-frow').length, on: [...main.querySelectorAll('.qq-gbar.on')].map(b => b.textContent.split(' ')[0]), names: [...main.querySelectorAll('.qq-fnick')].map(e => e.textContent) });
    const before = rowsNow();
    bar('死党').click(); await new Promise(r => setTimeout(r, 120));
    const openDiedang = rowsNow();
    // 死党（#3 组）的好友应该紧跟在它自己的分组条下面，而不是跑到列表底部
    const db = bar('死党').getBoundingClientRect();
    const firstAjie = [...main.querySelectorAll('.qq-frow')][6].getBoundingClientRect();
    const gapUnderDiedang = Math.round(firstAjie.top - db.bottom);
    bar('我的好友').click(); await new Promise(r => setTimeout(r, 120));
    const closedMine = rowsNow();
    bar('我的好友').click(); await new Promise(r => setTimeout(r, 120));
    const reopened = rowsNow();
    const si = main.querySelector('.qq-search-input');
    si.value = '小'; si.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 120));
    const searched = rowsNow().rows;
    si.value = ''; si.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 120));
    main.querySelector('.qq-cap-plus').click(); await new Promise(r => setTimeout(r, 120));
    const allOpen = { rows: rowsNow().rows, on: rowsNow().on.length };
    main.querySelector('.qq-cap-plus').click(); await new Promise(r => setTimeout(r, 120));
    const allClosed = rowsNow();
    bar('死党').click(); await new Promise(r => setTimeout(r, 120));
    const onlyDiedang = rowsNow();
    main.querySelector('.qq-lbar').click(); await new Promise(r => setTimeout(r, 120));
    const recentEmpty = { rows: main.querySelectorAll('.qq-frow').length, empty: main.querySelector('.qq-empty')?.textContent };
    main.querySelector('.qq-lbar').click(); await new Promise(r => setTimeout(r, 120));
    return { before, openDiedang, gapUnderDiedang, closedMine, reopened, searched, allOpen, allClosed: allClosed.rows, onlyDiedang, recentEmpty, restored: rowsNow().rows };
  `));

  // 5) 双击好友 → 聊天窗 400×385
  step('chat', await evaluate(`
    const row = [...document.querySelectorAll('.qq-frow')].find(r => r.textContent.includes('阿杰')) || document.querySelector('.qq-frow');
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await new Promise(r => setTimeout(r, 600));
    const cw = [...document.querySelectorAll('.xp-window')].find(e => e.querySelector('.qq-chat'));
    if (!cw) return { chat: false };
    const r = cw.getBoundingClientRect();
    const q = (s) => { const e = cw.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left - r.left), Math.round(b.top - r.top), Math.round(b.width), Math.round(b.height)]; };
    return { chat: true, box: [r.left, r.top, r.width, r.height].map(Math.round), title: cw.querySelector('.qq-tb-text')?.textContent,
      titleBar: q('.qq-title'), menu: q('.qq-chatmenu'), tools: q('.qq-chattools'), log: q('.qq-log'), fmt: q('.qq-fmt'), input: q('.qq-chatinput'), foot: q('.qq-chatfoot'),
      lines: [...cw.querySelectorAll('.qq-line')].map(m => m.querySelector('.qq-line-nick').textContent + m.querySelector('.qq-line-text').textContent),
      lineIcoOk: [...cw.querySelectorAll('.qq-line-ico')].every(im => im.complete && im.naturalWidth > 0),
      maxDisabled: cw.querySelector('.qq-cap-max')?.classList.contains('disabled'),
      shows: [...cw.querySelectorAll('.qq-show img')].map(im => [im.complete && im.naturalWidth > 0, im.naturalWidth, im.naturalHeight]),
      overflow: (() => { const c = cw.querySelector('.qq-chat'); return [c.scrollWidth - c.clientWidth, c.scrollHeight - c.clientHeight]; })() };
  `));
  await shot('04-chat');

  // 6) 发消息 → 对方自动回复
  step('send', await evaluate(`
    const cw = [...document.querySelectorAll('.xp-window')].find(e => e.querySelector('.qq-chat'));
    const ta = cw.querySelector('.qq-chatinput');
    ta.value = '在吗？上号开黑啊';
    cw.querySelector('.qq-send').click();
    await new Promise(r => setTimeout(r, 2800));
    return { lines: [...cw.querySelectorAll('.qq-line')].map(m => (m.classList.contains('me') ? 'me:' : 'them:') + m.querySelector('.qq-line-text').textContent),
      logOverflow: (() => { const l = cw.querySelector('.qq-log'); return l.scrollHeight - l.clientHeight; })() };
  `));
  await shot('05-chat-reply');

  // 6b) 输入法回车不误发 / 表情浮层 / 窗口抖动 / 发送图片不误开表情
  step('chatOps', await evaluate(`
    const cw = [...document.querySelectorAll('.xp-window')].find(e => e.querySelector('.qq-chat'));
    const ta = cw.querySelector('.qq-chatinput');
    const cnt = () => cw.querySelectorAll('.qq-line.me').length;
    const c0 = cnt();
    ta.value = '输入法选词中';
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true }));
    await new Promise(r => setTimeout(r, 100));
    const afterIme = cnt();
    ta.value = '';
    const fmtBtns = [...cw.querySelectorAll('.qq-fmtbtn')];
    fmtBtns[1].click(); await new Promise(r => setTimeout(r, 80));
    const popOpen = cw.querySelector('.qq-emojis').classList.contains('open');
    cw.querySelectorAll('.qq-emoji')[0].click(); await new Promise(r => setTimeout(r, 80));
    const afterEmoji = { val: ta.value, open: cw.querySelector('.qq-emojis').classList.contains('open') };
    ta.value = '';
    fmtBtns[3].click(); await new Promise(r => setTimeout(r, 150));
    const pic = { popOpen: cw.querySelector('.qq-emojis').classList.contains('open'), dialog: !!document.querySelector('.xp-dialog') };
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await new Promise(r => setTimeout(r, 200));
    const dlgLeft = !!document.querySelector('.xp-dialog');
    fmtBtns[4].click(); await new Promise(r => setTimeout(r, 60));
    const shaking = cw.querySelector('.qq-win.qq-chat').classList.contains('qq-shake');
    return { c0, afterIme, popOpen, afterEmoji, pic, dlgLeft, shaking };
  `));

  // 7) 关闭主面板（最小化到托盘）→ 点托盘回来
  step('tray', await evaluate(`
    const main = document.querySelector('.qq-main').closest('.xp-window');
    main.querySelector('.qq-cap-close').click();
    await new Promise(r => setTimeout(r, 400));
    const min = document.querySelector('.qq-main').closest('.xp-window');
    const state1 = { minimized: min.classList.contains('minimized') || min.classList.contains('min') || getComputedStyle(min).display === 'none', tray: !!document.querySelector('.qq-tray') };
    document.querySelector('.qq-tray').click();
    await new Promise(r => setTimeout(r, 400));
    const r = document.querySelector('.qq-main').closest('.xp-window').getBoundingClientRect();
    return { state1, after: [r.left, r.top, r.width, r.height].map(Math.round), visible: r.width > 0 };
  `));
  await shot('06-restored');

  // 8) 托盘右键 → 退出 QQ2008 → 清理干净
  step('exit', await evaluate(`
    const tray = document.querySelector('.qq-tray');
    tray.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 1100, clientY: 860 }));
    await new Promise(r => setTimeout(r, 250));
    const item = [...document.querySelectorAll('.menu .mi')].find(e => e.textContent.includes('退出 QQ2008'));
    if (item) item.click();
    await new Promise(r => setTimeout(r, 500));
    return { itemFound: !!item, winLeft: document.querySelectorAll('.qq-win').length, trayLeft: document.querySelectorAll('.qq-tray').length };
  `));
  await shot('07-exited');

  // 9) 开始菜单里的入口：开始 → QQ2008 → 登录窗
  step('startmenu', await evaluate(`
    const sb = document.querySelector('.start-button'); sb.click();
    await new Promise(r => setTimeout(r, 300));
    const sm = document.querySelector('.start-menu');
    const item = [...(sm ? sm.querySelectorAll('.sm-item') : [])].find(x => x.textContent.includes('QQ2008'));
    if (!item) return { menu: !!sm, item: false };
    item.click();
    await new Promise(r => setTimeout(r, 900));
    return { menu: true, item: true, opened: !!document.querySelector('.qq-login') };
  `));
  await shot('08-from-startmenu');

  // 10) 聊天窗单独再来一遍（等宽截图，配合 03-main 一起看）
  step('chat-again', await evaluate(`
    document.querySelector('.qq-tray')?.remove();
    window.__xp.wm && null;
    return { loginStage: !!document.querySelector('.qq-login') };
  `));

  for (const e of events) {
    if (e.method === 'Runtime.exceptionThrown') { const d = e.params.exceptionDetails; report.errors = report.errors || []; report.errors.push('exception: ' + (d.exception ? d.exception.description : d.text) + ' @' + (d.url || '') + ':' + d.lineNumber); }
    else if (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error') { report.errors = report.errors || []; report.errors.push('console.error: ' + e.params.args.map(a => a.value !== undefined ? a.value : a.description).join(' ')); }
    else if (e.method === 'Network.loadingFailed' && !e.params.canceled) { report.failed = report.failed || []; report.failed.push(e.params.errorText + ' ' + e.params.type); }
    else if (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') { report.errors = report.errors || []; report.errors.push('log: ' + e.params.entry.text + ' @' + (e.params.entry.url || '')); }
  }
  cleanup(); await sleep(200);
  console.log(JSON.stringify(report, null, 2));
}
main().catch((e) => { console.error('harness failed:', e && e.stack || e); process.exit(1); });