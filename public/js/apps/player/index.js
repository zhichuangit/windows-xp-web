// 「千音爱听」在 XP 桌面里的容器：一个无边框主窗口 + 若干独立的子窗口。
// 和千千静听客户端一样，主窗口 / 播放列表 / 歌词秀 / 均衡器 各是一扇真正的窗口：
//   · 拖哪个窗口就只动哪个窗口；
//   · 子窗口拖到主窗口或其他可见窗口附近（四边贴合、对齐线，误差 38px 内）就实时吸住；
//   · 从一组里把子窗口拖开超过吸附范围，它就拆出去独立，再拖主窗口不会带走它；
//   · 迷你条模式下主窗口缩成细条，子窗口全部收起。
import { runtime } from '../../shell/runtime.js';
import { bus } from '../../shell/dom.js';
import { PlayerEngine } from './engine.js';

const PANEL_KEYS = ['lyric', 'playlist', 'eq'];
const WINDOW_KEYS = [...PANEL_KEYS, 'browser'];
// 磁吸阈值（屏幕像素）：原版 14px 太挑位置，稍微差一点就吸不上；放到 38px 并同时支持
// 四边贴合、左右/上下对齐和中心对齐，拖动过程中就能看到吸附，不用等松手才发现没吸住。
const SNAP = 38;
const TOP_Z = 9000;

let win = null;            // 主窗口
let engine = null;
let wins = {};             // key -> Win（'main' | 'lyric' | 'playlist' | 'eq' | 'browser'）
let attached = new Set();  // 吸附在主窗口上的子窗口
let placed = false;
let closingByUs = new Set();
let offTopFocus = null;
let mainMin = false;
let destroying = false;
let inited = false;
let subPos = {};           // 子窗口最后的位置（藏起来再显示时回到原处）
let trayIcon = null;       // 通知区域的千千静听托盘图标
let savedLayout = null;    // 上次刷新前的播放器窗口布局
let restoringLayout = false;
let layoutSaveTimer = 0;
const LAYOUT_KEY = 'qy-web-player-window-layout-v1';

function readStoredLayout() {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return data && data.v === 1 && data.main ? data : null;
  } catch { return null; }
}

// 启动后在右下角挂上托盘图标；单击托盘图标显示/收起主窗口，右键是千千静听的托盘菜单
function addTray() {
  if (trayIcon || !runtime.taskbar?.addTrayIcon) return;
  trayIcon = runtime.taskbar.addTrayIcon({
    id: 'ttplayer',
    icon: 'ttplayer',
    title: '千千静听',
    onClick: () => {
      if (!win) return;
      if (win.state !== 'min' && win.wm.active === win) win.minimize();
      else win.restore();
    },
    menu: () => {
      const e = engine;
      if (!e) return [];
      const playing = e.state.playing && !e.audio.paused;
      return [
        { label: playing ? '暂停(P)' : '播放(P)', bold: true, onClick: () => e.runAction('toggle') },
        { label: '停止(S)', onClick: () => e.runAction('stop') },
        { label: '上一首(B)', onClick: () => e.runAction('prev') },
        { label: '下一首(N)', onClick: () => e.runAction('next') },
        { separator: true },
        { label: '打开文件(O)...', onClick: () => e.runAction('open') },
        { label: '迷你模式', checked: e.state.compact, onClick: () => e.runAction('compact') },
        { label: '音乐窗', checked: e.state.showBrowser, onClick: () => e.toggleBrowser() },
        { label: '歌词秀', checked: e.state.showLyric, onClick: () => e.runAction('togglelyric') },
        { label: '桌面歌词', checked: e.state.deskLyric, onClick: () => e.runAction('desklyric') },
        { separator: true },
        { label: '退出千千静听(X)', bold: true, onClick: () => win?.close() },
      ];
    },
  });
}

const area = () => runtime.wm.workArea();

function posOf(key) {
  const w = wins[key];
  if (!w) return null;
  return { x: w.el.offsetLeft, y: w.el.offsetTop, w: w.el.offsetWidth, h: w.el.offsetHeight };
}

