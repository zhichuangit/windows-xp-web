// 显示 属性：主题 / 桌面 / 屏幕保护程序 / 外观 / 设置，五个选项卡都能真的动。
import { runtime } from '../shell/runtime.js';
import { el } from '../shell/dom.js';
import { iconImg } from '../shell/icons.js';

let win = null;

export const WALLPAPERS = [
  { id: 'bliss', label: 'Bliss（致敬版）', value: 'img/wallpaper-bliss.jpg', style: { backgroundImage: 'url("img/wallpaper-bliss.jpg")', backgroundColor: '#5b8cc4' } },
  { id: 'blue', label: 'Windows 蓝', value: 'linear-gradient(180deg, #1b4f9c 0%, #3a7fd0 55%, #6fa9e4 100%)', style: { backgroundImage: 'linear-gradient(180deg, #1b4f9c 0%, #3a7fd0 55%, #6fa9e4 100%)', backgroundColor: '#2c6cbd' } },
  { id: 'teal', label: '青绿', value: 'linear-gradient(180deg, #0d4f4a 0%, #16786c 60%, #2aa189 100%)', style: { backgroundImage: 'linear-gradient(180deg, #0d4f4a 0%, #16786c 60%, #2aa189 100%)', backgroundColor: '#12665d' } },
  { id: 'sunset', label: '黄昏', value: 'linear-gradient(180deg, #2b1b4d 0%, #7a3a6b 55%, #d98a6a 100%)', style: { backgroundImage: 'linear-gradient(180deg, #2b1b4d 0%, #7a3a6b 55%, #d98a6a 100%)', backgroundColor: '#5c2f56' } },
  { id: 'none', label: '（无）', value: 'none', style: { backgroundImage: 'none', backgroundColor: '#3a6ea5' } },
];

const KEY = 'qy-xp-wallpaper';
const THEME_KEY = 'qy-xp-theme';

export const THEMES = {
  blue: {
    label: '默认（蓝）',
    vars: {
      '--xp-title': 'linear-gradient(180deg, #0058e6 0%, #3d8bf5 7%, #2479f0 24%, #1873ee 74%, #0d63dd 90%, #084bbf 100%)',
      '--xp-taskbar': 'linear-gradient(180deg, #2b86ff 0%, #1d6fe2 8%, #2559d8 16%, #2156d2 74%, #1b4cbb 92%, #123fa0 100%)',
      '--xp-tray': 'linear-gradient(180deg, #14a2f5 0%, #0f8ce8 12%, #0b7fd6 70%, #0a74c8 100%)',
      '--xp-select': '#316ac5',
    },
  },
  olive: {
    label: '橄榄绿',
    vars: {
      '--xp-title': 'linear-gradient(180deg, #7d6c1c 0%, #a3a04a 7%, #8b8a34 24%, #7f802c 74%, #6f7024 90%, #5c5d1c 100%)',
      '--xp-taskbar': 'linear-gradient(180deg, #a3ad5c 0%, #8f9a45 8%, #7c8838 16%, #77842f 74%, #6a7628 92%, #576220 100%)',
      '--xp-tray': 'linear-gradient(180deg, #b3c06a 0%, #9daa55 12%, #8b9a45 70%, #7d8a3a 100%)',
      '--xp-select': '#5c7b23',
    },
  },
  silver: {
    label: '银色',
    vars: {
      '--xp-title': 'linear-gradient(180deg, #6f6f78 0%, #9a9aa4 7%, #85858f 24%, #7c7c86 74%, #6f6f79 90%, #5c5c66 100%)',
      '--xp-taskbar': 'linear-gradient(180deg, #b0b3bd 0%, #9b9ea8 8%, #8c8f99 16%, #868996 74%, #787b88 92%, #666974 100%)',
      '--xp-tray': 'linear-gradient(180deg, #c2c5cf 0%, #b0b3bd 12%, #9ea1ab 70%, #9194a0 100%)',
      '--xp-select': '#5a6b8c',
    },
  },
  classic: {
    label: 'Windows 经典',
    vars: {
      '--xp-title': 'linear-gradient(180deg, #0a246a 0%, #0a246a 100%)',
      '--xp-taskbar': 'linear-gradient(180deg, #d4d0c8 0%, #d4d0c8 100%)',
      '--xp-tray': 'linear-gradient(180deg, #d4d0c8 0%, #d4d0c8 100%)',
      '--xp-select': '#0a246a',
    },
  },
};

