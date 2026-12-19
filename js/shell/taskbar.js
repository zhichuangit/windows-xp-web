// 任务栏：开始按钮、快速启动、窗口任务按钮、通知区域（音量/网络/时钟）。
import { el, bus } from './dom.js';
import { iconImg } from './icons.js';
import { showMenu } from './menu.js';
import { dialog } from './dialog.js';
import { runtime } from './runtime.js';

const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export class Taskbar {
  constructor({ onStart, onShowDesktop, onOpenApp }) {
    this.root = document.getElementById('taskbar');
    this.onStart = onStart;
    this.onOpenApp = onOpenApp;
    this.buttons = new Map();

    this.startBtn = el('button', { class: 'start-button', title: '单击这里开始' },
      el('span', { class: 'flag' }), el('span', { class: 'word', text: '开始' }));
    // 开始按钮上的四色视窗旗：手画成波浪四边形，比四块方块更接近 XP Luna 的旗子
    this.startBtn.querySelector('.flag').innerHTML =
      '<svg viewBox="0 0 20 20" aria-hidden="true">'
      + '<path fill="#f35325" d="M1.2 3.4C4 2.2 6.2 2.5 9.4 3.7V9.1C6.2 8.2 4 8 1.2 9.1Z"/>'
      + '<path fill="#7fba00" d="M10.6 3.9C13.4 5 15.7 5.2 18.9 4.3V9.6C15.7 10.5 13.4 10.4 10.6 9.3Z"/>'
      + '<path fill="#00a4ef" d="M1.2 10.6C4 9.5 6.2 9.7 9.4 10.9V17C6.2 15.8 4 15.6 1.2 16.8Z"/>'
      + '<path fill="#ffb900" d="M10.6 11.1C13.4 12.2 15.7 12.4 18.9 11.5V17.2C15.7 18.1 13.4 18 10.6 16.8Z"/>'
      + '</svg>';
    this.startBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleStart();
    });
    this.root.append(this.startBtn);

    this.quick = el('div', { class: 'quick-launch' });
    this.quick.append(this.quickButton('ie', '启动 Internet Explorer', () => this.onOpenApp?.('ie')));
    this.quick.append(this.quickButton('desktop', '显示桌面', () => onShowDesktop?.()));
    this.root.append(this.quick);

    this.tasks = el('div', { class: 'task-buttons' });
    this.root.append(this.tasks);

    this.tray = el('div', { class: 'tray' });
    this.root.append(this.tray);
    // 程序自己的托盘图标（千千静听、QQ 等）排在系统图标（音量/网络）左边
    this.trayIcons = el('div', { class: 'tray-icons' });
    this.tray.append(this.trayIcons);

    const volumeNow = () => Number(localStorage.getItem('xp-volume') ?? '68');
    const applyVolume = (v) => {
      const next = Math.max(0, Math.min(100, Math.round(v)));
      if (next > 0) localStorage.setItem('xp-volume-prev', String(next));
      localStorage.setItem('xp-volume', String(next));
      this.volumeBtn.title = `音量：${next}%${next === 0 ? '（静音）' : ''}`;
      this.volumeBtn.style.opacity = next === 0 ? '.55' : '';
    };
    this.volumeBtn = el('button', {
      class: 'tray-btn tray-volume',
      title: `音量：${volumeNow()}%`,
      onclick: () => this.onOpenApp?.('volctrl'),
    }, iconImg('volume', 16));
    this.volumeBtn.style.opacity = volumeNow() === 0 ? '.55' : '';
    this.volumeBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const cur = volumeNow();
      const muted = cur === 0;
      showMenu(e.clientX, e.clientY, [
        { label: '打开音量控制(O)', bold: true, onClick: () => this.onOpenApp?.('volctrl') },
        { label: '调整音频属性(A)...', onClick: () => dialog({
          title: '声音和音频设备 属性',
          message: `音量\n\n设备音量：${cur}%${muted ? '（已静音）' : ''}\n设备：SoundMAX Integrated Digital Audio\n\n将音量图标放入任务栏：已勾选`,
          icon: 'volume',
          buttons: [{ label: '确定', value: true, primary: true }],
        }) },
        { separator: true },
        {
          label: '静音(M)',
          checked: muted,
          onClick: () => {
            if (muted) applyVolume(Number(localStorage.getItem('xp-volume-prev') ?? '68') || 68);
            else applyVolume(0);
          },
        },
      ]);
    });
    this.tray.append(this.volumeBtn);

    const showNetStatus = () => dialog({
      title: '本地连接 状态',
      message: '常规\n状态：已连接上\n持续时间：02:14:38\n速度：100.0 Mbps\n\n活动\n发送：8,204 字节　接收：184,442 字节',
      icon: 'network',
      buttons: [{ label: '确定', value: true, primary: true }, { label: '属性(P)', value: 'props' }],
    }).then((v) => { if (v === 'props') this.onOpenApp?.('netconnections'); });
    this.networkBtn = el('button', {
      class: 'tray-btn tray-network',
      title: '本地连接：已连接，速度 100.0 Mbps',
      onclick: showNetStatus,
    }, iconImg('network', 16));
    this.networkBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      showMenu(e.clientX, e.clientY, [
        { label: '状态(S)', bold: true, onClick: showNetStatus },
        {
          label: '修复(P)',
          onClick: () => dialog({
            title: '修复本地连接',
            message: 'Windows 正在修复本地连接...\n\n已清除 DNS 缓存，已重新获取 IP 地址。\n本地连接已恢复连接。',
            icon: 'network',
            buttons: [{ label: '确定', value: true, primary: true }],
          }),
        },
        { separator: true },
        { label: '打开网络连接(O)', onClick: () => this.onOpenApp?.('netconnections') },
      ]);
    });
    this.tray.append(this.networkBtn);

    this.clock = el('div', { class: 'clock', title: '' });
    this.tray.append(this.clock);
    this.clock.addEventListener('dblclick', () => this.onOpenApp?.('datetime'));
    this.clock.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      showMenu(e.clientX, e.clientY, [
        { label: '调整日期/时间(A)', bold: true, onClick: () => this.onOpenApp?.('datetime') },
      ]);
    });

    // 任务栏空白处右键：XP 的层叠/平铺窗口、显示桌面、任务管理器、属性
    this.root.addEventListener('contextmenu', (e) => {
      if (e.target.closest('.task-button, .start-button, .quick-launch, .tray')) return;
      e.preventDefault();
      this.openTaskbarMenu(e.clientX, e.clientY);
    });

    this.tick();
    setInterval(() => this.tick(), 10000);

    bus.on('window:open', (win) => this.addButton(win));
    bus.on('window:close', (win) => this.removeButton(win));
    bus.on('window:focus', (win) => this.syncActive(win));
    bus.on('window:title', (win) => this.syncTitle(win));
    bus.on('window:state', (win) => this.syncState(win));
  }

  // 给正在运行的程序挂一个托盘图标（通知区域左侧那排）：单击/双击回调 + 右键菜单由程序自己给。
  // 返回句柄，程序退出时调 remove()，换标题调 setTitle()。
  addTrayIcon({ id = '', icon = 'ttplayer', title = '', className = '', onClick, onDblClick, menu } = {}) {
    const btn = el('button', {
      class: `tray-btn app-tray${id ? ` tray-${id}` : ''}${className ? ` ${className}` : ''}`,
      title,
    }, iconImg(icon, 16));
    btn.addEventListener('click', (e) => { e.stopPropagation(); onClick?.(e); });
    btn.addEventListener('dblclick', (e) => { e.stopPropagation(); if (onDblClick) onDblClick(e); });
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const items = typeof menu === 'function' ? menu() : menu;
      if (items && items.length) showMenu(e.clientX, e.clientY, items);
    });
    this.trayIcons.append(btn);
    return {
      el: btn,
      setTitle: (text) => { btn.title = text; },
      setIcon: (name) => {
        const img = btn.querySelector('img');
        if (img) img.src = iconImg(name, 16).src;
      },
      remove: () => btn.remove(),
    };
  }

  // 任务栏右键菜单。层叠/平铺只摆「任务栏上有按钮」的窗口，播放器的附属子窗口不参与。
  openTaskbarMenu(x, y) {
    const wins = runtime.wm ? runtime.wm.windows.filter((w) => w.spec.taskbar !== false && w.wm.windows.includes(w)) : [];
    const visible = wins.filter((w) => w.state !== 'min');
    const many = wins.length >= 2;
    showMenu(x, y, [
      { label: '层叠窗口(D)', disabled: !many, onClick: () => this.arrange('cascade') },
      { label: '横向平铺窗口(E)', disabled: !many, onClick: () => this.arrange('h') },
      { label: '纵向平铺窗口(I)', disabled: !many, onClick: () => this.arrange('v') },
      { separator: true },
      { label: '显示桌面(S)', disabled: !visible.length, onClick: () => this.onShowDesktop?.() },
      { separator: true },
      { label: '任务管理器(K)', bold: true, onClick: () => this.onOpenApp?.('taskmgr') },
      { separator: true },
      { label: '属性(R)', onClick: () => this.onOpenApp?.('taskbarprops') },
    ]);
  }

  arrange(mode) {
    const wm = runtime.wm;
    if (!wm) return;
    const wins = wm.windows.filter((w) => w.spec.taskbar !== false);
    if (wins.length < 2) return;
    const area = wm.workArea();
    for (const w of wins) {
      if (w.state === 'min') w.restore();
      if (w.state === 'max') w.toggleMax();
    }
    if (mode === 'cascade') {
      const n = wins.length;
      const bw = Math.min(760, Math.max(320, Math.round(area.w * 0.58)));
      const bh = Math.min(520, Math.max(220, Math.round(area.h * 0.68)));
      const step = Math.max(16, Math.min(26, Math.floor((Math.min(area.w - bw, area.h - bh) - 20) / Math.max(1, n - 1)) || 26));
      const x0 = Math.max(4, Math.round((area.w - bw - step * (n - 1)) / 2));
      const y0 = Math.max(4, Math.round((area.h - bh - step * (n - 1)) / 2));
      wins.forEach((w, i) => w.setBounds({ x: x0 + i * step, y: y0 + i * step, w: bw, h: bh }));
    } else if (mode === 'h') {
      // 横向平铺：一条一条横着摞起来，每扇窗都占满宽度
      const gap = 0;
      const bh = Math.max(80, Math.floor((area.h - gap * (wins.length - 1)) / wins.length));
      wins.forEach((w, i) => w.setBounds({ x: 0, y: i * (bh + gap), w: area.w, h: bh }));
    } else if (mode === 'v') {
      // 纵向平铺：并排竖列，每扇窗都占满高度
      const bw = Math.max(120, Math.floor(area.w / wins.length));
      wins.forEach((w, i) => w.setBounds({ x: i * bw, y: 0, w: bw, h: area.h }));
    }
    wins[wins.length - 1].focus();
  }

  quickButton(icon, title, onClick) {
    const btn = el('button', { title }, iconImg(icon, 16));
    btn.addEventListener('click', onClick);
    return btn;
  }

  toggleStart() {
    const open = !this.startBtn.classList.contains('open');
    this.startBtn.classList.toggle('open', open);
    this.onStart?.(open);
  }

  closeStart() {
    this.startBtn.classList.remove('open');
  }

  addButton(win) {
    // 附属子窗口（如播放器的歌词秀/播放列表/均衡器）不单独占任务栏按钮
    if (win.spec.taskbar === false) return;
    const btn = el('button', { class: 'task-button', title: win.spec.title },
      iconImg(win.spec.icon || 'myComputer', 16), el('span', { text: win.spec.title }));
    btn.addEventListener('click', () => {
      if (win.state !== 'min' && win.wm.active === win) win.minimize();
      else win.restore();
    });
    btn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showMenu(e.clientX, e.clientY, [
        { label: '还原', disabled: win.state !== 'min', onClick: () => win.restore() },
        { label: '移动', disabled: true },
        { label: '大小', disabled: true },
        { label: '最小化', disabled: !win.minimizable, onClick: () => win.minimize() },
        { label: '最大化', disabled: !win.maximizable || win.state === 'max', onClick: () => win.toggleMax() },
        { separator: true },
        { label: '关闭', disabled: !win.closable, bold: true, onClick: () => win.close() },
      ]);
    });
    this.buttons.set(win, btn);
    this.tasks.append(btn);
    this.syncActive(win.wm.active);
  }

  removeButton(win) {
    this.buttons.get(win)?.remove();
    this.buttons.delete(win);
  }

  syncTitle(win) {
    const btn = this.buttons.get(win);
    if (!btn) return;
    btn.querySelector('img').src = iconImg(win.spec.icon || 'myComputer', 16).src;
    btn.querySelector('span').textContent = win.spec.title;
    btn.title = win.spec.title;
  }

  syncActive(active) {
    for (const [win, btn] of this.buttons) {
      btn.classList.toggle('active', win === active && win.state !== 'min');
    }
  }

  syncState(win) {
    this.syncActive(win.wm.active);
    const btn = this.buttons.get(win);
    if (!btn) return;
    btn.classList.toggle('active', win.state !== 'min' && win.wm.active === win);
  }

  tick() {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    this.clock.textContent = `${hh}:${mm}`;
    this.clock.title = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${WEEK[d.getDay()]}`;
  }
}