function setPos(key, x, y) {
  const w = wins[key];
  if (!w) return;
  w.el.style.left = `${Math.round(x)}px`;
  w.el.style.top = `${Math.round(y)}px`;
}

function saveLayoutNow() {
  if (!win || !wins.main || !inited || destroying || restoringLayout) return;
  clearTimeout(layoutSaveTimer);
  layoutSaveTimer = 0;
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({
      v: 1,
      main: posOf('main'),
      mainMin: wins.main.state === 'min',
      mainPrevState: wins.main.prevState || 'normal',
      subPos: { ...subPos },
      attached: [...attached],
    }));
  } catch { /* 隐私模式/配额满：不影响播放器 */ }
}

function scheduleLayoutSave() {
  if (!inited || destroying || restoringLayout || layoutSaveTimer) return;
  layoutSaveTimer = setTimeout(() => {
    layoutSaveTimer = 0;
    saveLayoutNow();
  }, 120);
}

// 关闭/刷新页面前同步落盘，确保最后拖动的位置不会丢。
window.addEventListener('pagehide', () => { if (engine) saveLayoutNow(); });

function defaultSubPos(key) {
  const m = posOf('main') || { x: 8, y: 8 };
  const off = engine ? engine.panelOffset(key) : { x: 0, y: 0 };
  const zoom = engine ? (engine.state.zoom || 1) : 1;
  return { x: m.x + Math.round(off.x * zoom), y: m.y + Math.round(off.y * zoom) };
}

// 把正在拖的矩形 (x,y,w,h) 与一组参照窗口做磁吸：另一轴离得够近才参与，避免隔老远乱吸。
// 每个方向同时尝试“贴边（左贴右/右贴左/上贴下/下贴上）、同边对齐、中心对齐”，取最近且不超过 SNAP 的。
function snapToRects(x, y, w, h, rects) {
  let bestX = null;
  let bestY = null;
  for (const r of rects) {
    if (!r || !(r.w > 0) || !(r.h > 0)) continue;
    const nearY = y < r.y + r.h + SNAP && y + h > r.y - SNAP;
    if (nearY) {
      const xs = [
        r.x + r.w,                 // 子窗左边贴参照右边
        r.x - w,                   // 子窗右边贴参照左边
        r.x,                       // 左对齐
        r.x + r.w - w,             // 右对齐
        r.x + (r.w - w) / 2,       // 水平居中
      ];
      for (const cand of xs) {
        const diff = Math.abs(x - cand);
        if (diff <= SNAP && (!bestX || diff < bestX.diff)) bestX = { diff, value: cand };
      }
    }
    const nearX = x < r.x + r.w + SNAP && x + w > r.x - SNAP;
    if (nearX) {
      const ys = [
        r.y + r.h,                 // 子窗上边贴参照下边
        r.y - h,                   // 子窗下边贴参照上边
        r.y,                       // 顶对齐
        r.y + r.h - h,             // 底对齐
        r.y + (r.h - h) / 2,       // 垂直居中
      ];
      for (const cand of ys) {
        const diff = Math.abs(y - cand);
        if (diff <= SNAP && (!bestY || diff < bestY.diff)) bestY = { diff, value: cand };
      }
    }
  }
  return {
    x: bestX ? bestX.value : x,
    y: bestY ? bestY.value : y,
    hit: !!(bestX || bestY),
  };
}

function visibleOtherRects(key) {
  const rects = [];
  for (const k of ['main', ...WINDOW_KEYS]) {
    if (k === key) continue;
    const winEl = wins[k];
    if (!winEl || winEl.el.style.display === 'none') continue;
    const p = posOf(k);
    if (p) rects.push(p);
  }
  return rects;
}

