// 桌面窗口会话：刷新页面后按原样恢复打开的窗口、位置尺寸、最小化/最大化与焦点。
// 每个程序窗口在 registry.launch() 里记下「怎么重新打开它」；这里只负责存档与回放。
import { bus } from './dom.js';

const SESSION_KEY = 'qy-xp-window-session-v1';
const SESSION_VERSION = 1;

let wm = null;
let launchFn = null;
let enabled = false;
let restoring = false;
let saveTimer = 0;

function readSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return data && data.v === SESSION_VERSION && Array.isArray(data.windows) ? data : null;
  } catch {
    return null;
  }
}

export function hasSavedWindowSession() {
  return !!readSession();
}

// 只保留能 JSON 化的普通参数（File/Blob/函数等运行时对象无法跨刷新复用）。
export function sanitizeSessionArgs(args) {
  if (!args || typeof args !== 'object') return {};
  try {
    const copy = JSON.parse(JSON.stringify(args));
    if (!copy || typeof copy !== 'object') return {};
    return JSON.stringify(copy).length <= 4096 ? copy : {};
  } catch {
    return {};
  }
}

function isRestorable(win) {
  if (!win || win.spec?.dialog || win._closing || win._closed) return false;
  if (!win.__restore || !win.__restore.appId) return false;
  // 播放器的歌词秀/播放列表/均衡器/音乐窗由播放器自己的布局恢复，不按独立程序重开。
  if (win.appId === 'player-panel' || win.__restore.appId === 'player-panel') return false;
  return true;
}

function buildSnapshot() {
  if (!wm) return null;
  const wins = wm.windows
    .filter(isRestorable)
    .slice()
    .sort((a, b) => (Number(a.el.style.zIndex) || 0) - (Number(b.el.style.zIndex) || 0));
  const entries = wins.map((win) => {
    const args = typeof win.__sessionArgs === 'function' ? win.__sessionArgs() : win.__restore.args;
    return {
      appId: win.__restore.appId,
      args: sanitizeSessionArgs(args),
      bounds: {
        x: win.el.offsetLeft,
        y: win.el.offsetTop,
        w: win.el.offsetWidth,
        h: win.el.offsetHeight,
      },
      state: win.state === 'max' || win.state === 'min' ? win.state : 'normal',
      restoreBounds: win.restoreBounds ? { ...win.restoreBounds } : null,
    };
  });
  const activeIndex = wm.active ? wins.indexOf(wm.active) : -1;
  return {
    v: SESSION_VERSION,
    updatedAt: Date.now(),
    windows: entries,
    activeIndex: activeIndex >= 0 ? activeIndex : -1,
  };
}

export function saveWindowSessionNow() {
  if (!enabled || restoring || !wm) return;
  clearTimeout(saveTimer);
  saveTimer = 0;
  try {
    const data = buildSnapshot();
    if (data) localStorage.setItem(SESSION_KEY, JSON.stringify(data));
  } catch { /* 隐私模式/配额满时不阻塞桌面 */ }
}

export function saveWindowSessionSoon() {
  if (!enabled || restoring || !wm) return;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    saveWindowSessionNow();
  }, 120);
}

export function initWindowSession(wmRef, launch) {
  wm = wmRef;
  launchFn = launch;
  enabled = true;
  for (const evt of ['window:open', 'window:close', 'window:state', 'window:focus', 'window:bounds', 'window:title']) {
    bus.on(evt, saveWindowSessionSoon);
  }
  window.addEventListener('pagehide', saveWindowSessionNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveWindowSessionNow();
  });
}

// 返回 true 表示本地确实有一份会话存档（哪怕窗口列表为空，也代表用户上次关掉了全部窗口）。
export async function restoreWindowSession() {
  const data = readSession();
  if (!data) return false;
  restoring = true;
  const created = [];
  try {
    for (const entry of data.windows) {
      if (!entry || !entry.appId || !launchFn) continue;
      let win = null;
      try {
        win = await launchFn(entry.appId, entry.args || {});
      } catch (err) {
        console.warn('[session] 恢复窗口失败', entry.appId, err);
        continue;
      }
      if (!win || !win.spec) continue;
      // 旧版只允许单实例的程序可能返回已有窗口；恢复位置/状态只做一次。
      if (created.includes(win)) continue;
      win.applySession?.({
        bounds: entry.bounds,
        state: entry.state,
        restoreBounds: entry.restoreBounds,
      });
      created.push(win);
    }
    const active = Number.isInteger(data.activeIndex) ? created[data.activeIndex] : null;
    if (active && active.state !== 'min') {
      wm.focus(active);
    } else {
      const top = created.filter((w) => w.state !== 'min').pop();
      if (top) wm.focus(top);
    }
  } finally {
    restoring = false;
  }
  saveWindowSessionNow();
  return true;
}