// 「千音爱听」在 XP 桌面里的容器：一个无边框窗口 + 一块皮肤画布。
// 皮肤本身就是窗口——没有 XP 标题栏、蓝边框和缩放热区，拖动皮肤就拖动窗口，
// 皮肤上的「最小化」进任务栏，「关闭」退出程序。
import { runtime } from '../../shell/runtime.js';
import { bus } from '../../shell/dom.js';
import { PlayerEngine } from './engine.js';

let win = null;
let engine = null;
let placed = false;
let moveRaf = 0;
let moveRafTimer = 0;
let pendingMove = null;
let offTopFocus = null;
// 置顶时用的 z-index：比外壳普通窗口高一大截，别的窗口 focus 也不会盖上来
const TOP_Z = '9000';

export async function open(args = {}) {
  if (win && engine) {
    win.restore();
    if (args.track) engine.playExternal(args.track);
    return win;
  }
  placed = false;

  const host = document.createElement('div');
  host.className = 'player-app';
  host.innerHTML = '<div class="player-stage"><canvas class="player-canvas"></canvas></div><div class="player-toast"></div>';

  win = runtime.wm.open({
    id: 'player',
    appId: 'player',
    title: 'windows-xp-web',
    icon: 'ttplayer',
    w: 620,
    h: 460,
    // 迷你条只有 25px 高，外壳默认的 minH=120 会把窗口撑成一条空条，这里放开下限
    minW: 120,
    minH: 20,
    frameless: true,
    resizable: false,
    body: host,
    onActivate: (on) => engine?.setActive(on),
    onResize: () => engine?.onHostResize(),
    onClose: () => {
      // destroy 才是真正的收尾：摘全局事件、停 rAF/定时器、断 ResizeObserver、
      // 关 AudioContext、回收 ObjectURL。以前只 setVisible(false)，
      // 关掉窗口音乐还在放、每开一次就漏一套监听和音频上下文。
      engine?.setVisible(false);
      engine?.destroy();
      offTopFocus?.();
      offTopFocus = null;
      engine = null;
      win = null;
      pendingMove = null;
      if (moveRaf) cancelAnimationFrame(moveRaf);
      clearTimeout(moveRafTimer);
      moveRaf = 0;
      if (window.__player) delete window.__player;
    },
  });

  engine = new PlayerEngine(host, {
    // 皮肤本身就是窗口，没有外壳标题栏，尺寸就不要给标题栏留位
    frameless: true,
    initialTrack: args.track,
    // ?skin=xxx 可以直接指定皮肤，方便分享某个皮肤的链接
    skin: args.skin || new URLSearchParams(location.search).get('skin') || undefined,
    onTitle: (title) => win?.setTitle(title),
    onExit: () => win?.close(),
    onMinimize: () => win?.minimize(),
    onSkinChange: (size) => fit(size),
    // 外壳没有原生「总在最前」，用最高 z-index 顶住，并在别的窗口获得焦点时重新抬起来
    setOnTop: (on) => {
      if (!win) return;
      win.el.style.zIndex = on ? TOP_Z : String(win.wm.z);
      offTopFocus?.();
      offTopFocus = null;
      if (!on) return;
      offTopFocus = bus.on('window:focus', (target) => {
        if (target === win || !win) return;
        if (win.el.style.zIndex !== TOP_Z) win.el.style.zIndex = TOP_Z;
      });
    },
    // 拖动皮肤空白处 → 移动整个窗口（和千千静听里拖窗口一样）
    getWindowPos: () => (win
      ? { x: win.el.offsetLeft, y: win.el.offsetTop, w: win.el.offsetWidth, h: win.el.offsetHeight }
      : null),
    // 一帧只落一次位置：pointermove 一秒钟能来上百个，直接写 style 会抖。
    // 这里也不走 setBounds，免得每次都触发 onResize → 重新量尺寸/关菜单。
    moveWindow: (x, y) => {
      if (!win) return;
      pendingMove = { x, y };
      if (moveRaf) return;
      const flush = () => {
        if (moveRaf) cancelAnimationFrame(moveRaf);
        moveRaf = 0;
        if (!pendingMove || !win) return;
        const area = win.wm.workArea();
        const w = win.el.offsetWidth;
        const h = win.el.offsetHeight;
        // 夹取范围：横向至少留 200px（不足 200 的窄窗口就整窗可见）在屏幕里，
        // 以前写死 area.w - 60，能把整个播放器推到只剩 60px 露在右边缘，标题栏都抓不到。
        const keep = Math.min(w, 200);
        win.el.style.left = `${Math.round(Math.min(Math.max(pendingMove.x, -w + keep), area.w - keep))}px`;
        win.el.style.top = `${Math.round(Math.min(Math.max(pendingMove.y, 0), area.h - 30))}px`;
        pendingMove = null;
      };
      moveRaf = requestAnimationFrame(flush);
      // 兜底：页面不在合成状态时 rAF 不跑，别让窗口卡在上一帧
      clearTimeout(moveRafTimer);
      moveRafTimer = setTimeout(flush, 40);
    },
  });

  const off = bus.on('window:state', (target) => {
    if (target !== win) return;
    engine?.setVisible(target.state !== 'min');
  });
  win.spec.onBeforeClose = () => { off(); return true; };
  // 调试口：控制台里 __player.setSkin('xxx') 可以直接换皮肤
  window.__player = engine;

  try {
    await engine.init();
    engine.setActive(win.wm.active === win);
    // 恢复上次的「总在最前」状态（以前这个开关只存在 state 里，从不真正生效）
    engine.applyOnTop();
  } catch (err) {
    // 初始化失败不能留一个空窗口：告诉用户原因并关掉，避免以后每次点图标都空白
    console.error('[player] 初始化失败', err);
    engine?.showToast?.('播放器启动失败：' + (err && err.message ? err.message : err), 6000);
    if (win) setTimeout(() => win && win.close(), 1200);
    return null;
  }

  // 首次打开按皮肤面板的包围盒把窗口调到合适大小，并放到屏幕中间偏上。
  // 面板尺寸要等 skin 与字体都算过才准，所以隔一帧再量一次。
  function fit(size) {
    const preferred = size || engine?.preferredSize?.();
    if (!preferred || !win) return;
    const area = win.wm.workArea();
    // 迷你条按 <mini_window> 的高度来（25px 这种），不要套播放器的 120px 下限
    const minH = engine?.state?.compact ? 20 : 120;
    const w = Math.min(area.w - 40, Math.max(160, preferred.w));
    const h = Math.min(area.h - 40, Math.max(minH, preferred.h));
    const next = { w, h };
    if (!placed) {
      next.x = Math.max(8, Math.round((area.w - w) / 2));
      next.y = Math.max(8, Math.round((area.h - h) / 2 - 24));
      placed = true;
    } else {
      // 迷你条比播放器宽/窄都有可能，改尺寸后把窗口拉回工作区，免得被挤出屏幕外
      const left = win.el.offsetLeft;
      const top = win.el.offsetTop;
      next.x = w <= area.w - 16
        ? Math.min(Math.max(left, 8), area.w - w - 8)
        : Math.min(Math.max(left, -w + 80), area.w - 60);
      next.y = h <= area.h - 16
        ? Math.min(Math.max(top, 8), area.h - h - 8)
        : Math.min(Math.max(top, 0), area.h - 30);
    }
    win.setBounds(next);
  }
  fit();
  requestAnimationFrame(() => fit());
  return win;
}

export function close() { win?.close(); }

export function getEngine() { return engine; }