// 子窗口松手时仍贴着主窗口就吸住，返回 true 表示已吸附（位置也对齐到贴边/对齐线）
function snapSubToMain(key) {
  const m = posOf('main');
  const s = posOf(key);
  if (!m || !s) return false;
  const snapped = snapToRects(s.x, s.y, s.w, s.h, [m]);
  if (!snapped.hit) return false;
  setPos(key, snapped.x, snapped.y);
  subPos[key] = { x: snapped.x, y: snapped.y };
  return true;
}

// 两个窗口是否紧邻（贴边或轻微重叠）；4px 容差吸收取整误差。
function windowsLinked(a, b) {
  if (!a || !b) return false;
  const tol = 4;
  const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
  return (gapX <= tol && gapY <= 0) || (gapY <= tol && gapX <= 0);
}

// 拖主窗前按实际窗口位置重算与主窗连成一片的所有子窗（含隔着别的子窗间接相连的，
// 比如歌词秀挨着主窗、音乐窗挨着歌词秀）。不能只信内存里的 attached——旧版布局存档
// 里它可能为空或不全，也不能只看“直接贴着主窗”的一圈，否则间接相连的窗会掉队。
function refreshAttachedToMain() {
  const visible = ['main', ...WINDOW_KEYS].filter((k) => {
    const w = wins[k];
    return w && w.el.style.display !== 'none' && posOf(k);
  });
  if (!visible.includes('main')) return;
  const rects = new Map(visible.map((k) => [k, posOf(k)]));
  // 旧附着关系也保留（皮肤默认摆位可能留几像素缝，或隔着别的子窗）；
  // 再补上几何上紧贴/在磁吸范围内的窗，覆盖旧存档 attached 丢失的情况。
  const prior = new Set(attached);
  const seen = new Set(['main']);
  const queue = ['main'];
  while (queue.length) {
    const cur = queue.shift();
    const a = rects.get(cur);
    for (const k of visible) {
      if (seen.has(k)) continue;
      const b = rects.get(k);
      let linked = prior.has(k) || windowsLinked(a, b);
      if (!linked && a && b) linked = snapToRects(b.x, b.y, b.w, b.h, [a]).hit;
      if (linked) {
        seen.add(k);
        queue.push(k);
      }
    }
  }
  attached.clear();
  for (const k of seen) if (k !== 'main') attached.add(k);
}

function moveWindow(key, x, y) {
  const w = wins[key];
  if (!w) return;
  const a = area();
  const ww = w.el.offsetWidth;
  const hh = w.el.offsetHeight;
  const keepX = Math.min(ww, key === 'main' ? 80 : 60);
  const nx = Math.min(Math.max(x, -ww + keepX), a.w - keepX);
  const ny = Math.min(Math.max(y, 0), Math.max(0, a.h - 24));
  if (key === 'main') {
    // 主窗开始/继续拖动前，按实际相邻关系补登记贴着主窗的子窗，避免旧布局存档导致子窗掉队。
    refreshAttachedToMain();
    const cur = posOf('main');
    const dx = nx - cur.x;
    const dy = ny - cur.y;
    if (!dx && !dy) return;
    setPos('main', nx, ny);
    // 吸附在主窗口上的子窗口跟着一起走；已经拆出去的原地不动
    for (const k of attached) {
      const p = posOf(k);
      if (!p) continue;
      setPos(k, p.x + dx, p.y + dy);
      subPos[k] = { x: Math.round(p.x + dx), y: Math.round(p.y + dy) };
    }
  } else {
    // 拖子窗口就是在拆它：先从吸附组里摘掉；拖动过程中实时磁吸到主窗和其它可见子窗。
    attached.delete(key);
    const snapped = snapToRects(nx, ny, ww, hh, visibleOtherRects(key));
    setPos(key, snapped.x, snapped.y);
    subPos[key] = { x: Math.round(snapped.x), y: Math.round(snapped.y) };
  }
  scheduleLayoutSave();
}

