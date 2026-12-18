'use strict';
// 无头回归脚本：用 Chrome DevTools Protocol 真载入页面，抓 console/异常/资源失败，
// 再用脚本驱动播放器做交互，最后输出 JSON 报告 + 截图。
// 不依赖 puppeteer：Node 22 自带全局 WebSocket。
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9333);
const BASE = process.env.QY_BASE || 'http://localhost:5180';
const SHOT_DIR = process.env.SHOT_DIR || path.join(__dirname, '..', '.audit-shots');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpJSON(p) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

async function main() {
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  const profile = path.join(process.env.TEMP || '/tmp', 'qy-cdp-' + Date.now());
  // 这台机器上 Chrome 的调试 HTTP 端口连不上（本机回环被防火墙拦成 ETIMEDOUT），
  // 所以改走 --remote-debugging-pipe：fd3 写、fd4 读，JSON 以 \0 分隔，不碰网络。
  const chrome = spawn(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--mute-audio',
    '--autoplay-policy=no-user-gesture-required',
    '--window-size=1280,900',
    '--user-data-dir=' + profile,
    '--remote-debugging-pipe',
  ], { stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });

  const cleanup = () => { try { chrome.kill(); } catch {} };
  process.on('exit', cleanup);

  let seq = 0;
  const pending = new Map();
  const events = [];
  let buf = '';
  chrome.stdio[4].on('data', (d) => {
    buf += String(d);
    let idx;
    while ((idx = buf.indexOf('\0')) >= 0) {
      const chunk = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      if (!chunk) continue;
      let msg;
      try { msg = JSON.parse(chunk); } catch { continue; }
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject, method } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(method + ' -> ' + JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        events.push(msg);
      }
    }
  });
  chrome.on('exit', (c) => {
    for (const { reject } of pending.values()) reject(new Error('chrome exited ' + c));
    pending.clear();
  });

  let currentSession = null;
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject, method });
    const payload = { id, method, params };
    const sid = sessionId || currentSession;
    if (sid) payload.sessionId = sid;
    chrome.stdio[3].write(JSON.stringify(payload) + '\0');
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('cdp timeout ' + method)); } }, 30000);
  });

  await sleep(1200);
  const created = await send('Target.createTarget', { url: 'about:blank' });
  const attached = await send('Target.attachToTarget', { targetId: created.targetId, flatten: true });
  const session = attached.sessionId;
  currentSession = session;

  await send('Runtime.enable', {}, session);
  await send('Log.enable', {}, session);
  await send('Page.enable', {}, session);
  await send('Network.enable', {}, session);
  // 视口尺寸由 --window-size 决定；setDeviceMetricsOverride 在这版 Chrome 的 pipe 上会报参数反序列化错误

  const evaluate = async (expr, awaitPromise = true) => {
    const r = await send('Runtime.evaluate', {
      expression: `(async () => { ${expr} })()`,
      awaitPromise,
      returnByValue: true,
      userGesture: true,
    });
    if (r.exceptionDetails) {
      return { __error: r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text };
    }
    return r.result.value;
  };

  const shot = async (name) => {
    try {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOT_DIR, name + '.png'), Buffer.from(r.data, 'base64'));
    } catch (e) { /* 截图失败不影响结论 */ }
  };

  const click = async (skinX, skinY, button = 'left', clickCount = 1) => {
    const dbgMap = await evaluate(`
      const p = window.__player;
      return { hasView: !!p.view, view: p.view, zoom: p.state.zoom, rect: (() => { const r = p.canvas.getBoundingClientRect(); return { left: r.left, top: r.top, w: r.width }; })() };
    `);
    if (process.env.DBG) console.error('map', JSON.stringify(dbgMap));
    const client = await evaluate(`
      const p = window.__player, c = p.canvas, r = c.getBoundingClientRect(), v = p.view, z = p.state.zoom || 1;
      return { x: r.left + (${skinX} - v.x0) * z, y: r.top + (${skinY} - v.y0) * z };
    `);
    if (!client || client.__error) return client;
    if (process.env.DBG) console.error('click client', JSON.stringify(client));
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: client.x, y: client.y, button: 'none' });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: client.x, y: client.y, button, clickCount });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: client.x, y: client.y, button, clickCount });
    return client;
  };

  const report = { url: BASE, steps: [], errors: [], warnings: [], failedRequests: [], skins: [] };
  const step = (name, value) => report.steps.push({ name, value });

  // ---------------------------------------------------------------- 载入
  await send('Page.navigate', { url: BASE + '/?debug=1' });
  await sleep(3500);
  const ready = await evaluate(`
    for (let i = 0; i < 60; i++) {
      if (window.__player && window.__player.audio && window.__player.tracks) return true;
      await new Promise(r => setTimeout(r, 100));
    }
    return false;
  `);
  step('ready', ready);
  if (!ready) {
    report.errors.push('播放器未初始化（window.__player 不存在）');
  } else {
    await sleep(1200);

    const snap = async (label) => evaluate(`
      const p = window.__player;
      const boundsOf = (pp) => { const el = pp.host.closest('.xp-window'); return el ? { w: el.offsetWidth, h: el.offsetHeight } : null; };
      return {
        label: ${JSON.stringify(label)},
        skin: p.skin && p.skin.id,
        tracks: p.tracks.length,
        index: p.state.currentIndex,
        lyricLines: (p.lyricLines || []).length,
        lyricIndex: p.lyricIndex,
        duration: p.audio.duration,
        trackDuration: p.tracks[0] && p.tracks[0].duration,
        time: p.lastFrame ? undefined : undefined,
        currentTime: p.audio.el.currentTime,
        paused: p.audio.el.paused,
        volume: p.audio.el.volume,
        muted: p.audio.el.muted,
        audioVolume: p.audio.volume,
        eqOn: p.audio.eqOn,
        onTop: p.state.onTop,
        deskLyric: p.state.deskLyric,
        compact: p.state.compact,
        size: boundsOf(p),
        panels: Object.fromEntries(Object.entries(p.panels || {}).map(([k, b]) => [k, [Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h)]])),
        positions: Object.fromEntries(Object.entries(p.positions || {}).map(([k, b]) => [k, [Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h)]])),
        buttons: (p.hits || []).filter(h => h.kind === 'button').map(h => h.tag),
        canvas: [p.canvas.width, p.canvas.height],
        renderError: p._renderError ? String(p._renderError) : null,
      };
    `);

    step('initial', await snap('initial'));
    await shot('01-initial');

    // 1) 播放
    await evaluate(`window.__player.toggle(); return 1;`);
    await sleep(1500);
    step('afterPlay', await snap('afterPlay'));
    await shot('02-playing');

    // 2) 暂停
    await evaluate(`window.__player.toggle(); return 1;`);
    await sleep(400);
    step('afterPause', await snap('afterPause'));

    // 3) 音量 / 静音
    step('volumeZero', await evaluate(`
      const p = window.__player;
      p.audio.setVolume(0);
      await new Promise(r => setTimeout(r, 120));
      return { muted: p.audio.muted, elMuted: p.audio.el.muted, elVolume: p.audio.el.volume, audioVolume: p.audio.volume };
    `));
    step('volumeHalf', await evaluate(`
      const p = window.__player;
      p.audio.setVolume(50);
      await new Promise(r => setTimeout(r, 120));
      return { muted: p.audio.muted, elMuted: p.audio.el.muted, elVolume: p.audio.el.volume, audioVolume: p.audio.volume };
    `));

    // 4) 音频图 / 频谱
    step('bars', await evaluate(`
      const p = window.__player;
      p.toggle();
      await new Promise(r => setTimeout(r, 900));
      const b = p.audio.getBars(32);
      const w = p.audio.getWave(64);
      return { bars: b && b.length, barsSum: b ? Math.round(b.reduce((a, c) => a + c, 0)) : -1, wave: w && w.length, ctxState: p.audio.ctx ? p.audio.ctx.state : null, graph: !!p.audio.graph };
    `));
    step('afterBars', await snap('afterBars'));

    // 5) 进度跳转
    step('seek', await evaluate(`
      const p = window.__player;
      const d = p.audio.duration || 0;
      p.audio.seek(d > 0 ? d * 0.6 : 5);
      await new Promise(r => setTimeout(r, 700));
      return { duration: d, currentTime: p.audio.el.currentTime, lyricIndex: p.lyricIndex };
    `));

    // 6) 歌词偏移
    step('offset', await evaluate(`
      const p = window.__player;
      const before = p.lyricIndex;
      p.shiftLyricOffset(1200);
      await new Promise(r => setTimeout(r, 400));
      const after = p.lyricIndex;
      p.shiftLyricOffset(-1200);
      return { before, after, offset: p.lyricOffset };
    `));

    // 7) 模式轮换 + 下一首
    step('next', await evaluate(`
      const p = window.__player;
      const before = p.state.currentIndex;
      p.nextTrack(false);
      await new Promise(r => setTimeout(r, 900));
      return { before, after: p.state.currentIndex, playing: p.state.playing, tracks: p.tracks.length };
    `));

    // 8) 面板开合：用真实点击走「命中测试 → 按钮 → 动作」整条链路
    for (const tag of ['playlist', 'equalizer', 'lyric']) {
      const hit = await evaluate(`
        const p = window.__player;
        const h = p.hits.find(h => h.kind === 'button' && h.tag === ${JSON.stringify(tag)});
        return h ? { x: h.x + h.w/2, y: h.y + h.h/2 } : null;
      `);
      if (!hit) { step('click-' + tag, { missing: true }); continue; }
      await click(hit.x, hit.y);
      await sleep(500);
      const st = await evaluate(`
        const p = window.__player;
        const el = p.host.closest('.xp-window');
        return { showEq: p.state.showEq, showList: p.state.showList, showLyric: p.state.showLyric,
          win: el ? { w: el.offsetWidth, h: el.offsetHeight } : null,
          panels: Object.keys(p.panels || {}) };
      `);
      step('click-' + tag, st);
    }
    await shot('03-panels');

    // 9) 迷你模式
    step('compact', await evaluate(`
      const p = window.__player;
      p.setCompact(true);
      await new Promise(r => setTimeout(r, 600));
      const el = p.host.closest('.xp-window');
      return { compact: p.state.compact, win: el ? { w: el.offsetWidth, h: el.offsetHeight } : null };
    `));
    await shot('04-compact');
    step('uncompact', await evaluate(`
      const p = window.__player;
      p.setCompact(false);
      await new Promise(r => setTimeout(r, 600));
      const el = p.host.closest('.xp-window');
      return { compact: p.state.compact, win: el ? { w: el.offsetWidth, h: el.offsetHeight } : null };
    `));

    // 10) 点按钮：用真实鼠标事件走命中测试（播放键）
    step('clickPlayButton', await evaluate(`
      const p = window.__player;
      const h = p.hits.find(h => h.kind === 'button' && (h.tag === 'play' || h.tag === 'pause'));
      return h ? { tag: h.tag, x: h.x + h.w/2, y: h.y + h.h/2 } : null;
    `));
    const playHit = report.steps[report.steps.length - 1].value;
    if (process.env.DBG) console.error('playHit', JSON.stringify(playHit));
    if (playHit) {
      const before = await evaluate(`return { playing: window.__player.state.playing };`);
      await click(playHit.x, playHit.y);
      await sleep(800);
      const after = await evaluate(`return { playing: window.__player.state.playing, lastHit: window.__player.lastHit ? window.__player.lastHit.kind + ':' + (window.__player.lastHit.tag||'') : '' };`);
      step('clickPlayResult', { before, after });
    }

    // 11) 右键菜单
    step('menu', await evaluate(`
      const p = window.__player;
      p.openMenuAtCursor ? p.openMenuAtCursor() : p.openMenu(400, 300, { kind: 'panel', panel: 'visual' });
      await new Promise(r => setTimeout(r, 400));
      const m = p.measureMenu ? p.measureMenu() : null;
      return { open: !!p.menu, page: p.menu && p.menu.page, rows: p.menu ? p.menuRows().length : 0, maxScroll: m ? m.maxScroll : null, menuH: m ? m.h : null };
    `));
    await shot('05-menu');
    step('menuWheel', await evaluate(`
      const p = window.__player;
      p.menuWheel(120);
      await new Promise(r => setTimeout(r, 200));
      return { scroll: p.menu && p.menu.scroll, maxScroll: p.measureMenu ? p.measureMenu().maxScroll : null };
    `));
    step('menuClose', await evaluate(`window.__player.closeMenu(); await new Promise(r => setTimeout(r, 200)); return { open: !!window.__player.menu };`));

    // 12) 滚轮调音量 / 列表滚动
    step('wheelVolume', await evaluate(`
      const p = window.__player;
      const before = p.audio.volume;
      p.onWheel({ deltaY: -120, deltaMode: 0, clientX: 0, clientY: 0, target: p.canvas, preventDefault() {}, ctrlKey: false });
      await new Promise(r => setTimeout(r, 200));
      return { before, after: p.audio.volume };
    `));

    // 12b) 真实 WheelEvent：鼠标停在播放器面板右下角空白处滚一格
    step('wheelEvent', await evaluate(`
      const p = window.__player;
      const panel = p.panels.player;
      const r = p.canvas.getBoundingClientRect();
      const z = p.state.zoom || 1;
      const sx = panel.x + panel.w - 10;
      const sy = panel.y + 26;
      const clientX = r.left + (sx - p.view.x0) * z;
      const clientY = r.top + (sy - p.view.y0) * z;
      const hit = p.hitTest(sx, sy);
      const before = p.audio.volume;
      p.canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, deltaMode: 0, clientX, clientY, bubbles: true, cancelable: true }));
      await new Promise(r2 => setTimeout(r2, 250));
      return { hit: hit ? hit.kind + ':' + (hit.tag || hit.panel || '') : null, before, after: p.audio.volume };
    `));

    // 12c) 播放列表滚轮：行数超过可视行时才应该滚
    step('wheelList', await evaluate(`
      const p = window.__player;
      p.state.showList = true;
      p.refit();
      await new Promise(r2 => setTimeout(r2, 300));
      const panel = p.panels.playlist;
      const r = p.canvas.getBoundingClientRect();
      const z = p.state.zoom || 1;
      const sx = panel.x + panel.w / 2;
      const sy = panel.y + panel.h / 2;
      const clientX = r.left + (sx - p.view.x0) * z;
      const clientY = r.top + (sy - p.view.y0) * z;
      const before = p.state.scroll;
      p.canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, deltaMode: 0, clientX, clientY, bubbles: true, cancelable: true }));
      await new Promise(r2 => setTimeout(r2, 250));
      return { rows: p.tracks.length, rowsVisible: p.rowsVisible ? p.rowsVisible() : null, listScrollMax: p.listScrollMax ? p.listScrollMax() : null, before, after: p.state.scroll };
    `));

    // 13) 窗口拖动第一帧（positions/panels 同步）
    step('dragWindow', await evaluate(`
      const p = window.__player;
      const before = { pos: JSON.stringify(p.positions), panels: JSON.stringify(p.panels), bounds: (() => { const el = p.host.closest('.xp-window'); return el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null; })() };
      const v = p.positions.player;
      return { before, target: v ? { x: v.x + v.w/2, y: v.y + v.h/2 } : null };
    `));
    const dragTarget = report.steps[report.steps.length - 1].value.target;
    if (dragTarget) {
      const c = await evaluate(`
        const p = window.__player, r = p.canvas.getBoundingClientRect(), v = p.view, z = p.state.zoom || 1;
        return { x: r.left + (${dragTarget.x} - v.x0) * z, y: r.top + (${dragTarget.y} - v.y0) * z };
      `);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y, button: 'none' });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x - 40, y: c.y - 30, button: 'left', buttons: 1 });
      await sleep(120);
      const mid = await evaluate(`
        const p = window.__player;
        const vis = p.positions.player, pv = p.panels.player;
        return { dragging: p.draggingWindow, pos: vis && [Math.round(vis.x), Math.round(vis.y)], panel: pv && [Math.round(pv.x), Math.round(pv.y)], detached: !!(p.detached && p.detached.player) };
      `);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x - 80, y: c.y - 60, button: 'left', buttons: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x - 80, y: c.y - 60, button: 'left', clickCount: 1 });
      await sleep(400);
      const end = await evaluate(`
        const p = window.__player;
        const vis = p.positions.player, pv = p.panels.player;
        return { dragging: p.draggingWindow, pos: vis && [Math.round(vis.x), Math.round(vis.y)], panel: pv && [Math.round(pv.x), Math.round(pv.y)], detached: !!(p.detached && p.detached.player), bounds: (() => { const el = p.host.closest('.xp-window'); return el ? { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight } : null; })() };
      `);
      step('dragResult', { mid, end });
      await shot('06-dragged');
    }

    // 13b) 直接用合成 PointerEvent 拖播放器面板的空白处，验证「拖动第一帧不跳」
    step('dragPanel', await evaluate(`
      const p = window.__player;
      const panel = p.panels.player;
      const r = p.canvas.getBoundingClientRect();
      const z = p.state.zoom || 1;
      const toClient = (x, y) => ({ clientX: r.left + (x - p.view.x0) * z, clientY: r.top + (y - p.view.y0) * z });
      // 面板右上一小块通常是皮肤空白（按钮集中在左上和标题栏）
      const sx = panel.x + panel.w - 12;
      const sy = panel.y + panel.h - 12;
      const a = toClient(sx, sy);
      const b = toClient(sx - 40, sy - 30);
      const before = { pos: [Math.round(p.positions.player.x), Math.round(p.positions.player.y)],
        panel: [Math.round(panel.x), Math.round(panel.y)],
        bounds: (() => { const el = p.host.closest('.xp-window'); return { x: el.offsetLeft, y: el.offsetTop }; })() };
      p.canvas.dispatchEvent(new PointerEvent('pointerdown', { ...a, button: 0, buttons: 1, bubbles: true, pointerId: 1 }));
      const afterDown = { dragging: !!p.draggingWindow, kind: p.pointer.drag && p.pointer.drag.kind };
      p.canvas.dispatchEvent(new PointerEvent('pointermove', { ...b, buttons: 1, bubbles: true, pointerId: 1 }));
      await new Promise(r2 => setTimeout(r2, 120));
      const afterMove = { pos: [Math.round(p.positions.player.x), Math.round(p.positions.player.y)],
        panel: [Math.round(p.panels.player.x), Math.round(p.panels.player.y)],
        bounds: (() => { const el = p.host.closest('.xp-window'); return { x: el.offsetLeft, y: el.offsetTop }; })() };
      window.dispatchEvent(new PointerEvent('pointerup', { ...b, button: 0, bubbles: true, pointerId: 1 }));
      await new Promise(r2 => setTimeout(r2, 200));
      return { before, afterDown, afterMove, afterUp: { dragging: !!p.draggingWindow } };
    `));

    // 14) 换皮压测：一批皮肤逐套加载 + 渲染一帧
    const skinReport = await evaluate(`
      const p = window.__player;
      const list = (p.skinList || p.skins || []).map(s => s.id || s).filter(Boolean);
      const sample = list.length > 12 ? list.filter((_, i) => i % Math.max(1, Math.floor(list.length / 12)) === 0).slice(0, 12) : list;
      const out = [];
      for (const id of sample) {
        const before = p._renderError || null;
        try {
          await p.setSkin(id);
          await new Promise(r => setTimeout(r, 260));
          const errs = [];
          p.renderer.render();
          out.push({ id, ok: true, renderError: p._renderError && p._renderError !== before ? String(p._renderError) : null,
            win: (() => { const el = p.host.closest('.xp-window'); return el ? { w: el.offsetWidth, h: el.offsetHeight } : null; })(), view: p.view && [Math.round(p.view.x0), Math.round(p.view.y0), Math.round(p.view.w), Math.round(p.view.h)] });
        } catch (e) {
          out.push({ id, ok: false, error: String(e && e.message) });
        }
      }
      return { total: list.length, tested: out };
    `);
    step('skinSample', skinReport);
    await shot('07-skin-last');

    // 15) 键盘
    step('keys', await evaluate(`
      const p = window.__player;
      const before = p.state.playing;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
      await new Promise(r => setTimeout(r, 500));
      const mid = p.state.playing;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      return { before, mid, after: p.state.playing };
    `));

    // 16) 桌面歌词（desklrc_bar）：换到一套真正带 <desklrc_bar> 的皮肤上，逐步验证
    step('deskLyric', await evaluate(`
      const p = window.__player;
      const has = p.skinList.some(s => s.id === "Let_s Seven");
      if (has) await p.setSkin("Let_s Seven", true, true);
      await new Promise(r => setTimeout(r, 400));
      p.toggleDeskLyric(true);
      await new Promise(r => setTimeout(r, 600));
      const v = p.deskLyric;
      const host = document.getElementById('desktop-lyric');
      const cv = host && host.querySelector('canvas');
      return {
        skinId: p.skin && p.skin.id,
        skinHasBar: !!p.skin.layout('desklrc'),
        barSize: p.skin.layout('desklrc') ? [p.skin.layout('desklrc').width, p.skin.layout('desklrc').height] : null,
        on: p.state.deskLyric,
        view: !!v,
        font: v && v.font,
        lines: v && v.linesMode,
        karaoke: v && v.karaoke,
        locked: v && v.locked,
        onTop: v && v.onTop,
        buttons: v ? v.buttons.map(b => b.tag) : [],
        imgs: v ? v.buttons.filter(b => b.image).length : 0,
        canvas: cv ? [cv.width, cv.height, Math.round(cv.getBoundingClientRect().width), Math.round(cv.getBoundingClientRect().height)] : null,
        hostBox: host ? { x: Math.round(host.getBoundingClientRect().left), y: Math.round(host.getBoundingClientRect().top), hidden: host.classList.contains('hidden') } : null,
        text: v ? v.currentTexts().title : null,
      };
    `));
    await shot('10-desklyric-skin');

    // 16a2) 播放中：歌词行 + 卡拉OK 高亮
    step('deskLyricPlaying', await evaluate(`
      const p = window.__player, v = p.deskLyric;
      if (!p.state.playing) p.toggle();
      await new Promise(r => setTimeout(r, 400));
      p.audio.seek(6.2);
      await new Promise(r => setTimeout(r, 800));
      const t = v.currentTexts();
      return { playing: p.state.playing, index: p.lyricIndex, title: t.title, next: t.next,
        canvas: [v.canvas.width, v.canvas.height], font: v.font, karaoke: v.karaoke };
    `));
    await shot('12-desklyric-playing');

    // 16b) 拖动 + 字号（滚轮）+ 锁定
    step('deskLyricDrag', await evaluate(`
      const p = window.__player, v = p.deskLyric, cv = v.canvas;
      const r = cv.getBoundingClientRect();
      const before = { box: { ...v.box }, font: v.font };
      const at = (x, y) => ({ clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerId: 2, button: 0 });
      cv.dispatchEvent(new PointerEvent('pointerdown', { ...at(40, 10), buttons: 1 }));
      cv.dispatchEvent(new PointerEvent('pointermove', { ...at(40 - 30, 10 - 20), buttons: 1 }));
      window.dispatchEvent(new PointerEvent('pointerup', { ...at(40 - 30, 10 - 20), bubbles: true, pointerId: 2 }));
      await new Promise(r2 => setTimeout(r2, 200));
      const afterDrag = { box: { ...v.box }, dragged: v.dragged, stored: p.settings.deskLyricBox };
      cv.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }));
      await new Promise(r2 => setTimeout(r2, 200));
      const afterWheel = { font: v.font, stored: p.settings.deskLyricFont };
      v.locked = true;
      const lockedBox = { ...v.box };
      cv.dispatchEvent(new PointerEvent('pointerdown', { ...at(40, 10), buttons: 1 }));
      cv.dispatchEvent(new PointerEvent('pointermove', { ...at(10, 60), buttons: 1 }));
      window.dispatchEvent(new PointerEvent('pointerup', { ...at(10, 60), bubbles: true, pointerId: 2 }));
      await new Promise(r2 => setTimeout(r2, 200));
      const lockStays = JSON.stringify(lockedBox) === JSON.stringify(v.box);
      v.locked = false;
      return { before, afterDrag, afterWheel, lockStays };
    `));

    // 16c) 工具条按钮：真实 pointerdown/up 打在 desklrc_bar 的按钮中心
    step('deskLyricButtons', await evaluate(`
      const p = window.__player, v = p.deskLyric, cv = v.canvas;
      const r = cv.getBoundingClientRect();
      const hitOf = (tag) => {
        const b = v.buttons.find(x => x.tag === tag);
        if (!b) return null;
        return { x: r.left + b.x + b.w / 2, y: r.top + b.y + b.h / 2 };
      };
      const press = async (tag) => {
        const c = hitOf(tag);
        if (!c) return { tag, missing: true };
        cv.dispatchEvent(new PointerEvent('pointerdown', { clientX: c.x, clientY: c.y, bubbles: true, pointerId: 3, button: 0, buttons: 1 }));
        window.dispatchEvent(new PointerEvent('pointerup', { clientX: c.x, clientY: c.y, bubbles: true, pointerId: 3, button: 0 }));
        await new Promise(r2 => setTimeout(r2, 260));
        return { tag, ok: true };
      };
      const out = {};
      out.tags = v.buttons.map(b => b.tag);
      const before = { playing: p.state.playing, lines: v.linesMode, karaoke: v.karaoke, onTop: v.onTop };
      await press('play');
      out.playToggled = p.state.playing !== before.playing;
      await press('lines');
      out.linesToggled = v.linesMode !== before.lines;
      await press('kalaok');
      out.karaokeToggled = v.karaoke !== before.karaoke;
      await press('ontop');
      out.onTopToggled = v.onTop !== before.onTop;
      await press('lock');
      out.lockedNow = v.locked;
      await press('lock');
      out.unlocked = !v.locked;
      await press('prev');
      await press('next');
      await press('settings');
      out.menuOpen = !!v.menu;
      out.menuRows = v.menu ? v.menu.children.length : 0;
      v.closeMenu();
      return out;
    `));
    await shot('11-desklyric-buttons');

    // 16d) 关闭 + 重开：位置/字号/设置必须还原
    step('deskLyricPersist', await evaluate(`
      const p = window.__player, v = p.deskLyric;
      const saved = { font: v.font, lines: v.linesMode, karaoke: v.karaoke, box: { ...v.box }, onTop: v.onTop };
      p.toggleDeskLyric(false);
      await new Promise(r => setTimeout(r, 300));
      const off = { on: p.state.deskLyric, view: !!p.deskLyric, hidden: document.getElementById('desktop-lyric').classList.contains('hidden') };
      p.toggleDeskLyric(true);
      await new Promise(r => setTimeout(r, 500));
      const v2 = p.deskLyric;
      const restored = { font: v2.font, lines: v2.linesMode, karaoke: v2.karaoke, box: { ...v2.box }, onTop: v2.onTop };
      const same = JSON.stringify(saved) === JSON.stringify(restored);
      p.toggleDeskLyric(false);
      await new Promise(r => setTimeout(r, 200));
      return { saved, off, restored, same, off2: !p.state.deskLyric };
    `));

    // 16e) 兜底工具条：挑一套没有 <desklrc_bar> 的皮肤，确认自绘工具条可用
    step('deskLyricFallback', await evaluate(`
      const p = window.__player;
      let pick = null;
      for (const s of p.skinList) {
        if (!s.ok) continue;
        try {
          await p.setSkin(s.id, true, true);
          if (!p.skin.layout('desklrc')) { pick = s.id; break; }
        } catch (e) { /* 跳过坏皮肤 */ }
      }
      await new Promise(r => setTimeout(r, 300));
      p.toggleDeskLyric(true);
      await new Promise(r => setTimeout(r, 500));
      const v = p.deskLyric;
      const out = { skinId: p.skin.id, hasBar: !!p.skin.layout('desklrc'), pick,
        tags: v ? v.buttons.map(b => b.tag) : [], allFallback: v ? v.buttons.every(b => b.fallback) : null,
        canvas: v ? [v.canvas.width, v.canvas.height] : null };
      p.toggleDeskLyric(false);
      await new Promise(r => setTimeout(r, 200));
      return out;
    `));


    // 16f) 桌面歌词开着换皮：工具条必须跟着换（不是停留在一套皮肤上）
    step('deskLyricSkinSwitch', await evaluate(`
      const p = window.__player;
      const probe = async (id) => {
        await p.setSkin(id, true, true);
        await new Promise(r => setTimeout(r, 260));
        const l = p.skin.layout('desklrc');
        return l ? [l.width, l.height, l.background] : null;
      };
      let target = null;
      for (const s of p.skinList) {
        if (!s.ok || s.id === p.skin.id) continue;
        const l = await probe(s.id);
        // 找一套条宽明显不同的（大条 280+ 或小条 <200）
        if (l && (l[0] >= 280 || l[0] <= 200)) { target = { id: s.id, bar: l }; break; }
      }
      if (!target) return { skipped: true };
      p.toggleDeskLyric(true);
      await new Promise(r => setTimeout(r, 400));
      const v = p.deskLyric;
      const l = p.skin.layout('desklrc');
      const tags = v.buttons.map(b => b.tag);
      return { target, liveBar: l ? [l.width, l.height, l.background] : null,
        bgImage: !!(l && p.skin.image(l.background)), buttons: tags,
        buttonsWithImg: v.buttons.filter(b => b.image).length,
        canvas: [v.canvas.width, v.canvas.height] };
    `));
    await shot('13-desklyric-skin2');

    // 16g) 桌面歌词开着关窗口：DOM 要收干净，重开窗口不能残留
    step('deskLyricDestroy', await evaluate(`
      const p = window.__player;
      const had = !!p.deskLyric;
      // 走真正的关闭链路（app 的 onExit → win.close → onClose → destroy），
      // 直接 p.destroy() 会留下 index.js 里的 win/engine 单例，下次 launch 只会 restore 旧窗口
      p.opts.onExit();
      await new Promise(r => setTimeout(r, 700));
      const host = document.getElementById('desktop-lyric');
      return { had, view: !!p.deskLyric, hidden: host ? host.classList.contains('hidden') : null,
        canvases: host ? host.querySelectorAll('canvas').length : -1,
        menus: document.querySelectorAll('.desk-lyric-menu').length,
        playerGone: !window.__player };
    `));
    await sleep(300);
    await shot('14-desklyric-closed');
    step('deskLyricReopen', await evaluate(`
      window.__xp.launch('player');
      let p = null;
      for (let i = 0; i < 80; i++) {
        await new Promise(r => setTimeout(r, 100));
        const q = window.__player;
        if (q && !q.destroyed && q.skin && q.canvas) { p = q; break; }
      }
      if (!p) return { ready: false };
      await new Promise(r => setTimeout(r, 600));
      return { ready: true, deskLyric: p.state.deskLyric, view: !!p.deskLyric,
        font: p.deskLyric ? p.deskLyric.font : null,
        hidden: document.getElementById('desktop-lyric').classList.contains('hidden') };
    `));

    // 16h) 25 套带 <desklrc_bar> 的皮肤逐套开一遍：条图/控件贴图/画布尺寸都要成立
    step('deskLyricAllBars', await evaluate(`
      const p = window.__player;
      const out = [];
      for (const s of p.skinList) {
        if (!s.ok) continue;
        try { await p.setSkin(s.id, true, true); } catch (e) { continue; }
        await new Promise(r => setTimeout(r, 120));
        const l = p.skin.layout('desklrc');
        if (!l) continue;
        p.toggleDeskLyric(true);
        await new Promise(r => setTimeout(r, 150));
        const v = p.deskLyric;
        out.push({ id: s.id, bar: [l.width, l.height],
          bg: !!(v && v.skin.image(l.background)),
          imgs: v ? v.buttons.filter(b => b.image).length : 0,
          total: v ? v.buttons.length : 0,
          canvas: v ? [v.canvas.width, v.canvas.height] : null });
        p.toggleDeskLyric(false);
      }
      const bad = out.filter(x => !x.bg || !x.canvas || x.canvas[0] <= 0 || x.imgs < 8);
      return { tested: out.length, bad };
    `));

    // 16i) 最大的一条 bar（简单皮肤 300x67）单独截一张，确认大条不糊
    step('deskLyricBigBar', await evaluate(`
      const p = window.__player;
      if (!p.skinList.some(s => s.id === '简单皮肤')) return { skipped: true };
      await p.setSkin('简单皮肤', true, true);
      await new Promise(r => setTimeout(r, 400));
      p.toggleDeskLyric(true);
      await new Promise(r => setTimeout(r, 500));
      const v = p.deskLyric;
      const l = p.skin.layout('desklrc');
      return { bar: l ? [l.width, l.height] : null, canvas: v ? [v.canvas.width, v.canvas.height] : null,
        imgs: v ? v.buttons.filter(b => b.image).length : 0 };
    `));
    await shot('15-desklyric-bigbar');
    await evaluate(`window.__player.toggleDeskLyric(false); return 1;`);

    // 17) MediaSession
    step('mediaSession', await evaluate(`
      return { supported: 'mediaSession' in navigator, meta: navigator.mediaSession && navigator.mediaSession.metadata ? navigator.mediaSession.metadata.title : null, state: navigator.mediaSession && navigator.mediaSession.playbackState };
    `));

    // 18) 持久化
    step('persist', await evaluate(`
      const p = window.__player;
      p.persist();
      const raw = localStorage.getItem('qy-web-player-v2');
      const keys = raw ? Object.keys(JSON.parse(raw)) : null;
      return { keys, volumeSaved: raw ? JSON.parse(raw).volume : null };
    `));

    // 19) 关闭窗口 → destroy
    step('close', await evaluate(`
      const p = window.__player;
      p.destroy();
      await new Promise(r => setTimeout(r, 600));
      const listeners = p.disposers ? p.disposers.length : -1;
      return { destroyed: !!p.destroyed, ctx: p.audio && p.audio.ctx ? p.audio.ctx.state : 'none', raf: p.rafId, listenersLeft: listeners };
    `));
    await sleep(400);
    await shot('08-closed');

    // 20) 重开一次，确认没有叠加
    step('reopen', await evaluate(`
      window.__xp.launch('player');
      await new Promise(r => setTimeout(r, 2500));
      const p = window.__player;
      return { tracks: p.tracks.length, skin: p.skin.id, win: (() => { const el = p.host.closest('.xp-window'); return el ? { w: el.offsetWidth, h: el.offsetHeight } : null; })() };
    `));
    await shot('09-reopen');
  }

  // ---------------------------------------------------------------- 收集日志
  for (const e of events) {
    if (e.method === 'Runtime.exceptionThrown') {
      const d = e.params.exceptionDetails;
      report.errors.push('exception: ' + (d.exception ? d.exception.description : d.text) + ' @' + (d.url || '') + ':' + d.lineNumber);
    } else if (e.method === 'Runtime.consoleAPICalled') {
      const text = e.params.args.map((a) => a.value !== undefined ? a.value : (a.description || a.type)).join(' ');
      if (e.params.type === 'error') report.errors.push('console.error: ' + text);
      else if (e.params.type === 'warning') report.warnings.push('console.warn: ' + text);
    } else if (e.method === 'Log.entryAdded') {
      const en = e.params.entry;
      if (en.level === 'error') report.errors.push('log: ' + en.text + ' @' + (en.url || ''));
      else if (en.level === 'warning') report.warnings.push('log: ' + en.text + ' @' + (en.url || ''));
    } else if (e.method === 'Network.loadingFailed') {
      const p = e.params;
      if (!p.canceled) report.failedRequests.push(p.errorText + ' ' + (p.type || '') + ' ' + (p.requestId || ''));
    }
  }

  cleanup();
  await sleep(300);
  console.log(JSON.stringify(report, null, 2));
}

main().catch((e) => {
  console.error('harness failed:', e && e.stack || e);
  process.exit(1);
});










