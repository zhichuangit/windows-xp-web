// 任务栏：开始按钮、快速启动、窗口任务按钮、通知区域（音量/网络/时钟）。
import { el, bus } from './dom.js';
import { iconImg } from './icons.js';
import { showMenu } from './menu.js';
import { dialog } from './dialog.js';

const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export class Taskbar {
  constructor({ onStart, onShowDesktop, onOpenApp }) {
    this.root = document.getElementById('taskbar');
    this.onStart = onStart;
    this.onOpenApp = onOpenApp;
    this.buttons = new Map();

    this.startBtn = el('button', { class: 'start-button', title: '单击这里开始' },
      el('span', { class: 'flag' }), el('span', { class: 'word', text: '开始' }));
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
    this.volumeBtn = el('button', {
      class: 'tray-btn tray-volume',
      title: `音量：${localStorage.getItem('xp-volume') ?? 68}%`,
      onclick: () => this.onOpenApp?.('volctrl'),
      ondblclick: () => {
        // 双击静音/取消静音，和真 XP 一样
        const cur = Number(localStorage.getItem('xp-volume') ?? '68');
        const next = cur > 0 ? 0 : 68;
        localStorage.setItem('xp-volume', String(next));
        this.volumeBtn.title = `音量：${next}%${next === 0 ? '（静音）' : ''}`;
        this.volumeBtn.style.opacity = next === 0 ? '.55' : '';
      },
    }, iconImg('volume', 16));
    this.tray.append(this.volumeBtn);
    this.tray.append(el('button', {
      class: 'tray-btn',
      title: '本地连接：已连接，速度 100.0 Mbps',
      onclick: () => dialog({
        title: '本地连接 状态',
        message: '常规\n状态：已连接上\n持续时间：02:14:38\n速度：100.0 Mbps\n\n活动\n发送：8,204 字节　接收：184,442 字节',
        icon: 'network',
        buttons: [{ label: '确定', value: true, primary: true }, { label: '属性(P)', value: 'props' }],
      }).then((v) => { if (v === 'props') this.onOpenApp?.('netconnections'); }),
    }, iconImg('network', 16)));
    this.clock = el('div', { class: 'clock', title: '' });
    this.tray.append(this.clock);
    this.clock.addEventListener('dblclick', () => this.onOpenApp?.('datetime'));

    this.tick();
    setInterval(() => this.tick(), 10000);

    bus.on('window:open', (win) => this.addButton(win));
    bus.on('window:close', (win) => this.removeButton(win));
    bus.on('window:focus', (win) => this.syncActive(win));
    bus.on('window:title', (win) => this.syncTitle(win));
    bus.on('window:state', (win) => this.syncState(win));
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