function onWindowDragEnd(key) {
  if (!engine) return;
  if (key === 'main') {
    for (const k of WINDOW_KEYS) {
      if (!wins[k]) continue;
      if (wins[k].el.style.display === 'none') continue;
      snapSubToMain(k); // 顺带把拖到主窗磁吸范围的散窗吸上，但不在此删除间接相连的窗
    }
    refreshAttachedToMain();
  } else if (key && wins[key]) {
    if (snapSubToMain(key)) attached.add(key);
    else attached.delete(key);
  }
  scheduleLayoutSave();
}

// 音乐窗默认贴到主窗口组的右边（优先照清单 BrowserWnd2 相对 PlayerWnd 的偏移），
// 放不下换左边，再不行就居中；和参考客户端 ToggleMusicWindow 的落点规则一致。
function defaultBrowserPos() {
  const m = posOf('main') || { x: 8, y: 8, w: 0, h: 0 };
  const size = (engine && engine.panelSize('browser')) || { w: 560, h: 440 };
  const a = area();
  // 音乐窗要避开整组主/子窗体，而不是只按主窗右缘摆位；
  // 否则经典 2×2 布局下它会把右上/右下两个子窗直接盖住。
  let gx0 = m.x; let gy0 = m.y; let gx1 = m.x + m.w; let gy1 = m.y + m.h;
  for (const k of PANEL_KEYS) {
    const w = wins[k];
    if (!w || w.el.style.display === 'none') continue;
    const p = posOf(k);
    if (!p || !(p.w > 0) || !(p.h > 0)) continue;
    gx0 = Math.min(gx0, p.x); gy0 = Math.min(gy0, p.y);
    gx1 = Math.max(gx1, p.x + p.w); gy1 = Math.max(gy1, p.y + p.h);
  }
  const rightX = gx1 + 6;
  const leftX = gx0 - size.w - 6;
  let x;
  if (rightX + size.w <= a.w - 4) x = rightX;
  else if (leftX >= 4) x = leftX;
  else x = Math.round((a.w - size.w) / 2);
  let y = Math.min(gy0, a.h - size.h - 28);
  x = Math.min(Math.max(x, 4), Math.max(4, a.w - size.w - 4));
  y = Math.min(Math.max(y, 4), Math.max(4, a.h - size.h - 28));
  return { x, y };
}

function openBrowserWindow() {
  const size = engine.panelSize('browser') || { w: 560, h: 440 };
  const pos = subPos.browser || defaultBrowserPos();
  const body = document.createElement('div');
  body.className = 'player-app player-panel-app player-browser-app';
  body.innerHTML = '<div class="player-stage"><canvas class="player-canvas"></canvas></div><div class="player-browser-view"></div>';
  const w = runtime.wm.open({
    id: 'player-browser',
    appId: 'player-panel',
    title: '音乐窗',
    icon: 'ttplayer',
    x: pos.x,
    y: pos.y,
    w: size.w,
    h: size.h,
    minW: 240,
    minH: 160,
    frameless: true,
    resizable: false,
    taskbar: false,
    body,
    onResize: () => { if (engine) engine.lastRenderAt = 0; },
    onActivate: () => { engine?.setActive(true); },
    onClose: () => {
      const intentional = closingByUs.has('browser');
      closingByUs.delete('browser');
      if (wins.browser === w) {
        wins.browser = null;
        attached.delete('browser');
      }
      engine?.detachTarget('browser');
      if (!intentional && !destroying && engine) engine.hidePanelByWindow('browser');
    },
  });
  wins.browser = w;
  subPos.browser = { x: pos.x, y: pos.y };
  engine.attachTarget('browser', body.querySelector('.player-canvas'), body.querySelector('.player-stage'));
  engine.attachBrowserView(body.querySelector('.player-browser-view'));
  if (!restoringLayout || (savedLayout?.attached || []).includes('browser')) attached.add('browser');
  applyTop();
  scheduleLayoutSave();
  return w;
}