export function currentWallpaper() {
  const id = localStorage.getItem(KEY) || 'bliss';
  return WALLPAPERS.find((w) => w.id === id) || WALLPAPERS[0];
}

export function applyWallpaper(item) {
  const desktop = document.getElementById('desktop');
  const { backgroundImage, backgroundColor } = item.style;
  desktop.style.backgroundImage = backgroundImage;
  desktop.style.backgroundColor = backgroundColor;
  try { localStorage.setItem(KEY, item.id); } catch { /* 隐私模式下写不进去也不影响用 */ }
}

export function applyTheme(id) {
  const theme = THEMES[id] || THEMES.blue;
  for (const [k, v] of Object.entries(theme.vars)) document.documentElement.style.setProperty(k, v);
  document.documentElement.dataset.theme = id;
  try { localStorage.setItem(THEME_KEY, id); } catch { /* ignore */ }
}

export function restoreTheme() {
  applyTheme(localStorage.getItem(THEME_KEY) || 'blue');
}

// ------------------------------------------------------------ 屏幕保护程序
let saverNode = null;

const SAVERS = {
  none: '（无）',
  text3d: '三维文字',
  starfield: '飞越星空',
  marquee: '字幕',
  mystic: '神秘',
};

export function startScreensaver(kind, opts = {}) {
  stopScreensaver();
  if (!kind || kind === 'none') return null;
  const node = el('div', { class: 'scr-full' });
  const hint = el('div', { class: 'scr-hint', text: '移动鼠标或按任意键返回' });
  document.body.append(node, hint);
  saverNode = { node, hint, raf: 0, timers: [] };

  const stop = () => stopScreensaver();
  window.addEventListener('mousemove', stop, { once: true });
  window.addEventListener('keydown', stop, { once: true });
  window.addEventListener('pointerdown', stop, { once: true });

  if (kind === 'text3d') {
    const label = el('div', {
      style: {
        position: 'absolute', left: '0', top: '0', whiteSpace: 'nowrap',
        font: 'bold 64px "Times New Roman", serif', letterSpacing: '2px',
        color: '#7fd4ff', textShadow: '16px 4px 0 #0b3d6b, 18px 6px 12px rgba(0,0,0,.9)',
      },
    }, opts.text || 'windows-xp-web');
    node.append(label);
    let x = 80; let y = 120; let vx = 1.1; let vy = 0.8;
    const tick = () => {
      const w = node.clientWidth; const h = node.clientHeight;
      const lw = label.offsetWidth; const lh = label.offsetHeight;
      x += vx; y += vy;
      if (x < 0 || x > w - lw) { vx *= -1; x = Math.max(0, Math.min(w - lw, x)); }
      if (y < 0 || y > h - lh) { vy *= -1; y = Math.max(0, Math.min(h - lh, y)); }
      label.style.transform = `translate(${x}px, ${y}px)`;
      saverNode.raf = requestAnimationFrame(tick);
    };
    tick();
  } else if (kind === 'starfield') {
    const canvas = el('canvas');
    node.append(canvas);
    const ctx = canvas.getContext('2d');
    const stars = Array.from({ length: 420 }, () => ({ x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: 0.05 + Math.random() * 0.95 }));
    const tick = () => {
      const w = canvas.clientWidth; const h = canvas.clientHeight;
      if (canvas.width !== w) { canvas.width = w; canvas.height = h; }
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      ctx.fillRect(0, 0, w, h);
      for (const s of stars) {
        s.z -= 0.008;
        if (s.z <= 0.02) { s.x = (Math.random() - 0.5) * 2; s.y = (Math.random() - 0.5) * 2; s.z = 1; }
        const px = w / 2 + (s.x / s.z) * w * 0.5;
        const py = h / 2 + (s.y / s.z) * h * 0.5;
        if (px < 0 || px > w || py < 0 || py > h) continue;
        const r = Math.max(0.4, (1 - s.z) * 2.2);
        ctx.fillStyle = `rgba(${180 + s.z * 60 | 0},${210 + s.z * 40 | 0},255,${1 - s.z})`;
        ctx.fillRect(px, py, r, r);
      }
      saverNode.raf = requestAnimationFrame(tick);
    };
    tick();
  } else if (kind === 'marquee') {
    const text = el('div', {
      style: {
        position: 'absolute', top: '50%', left: '100%', transform: 'translateY(-50%)',
        font: 'bold 56px "SimHei", sans-serif', color: '#fff', whiteSpace: 'nowrap',
      },
    }, opts.text || 'windows-xp-web · 2001');
    node.append(text);
    let x = node.clientWidth;
    const tick = () => {
      x -= 3.2;
      if (x < -text.offsetWidth) x = node.clientWidth;
      text.style.left = `${x}px`;
      saverNode.raf = requestAnimationFrame(tick);
    };
    tick();
  } else if (kind === 'mystic') {
    const dot = el('div', {
      style: {
        position: 'absolute', width: '8px', height: '8px', borderRadius: '50%',
        background: 'radial-gradient(circle, #fff, rgba(120,180,255,.2) 60%, transparent 70%)',
      },
    });
    node.append(dot);
    let x = 200; let y = 200; let vx = 2.4; let vy = 1.8;
    const tick = () => {
      const w = node.clientWidth; const h = node.clientHeight;
      x += vx; y += vy;
      if (x < 0 || x > w) vx *= -1;
      if (y < 0 || y > h) vy *= -1;
      dot.style.transform = `translate(${x}px, ${y}px)`;
      saverNode.raf = requestAnimationFrame(tick);
    };
    tick();
  }
  return node;
}