function openPanelWindow(key) {
  const size = engine.panelSize(key) || { w: 160, h: 120 };
  const pos = subPos[key] || defaultSubPos(key);
  const body = document.createElement('div');
  body.className = 'player-app player-panel-app';
  body.innerHTML = '<div class="player-stage"><canvas class="player-canvas"></canvas></div>';
  const w = runtime.wm.open({
    id: 'player-' + key,
    appId: 'player-panel',
    title: '千千静听',
    icon: 'ttplayer',
    x: pos.x,
    y: pos.y,
    w: size.w,
    h: size.h,
    minW: 40,
    minH: 16,
    frameless: true,
    resizable: false,
    taskbar: false,
    body,
    onResize: () => { if (engine) engine.lastRenderAt = 0; },
    onClose: () => {
      const intentional = closingByUs.has(key);
      closingByUs.delete(key);
      if (wins[key] === w) {
        wins[key] = null;
        attached.delete(key);
      }
      engine?.detachTarget(key);
      // 用户点皮肤上的「关闭」关掉子窗口 = 隐藏该面板（下次可从菜单/按钮再打开）
      if (!intentional && !destroying && engine) {
        engine.hidePanelByWindow(key);
      }
    },
  });
  wins[key] = w;
  subPos[key] = { x: pos.x, y: pos.y };
  engine.attachTarget(key, body.querySelector('.player-canvas'), body.querySelector('.player-stage'));
  if (!restoringLayout || (savedLayout?.attached || []).includes(key)) attached.add(key);
  applyTop();
  scheduleLayoutSave();
  return w;
}

function closePanelWindow(key) {
  const w = wins[key];
  if (!w) return;
  closingByUs.add(key);
  wins[key] = null;
  attached.delete(key);
  engine?.detachTarget(key);
  w.close();
  scheduleLayoutSave();
}

function syncPanels() {
  if (!engine || !wins.main || destroying || !inited) return;
  const compact = engine.state.compact;
  for (const key of PANEL_KEYS) {
    const size = engine.panelSize(key);
    const want = engine.panelShown(key) && !!size && !compact && !mainMin;
    if (want && !wins[key]) openPanelWindow(key);
    else if (!want && wins[key]) closePanelWindow(key);
    else if (wins[key] && size) {
      const cur = posOf(key);
      if (cur && (cur.w !== size.w || cur.h !== size.h)) {
        wins[key].setBounds({ w: size.w, h: size.h });
        if (attached.has(key)) snapSubToMain(key);
      }
    }
  }
  // 音乐窗：单独的皮肤版式窗口，不参与 2×2 自动排布
  const bsize = engine.panelSize('browser');
  const wantBrowser = engine.panelShown('browser') && !!bsize && !compact && !mainMin;
  if (wantBrowser && !wins.browser) openBrowserWindow();
  else if (!wantBrowser && wins.browser) closePanelWindow('browser');
  else if (wins.browser && bsize) {
    const cur = posOf('browser');
    if (cur && (cur.w !== bsize.w || cur.h !== bsize.h)) wins.browser.setBounds({ w: bsize.w, h: bsize.h });
    engine.browserView?.syncLayout();
  }
}

function setSubsVisible(show) {
  for (const key of WINDOW_KEYS) {
    const w = wins[key];
    if (w) w.el.style.display = show ? '' : 'none';
  }
}

function applyTop() {
  if (!engine || !engine.state.onTop) return;
  let z = TOP_Z;
  const order = ['main', ...WINDOW_KEYS];
  for (const k of order) {
    const w = wins[k];
    if (w) w.el.style.zIndex = String(++z);
  }
}

// 主窗口尺寸 / 首次摆位。首次打开：按可见面板的包围盒把整组居中，再把子窗口放到主窗口旁边。
function fit(size) {
  if (!engine || !wins.main) return;
  const preferred = size || engine.preferredSize();
  if (!preferred) return;
  const a = area();
  const zoom = engine.state.zoom || 1;
  const w = Math.min(a.w - 8, Math.max(40, preferred.w));
  const h = Math.min(a.h - 8, Math.max(16, preferred.h));
  // 刷新恢复：主窗回到上次拖到的位置（尺寸仍跟随当前皮肤/缩放），不再整组重新居中。
  if (restoringLayout && savedLayout?.main) {
    const p = savedLayout.main;
    const keep = Math.min(w, 80);
    const lo = -w + keep;
    const hi = Math.max(lo, a.w - keep);
    const nx = Math.min(Math.max(Number(p.x) || 0, lo), hi);
    const ny = Math.min(Math.max(Number(p.y) || 0, 0), Math.max(0, a.h - 24));
    wins.main.setBounds({ x: nx, y: ny, w, h });
    placed = true;
    return;
  }
  if (!placed) {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    const keys = ['player', ...PANEL_KEYS.filter((k) => engine.panelShown(k))];
    for (const k of keys) {
      const p = engine.positions[k];
      if (!p) continue;
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x + p.w); y1 = Math.max(y1, p.y + p.h);
    }
    if (!Number.isFinite(x0)) { x0 = 0; y0 = 0; x1 = w / zoom; y1 = h / zoom; }
    const gw0 = (x1 - x0) * zoom;
    const gh0 = (y1 - y0) * zoom;
    // 默认音乐窗也一起打开时，首次居中要把它的宽度算进去，整组五窗才能都落在屏幕内。
    let gw = gw0;
    let gh = gh0;
    if (engine.state.showBrowser && !engine.state.compact) {
      const bs = engine.panelSize('browser');
      if (bs) {
        gw += bs.w + 6;
        gh = Math.max(gh, bs.h);
      }
    }
    let mx = Math.round((a.w - gw) / 2 - x0 * zoom);
    let my = Math.round((a.h - gh) / 2 - 24 - y0 * zoom);
    mx = Math.min(Math.max(mx, 8), Math.max(8, a.w - gw - 8));
    my = Math.max(4, my);
    wins.main.setBounds({ x: mx, y: my, w, h });
    // 子窗口如果已经开了（比如换肤后重新摆位），一起挪到新的默认位置
    attached.clear();
    for (const k of PANEL_KEYS) {
      if (!wins[k]) continue;
      const pos = defaultSubPos(k);
      const s = engine.panelSize(k);
      setPos(k, pos.x, pos.y);
      subPos[k] = pos;
      if (s) wins[k].setBounds({ w: s.w, h: s.h });
      attached.add(k);
    }
    placed = true;
  } else {
    const p = posOf('main');
    const keep = Math.min(w, 80);
    const lo = -w + keep;
    const hi = Math.max(lo, a.w - keep);
    const nx = Math.min(Math.max(p.x, lo), hi);
    const ny = Math.min(Math.max(p.y, 0), Math.max(0, a.h - 24));
    wins.main.setBounds({ x: nx, y: ny, w, h });
  }
  scheduleLayoutSave();
}

function resetWindowLayout() {
  if (!engine) return;
  placed = false;
  savedLayout = null;
  attached.clear();
  fit(engine.preferredSize());
  if (wins.browser) {
    const pos = defaultBrowserPos();
    setPos('browser', pos.x, pos.y);
    subPos.browser = pos;
    attached.add('browser');
  }
  scheduleLayoutSave();
}