export function stopScreensaver() {
  if (!saverNode) return;
  cancelAnimationFrame(saverNode.raf);
  saverNode.node.remove();
  saverNode.hint.remove();
  saverNode = null;
}

// 空闲自动启动屏保
let idleTimer = 0;
export function armIdleSaver() {
  const kind = localStorage.getItem('qy-xp-saver') || 'none';
  const mins = Number(localStorage.getItem('qy-xp-saver-wait') || '10');
  clearTimeout(idleTimer);
  const reset = () => {
    clearTimeout(idleTimer);
    if (kind === 'none') return;
    idleTimer = setTimeout(() => startScreensaver(kind, { text: localStorage.getItem('qy-xp-saver-text') || 'windows-xp-web' }), Math.max(1, mins) * 60000);
  };
  ['pointermove', 'keydown', 'pointerdown'].forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
  reset();
}

// ------------------------------------------------------------ 窗口
export function open() {
  if (win) { win.restore(); return win; }

  let picked = currentWallpaper();
  let theme = localStorage.getItem(THEME_KEY) || 'blue';
  let saver = localStorage.getItem('qy-xp-saver') || 'none';
  let saverText = localStorage.getItem('qy-xp-saver-text') || 'windows-xp-web';
  let saverWait = Number(localStorage.getItem('qy-xp-saver-wait') || '10');

  // ---------- 桌面
  const preview = el('div', { class: 'dp-monitor' }, el('div', { class: 'dp-screen' }));
  const screen = preview.firstChild;
  const wallList = el('div', { class: 'dp-list' });
  const paintPreview = () => {
    screen.style.backgroundImage = picked.style.backgroundImage;
    screen.style.backgroundColor = picked.style.backgroundColor;
  };
  for (const item of WALLPAPERS) {
    const row = el('button', { class: `dp-option${item.id === picked.id ? ' active' : ''}`, text: item.label });
    row.addEventListener('click', () => {
      picked = item;
      for (const node of wallList.children) node.classList.toggle('active', node === row);
      paintPreview();
    });
    row.addEventListener('dblclick', () => { applyWallpaper(picked); win?.close(); });
    wallList.append(row);
  }
  const tabDesktop = el('div', { class: 'dp-panel' },
    preview,
    el('div', { class: 'dp-right' }, el('div', { class: 'dp-title', text: '背景(B)：' }), wallList));

  // ---------- 主题
  const themeList = el('div', { class: 'dp-list' });
  const themePreview = el('div', { class: 'dp-monitor' }, el('div', { class: 'dp-screen' }));
  const paintThemePreview = () => {
    const p = THEMES[theme];
    themePreview.firstChild.style.background = 'linear-gradient(180deg,#2f6fc4,#78aade)';
    themePreview.firstChild.style.boxShadow = 'inset 0 0 0 1px #2a5f9e';
    themePreview.firstChild.replaceChildren(el('div', {
      style: {
        margin: '26px 8px 0', height: '16px', background: p.vars['--xp-title'],
        border: '1px solid rgba(0,0,0,.4)', color: '#fff', font: 'bold 8px var(--xp-font)',
        paddingLeft: '4px', lineHeight: '16px',
      },
    }, '窗口标题'), el('div', {
      style: { margin: '2px 8px 0', height: '10px', background: p.vars['--xp-taskbar'], border: '1px solid rgba(0,0,0,.4)' },
    }));
  };
  for (const [id, conf] of Object.entries(THEMES)) {
    const row = el('button', { class: `dp-option${id === theme ? ' active' : ''}`, text: conf.label });
    row.addEventListener('click', () => {
      theme = id;
      applyTheme(id);
      for (const node of themeList.children) node.classList.toggle('active', node === row);
      paintThemePreview();
    });
    themeList.append(row);
  }
  const tabTheme = el('div', { class: 'dp-panel' },
    themePreview,
    el('div', { class: 'dp-right' },
      el('div', { class: 'dp-title', text: '主题(T)：' }), themeList,
      el('div', { style: { color: '#666', marginTop: '8px', lineHeight: '1.6' } }, '点一下就能看到标题栏和任务栏换色，任务栏会和这个预览一样。')));

  // ---------- 屏幕保护程序
  const saverSel = el('select', { style: { font: '11px var(--xp-font)', height: '20px' } },
    ...Object.entries(SAVERS).map(([id, label]) => el('option', { value: id, text: label })));
  saverSel.value = saver;
  const waitInput = el('input', { type: 'number', min: '1', max: '99', value: String(saverWait), style: { width: '52px' } });
  const textInput = el('input', { value: saverText, style: { font: '11px var(--xp-font)', height: '20px', width: '150px' } });
  const saverMini = el('div', { class: 'dp-mini' });
  const saverPreview = el('div', { class: 'dp-mini' });
  saverMini.append(el('div', {
    style: { position: 'absolute', left: '8px', top: '26px', font: 'bold 13px serif', color: '#7fd4ff', textShadow: '3px 2px 0 #0b3d6b' },
  }, saverText));
  const paintMini = () => {
    saverPreview.replaceChildren();
    const kind = saverSel.value;
    if (kind === 'none') { saverPreview.style.background = '#000'; return; }
    if (kind === 'text3d') {
      saverPreview.append(el('div', {
        style: { position: 'absolute', left: '10px', top: '28px', font: 'bold 14px serif', color: '#7fd4ff', textShadow: '3px 2px 0 #0b3d6b' },
      }, saverText));
    } else if (kind === 'starfield') {
      for (let i = 0; i < 28; i += 1) {
        saverPreview.append(el('div', {
          style: {
            position: 'absolute', left: `${Math.random() * 100}%`, top: `${Math.random() * 100}%`,
            width: '2px', height: '2px', background: '#fff', opacity: String(0.3 + Math.random() * 0.7),
          },
        }));
      }
    } else if (kind === 'marquee') {
      saverPreview.append(el('div', {
        style: { position: 'absolute', left: '0', top: '30px', font: 'bold 12px sans-serif', color: '#fff', whiteSpace: 'nowrap', width: '100%', textAlign: 'center' },
      }, saverText));
    } else {
      saverPreview.append(el('div', { style: { position: 'absolute', left: '52px', top: '36px', width: '6px', height: '6px', borderRadius: '50%', background: '#cfe6ff', boxShadow: '0 0 8px #7fb0ff' } }));
    }
  };
  saverSel.addEventListener('change', paintMini);
  textInput.addEventListener('input', () => {
    saverText = textInput.value;
    saverMini.firstChild.textContent = saverText;
    paintMini();
  });
  const tabSaver = el('div', { style: { display: 'flex', gap: '16px', padding: '14px 16px', flex: '1', minHeight: '0' } },
    el('div', { class: 'dp-mini', style: { width: '140px', height: '104px', flex: 'none' } }, saverMini.firstChild),
    el('div', { style: { flex: '1' } },
      el('div', { class: 'dp-row' }, el('label', { text: '屏幕保护程序(S)：' })),
      el('div', { class: 'dp-row' }, saverSel, el('button', { class: 'xp-btn', text: '预览(V)', onclick: () => startScreensaver(saverSel.value, { text: saverText }) })),
      el('div', { class: 'dp-row' }, el('label', { text: '等待(W)：' }), waitInput, el('span', { text: '分钟' })),
      el('div', { class: 'dp-row' }, el('label', { text: '文字(T)：' }), textInput),
      el('div', { class: 'dp-row' }, el('label', { text: '预览：' }), saverPreview),
      el('div', { style: { color: '#666', marginTop: '6px', lineHeight: '1.6' } }, '预览是全屏的，动一下鼠标就回来。设置「等待」后，闲置到点会自动黑屏。')));

  // ---------- 外观
  const sizeSel = el('select', { style: { font: '11px var(--xp-font)', height: '20px' } },
    el('option', { value: 'normal', text: '正常' }), el('option', { value: 'large', text: '大字体' }));
  sizeSel.value = localStorage.getItem('qy-xp-fontsize') || 'normal';
  sizeSel.addEventListener('change', () => {
    document.documentElement.style.setProperty('--xp-font-size', sizeSel.value === 'large' ? '13px' : '11px');
    try { localStorage.setItem('qy-xp-fontsize', sizeSel.value); } catch { /* ignore */ }
  });
  const tabAppearance = el('div', { class: 'dp-panel' },
    el('div', { class: 'dp-monitor' }, el('div', { class: 'dp-screen', style: { background: 'linear-gradient(180deg,#2f6fc4,#78aade)' } },
      el('div', { style: { margin: '24px 10px 0', color: '#fff', font: 'bold 9px var(--xp-font)' } }, 'Windows 窗口预览'))),
    el('div', { class: 'dp-right' },
      el('div', { class: 'dp-title', text: '窗口和按钮(W)：' }),
      el('div', { class: 'dp-row' }, el('select', { style: { font: '11px var(--xp-font)' } }, el('option', { text: 'Windows XP 样式' }), el('option', { text: 'Windows 经典样式' }))),
      el('div', { class: 'dp-title', text: '色彩方案(C)：' }),
      el('div', { class: 'dp-row' }, el('select', {
        style: { font: '11px var(--xp-font)' },
        onchange: (e) => { theme = { '默认（蓝）': 'blue', '橄榄绿': 'olive', '银色': 'silver', 'Windows 经典': 'classic' }[e.target.value] || 'blue'; applyTheme(theme); },
      }, ...Object.values(THEMES).map((t) => el('option', { text: t.label })))),
      el('div', { class: 'dp-title', text: '字体大小(F)：' }),
      el('div', { class: 'dp-row' }, sizeSel)));

  // ---------- 设置
  const resSel = el('select', { style: { font: '11px var(--xp-font)' } },
    el('option', { text: '800 × 600 像素' }), el('option', { text: '1024 × 768 像素', selected: true }), el('option', { text: '1280 × 1024 像素' }));
  const tabSettings = el('div', { class: 'dp-panel' },
    el('div', { class: 'dp-monitor' }, el('div', { class: 'dp-screen', style: { background: '#0a0a0a' } },
      el('div', { style: { color: '#6bd06b', font: '7px "Lucida Console", monospace', padding: '6px', lineHeight: '1.4' } },
        'Display Adapter: NVIDIA GeForce2 MX 400\nMemory: 32 MB\nRefresh: 75 Hz\nColor: 32 Bit'))),
    el('div', { class: 'dp-right' },
      el('div', { class: 'dp-title', text: '屏幕分辨率' }),
      el('div', { class: 'dp-row' }, resSel),
      el('div', { style: { color: '#666', lineHeight: '1.6' } }, '这台 CRT 显示器只支持 1024×768 @ 75Hz。\n\n颜色质量：最高（32 位）'),
      el('div', { class: 'dp-row', style: { marginTop: '12px' } },
        el('button', {
          class: 'xp-btn', text: '高级(V)...', onclick: () => runtime.launch('sysprops', { tab: 'hardware' }),
        }))));

  // ---------- 选项卡切换
  const panels = { 主题: tabTheme, 桌面: tabDesktop, 屏幕保护程序: tabSaver, 外观: tabAppearance, 设置: tabSettings };
  let active = '桌面';
  const tabs = el('div', { class: 'dp-tabs' });
  const content = el('div', { style: { flex: '1', minHeight: '0', display: 'flex', flexDirection: 'column' } });
  const paintTab = () => {
    tabs.replaceChildren(...Object.keys(panels).map((name) => {
      const b = el('button', { class: `dp-tab${name === active ? ' active' : ''}`, text: name });
      b.addEventListener('click', () => { active = name; paintTab(); });
      return b;
    }));
    content.replaceChildren(panels[active]);
  };

  const buttons = el('div', { class: 'dp-buttons' },
    el('button', {
      class: 'xp-btn',
      text: '确定',
      onclick: () => {
        applyWallpaper(picked);
        applyTheme(theme);
        try {
          localStorage.setItem('qy-xp-saver', saverSel.value);
          localStorage.setItem('qy-xp-saver-text', saverText);
          localStorage.setItem('qy-xp-saver-wait', String(waitInput.value || 10));
        } catch { /* ignore */ }
        armIdleSaver();
        win.close();
      },
    }),
    el('button', { class: 'xp-btn', text: '取消', onclick: () => { applyTheme(localStorage.getItem(THEME_KEY) || 'blue'); win.close(); } }),
    el('button', { class: 'xp-btn', text: '应用(A)', onclick: () => applyWallpaper(picked) }));

  const body = el('div', { class: 'xp-window-body' },
    el('div', { class: 'dp' }, tabs, content, buttons));

  win = runtime.wm.open({
    id: 'display-props',
    appId: 'display-props',
    title: '显示 属性',
    icon: 'displayProperties',
    w: 460,
    h: 470,
    minW: 420,
    minH: 400,
    resizable: false,
    maximizable: false,
    body,
    onClose: () => { win = null; },
  });

  paintPreview();
  paintThemePreview();
  paintMini();
  paintTab();
  return win;
}