export async function open(args = {}) {
  if (win && engine) {
    win.restore();
    if (args.track) engine.playExternal(args.track);
    return win;
  }
  placed = false;
  attached.clear();
  wins = {};
  subPos = {};
  closingByUs = new Set();
  mainMin = false;
  destroying = false;
  inited = false;
  restoringLayout = false;
  savedLayout = readStoredLayout();
  clearTimeout(layoutSaveTimer);
  layoutSaveTimer = 0;

  const host = document.createElement('div');
  host.className = 'player-app';
  host.innerHTML = '<div class="player-stage"><canvas class="player-canvas"></canvas></div>';

  win = runtime.wm.open({
    id: 'player',
    appId: 'player',
    title: '千千静听',
    icon: 'ttplayer',
    w: 268,
    h: 165,
    minW: 40,
    minH: 16,
    frameless: true,
    resizable: false,
    body: host,
    onActivate: (on) => engine?.setActive(on),
    onResize: () => engine?.onHostResize(),
    onClose: () => {
      destroying = true;
      for (const key of WINDOW_KEYS) {
        const w = wins[key];
        if (!w) continue;
        closingByUs.add(key);
        wins[key] = null;
        w.close();
      }
      wins = {};
      attached.clear();
      trayIcon?.remove();
      trayIcon = null;
      engine?.setVisible(false);
      engine?.destroy();
      offTopFocus?.();
      offTopFocus = null;
      engine = null;
      win = null;
      inited = false;
      destroying = false;
      if (window.__player) delete window.__player;
    },
  });
  wins.main = win;

  engine = new PlayerEngine(host, {
    frameless: true,
    initialTrack: args.track,
    skin: args.skin || new URLSearchParams(location.search).get('skin') || undefined,
    onTitle: (title) => { win?.setTitle(title); trayIcon?.setTitle(title); },
    onExit: () => win?.close(),
    onMinimize: () => win?.minimize(),
    onSkinChange: (size) => fit(size),
    syncPanels: () => syncPanels(),
    // 仅用户主动换肤/恢复默认布局时才重置外壳窗口。
    // 启动时 engine.init() 里的 setSkin() 也会触发这个回调，那时不能清掉刚读出来的布局存档，
    // 否则刷新后只恢复主窗，子窗会被打回初始位置，拖动主窗就会“分家”。
    onLayoutReset: () => { if (inited) resetWindowLayout(); },
    setOnTop: (on) => {
      if (!win) return;
      offTopFocus?.();
      offTopFocus = null;
      if (!on) {
        win.el.style.zIndex = String(win.wm.z);
        return;
      }
      applyTop();
      offTopFocus = bus.on('window:focus', (target) => {
        if (!win) return;
        const ours = Object.values(wins).includes(target);
        if (ours) applyTop();
        else if (win.el.style.zIndex !== String(TOP_Z + 1)) applyTop();
      });
    },
    // 拖动皮肤空白处 → 移动这个面板所在的窗口（主窗拖主窗，子窗各拖各的）
    getWindowPos: (key) => {
      const p = posOf(key || 'main');
      return p ? { x: p.x, y: p.y, w: p.w, h: p.h } : null;
    },
    moveWindow: (key, x, y) => moveWindow(key || 'main', x, y),
    onWindowDragEnd: (key) => onWindowDragEnd(key || 'main'),
  });

  const off = bus.on('window:state', (target) => {
    if (target !== win) return;
    const min = target.state === 'min';
    mainMin = min;
    if (min) setSubsVisible(false);
    else if (engine && !engine.state.compact) setSubsVisible(true);
    engine?.setVisible(!min);
    scheduleLayoutSave();
  });
  win.spec.onBeforeClose = () => { off(); return true; };
  window.__player = engine;

  try {
    await engine.init();
    inited = true;
    engine.setActive(win.wm.active === win);
    engine.applyOnTop();
    addTray();
    trayIcon?.setTitle(engine.getTitle());
    const canRestore = !!(savedLayout && savedLayout.main && Number.isFinite(Number(savedLayout.main.x)));
    restoringLayout = canRestore;
    if (canRestore) {
      placed = true;
      subPos = { ...(savedLayout.subPos || {}) };
      attached = new Set((Array.isArray(savedLayout.attached) ? savedLayout.attached : []).filter((k) => WINDOW_KEYS.includes(k)));
    }
    fit();
    syncPanels();
    restoringLayout = false;
    if (canRestore && savedLayout.mainMin) win.minimize();
    saveLayoutNow();
  } catch (err) {
    restoringLayout = false;
    console.error('[player] 初始化失败', err);
    engine?.showToast?.('播放器启动失败：' + (err && err.message ? err.message : err), 6000);
    if (win) setTimeout(() => win && win.close(), 1200);
    return null;
  }

  requestAnimationFrame(() => fit());
  return win;
}

export function close() { win?.close(); }

export function getEngine() { return engine; }