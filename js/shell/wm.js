// 窗口管理器：拖动、八向缩放、最小化/最大化/还原、Z 序、任务栏联动。
import { el, bus, clamp } from './dom.js';
import { iconURL } from './icons.js';
import { showMenu } from './menu.js';

let seq = 0;
// 窗口开合渐显渐隐时长；与 xp.css 中 .xp-opening / .closing 的过渡保持一致。
const WIN_OPEN_MS = 300;
const WIN_CLOSE_MS = 280;

export class Win {
  constructor(wm, spec) {
    this.wm = wm;
    this.id = spec.id || `win-${++seq}`;
    this.appId = spec.appId || spec.id || `app-${seq}`;
    this.spec = spec;
    this.state = 'normal';        // normal | max | min
    this.restoreBounds = null;
    this.minW = spec.minW || 200;
    this.minH = spec.minH || 120;
    this.resizable = spec.resizable !== false;
    this.maximizable = spec.maximizable !== false;
    this.minimizable = spec.minimizable !== false;
    this.closable = spec.closable !== false;
    this.onResize = spec.onResize;
    this.onActivate = spec.onActivate;
    this.onClose = spec.onClose;
    // 无边框窗口：没有标题栏、没有边框、没有缩放热区，内容自己就是整个世界。
    // 千千静听的皮肤本身就是窗口，用它。
    this.frameless = !!spec.frameless;
    if (this.frameless) {
      this.resizable = false;
      this.maximizable = false;
    }

    this.el = el('section', {
      class: `xp-window${spec.dialog ? ' dialog' : ''}${this.frameless ? ' frameless' : ''}`,
      dataset: { state: 'normal' },
      tabindex: '-1',
    });
    this.titleIcon = el('img', { class: 'xp-titlebar-icon', src: iconURL(spec.icon || 'myComputer', 16), alt: '' });
    this.titleText = el('div', { class: 'xp-titlebar-title', text: spec.title || '窗口' });
    this.buttons = el('div', { class: 'xp-titlebar-buttons' });
    this.titlebar = el('div', { class: 'xp-titlebar' }, this.titleIcon, this.titleText, this.buttons);

    if (this.minimizable) {
      this.btnMin = el('button', { class: 'cap cap-min', title: '最小化', onclick: (e) => { e.stopPropagation(); this.minimize(); } }, el('i'));
      this.buttons.append(this.btnMin);
    }
    if (this.maximizable) {
      this.btnMax = el('button', { class: 'cap cap-max', title: '最大化', onclick: (e) => { e.stopPropagation(); this.toggleMax(); } }, el('i'));
      this.buttons.append(this.btnMax);
    }
    if (this.closable) {
      this.btnClose = el('button', { class: 'cap cap-close', title: '关闭', onclick: (e) => { e.stopPropagation(); this.close(); } }, el('i'));
      this.buttons.append(this.btnClose);
    }

    this.client = el('div', { class: 'xp-window-client' });
    this.body = el('div', { class: 'xp-window-body' });
    this.client.append(this.body);
    if (spec.statusbar) {
      this.statusEl = el('div', { class: 'xp-statusbar' });
      this.client.append(this.statusEl);
      this.setStatus(spec.statusbar);
    }
    if (this.frameless) this.el.append(this.client);
    else this.el.append(this.titlebar, this.client);

    if (this.resizable) {
      for (const dir of ['n', 's', 'w', 'e', 'ne', 'nw', 'se', 'sw']) {
        const handle = el('div', { class: `rz rz-${dir}`, dataset: { dir } });
        handle.addEventListener('pointerdown', (e) => this.startResize(e, dir));
        this.el.append(handle);
      }
    }

    this.body.append(spec.body || el('div'));

    const w = Math.max(this.minW, spec.w || 480);
    const h = Math.max(this.minH, spec.h || 320);
    const x = spec.x != null ? spec.x : Math.round((wm.layer.clientWidth - w) / 2 + (this.wm.cascade % 8) * 22);
    const y = spec.y != null ? spec.y : Math.round((wm.layer.clientHeight - h) / 2 + (this.wm.cascade % 8) * 20 - 40);
    this.wm.cascade++;
    this.el.style.width = `${w}px`;
    this.el.style.height = `${h}px`;
    this.el.style.left = `${Math.max(-w + 80, x)}px`;
    this.el.style.top = `${Math.max(0, y)}px`;

    this.titlebar.addEventListener('pointerdown', (e) => this.startDrag(e));
    this.titlebar.addEventListener('dblclick', (e) => {
      if (e.target.closest('.cap')) return;
      if (this.maximizable) this.toggleMax();
    });
    this.el.addEventListener('pointerdown', () => this.focus(), true);

    if (spec.menubar) this.setMenubar(spec.menubar);

    wm.layer.append(this.el);
    wm.windows.push(this);
    // 打开时渐显：结束后移除类名，避免从任务栏还原窗口时重播动画。
    this.el.classList.add('xp-opening');
    this._openTimer = setTimeout(() => this.el.classList.remove('xp-opening'), WIN_OPEN_MS + 60);
    this.el.addEventListener('animationend', () => {
      clearTimeout(this._openTimer);
      this.el.classList.remove('xp-opening');
    }, { once: true });
    this.focus();
    bus.emit('window:open', this);
  }

  // -------------------------------------------------------------- 外观
  setTitle(title) {
    if (this.titleText) this.titleText.textContent = title;
    this.el.title = title;
    this.spec.title = title;
    bus.emit('window:title', this);
  }

  setIcon(name) {
    if (this.titleIcon) this.titleIcon.src = iconURL(name, 16);
    this.spec.icon = name;
    bus.emit('window:title', this);
  }

  setStatus(parts) {
    if (!this.statusEl) return;
    this.statusEl.replaceChildren();
    for (const part of parts) {
      this.statusEl.append(el('span', { class: part.grow ? 'grow' : '', text: part.text ?? part }));
    }
  }

  setMenubar(entries) {
    if (this.menubar) this.menubar.remove();
    this.menubar = el('div', { class: 'xp-menubar' });
    for (const entry of entries) {
      const btn = el('button', { text: entry.label });
      if (entry.items) {
        btn.addEventListener('click', () => {
          const rect = btn.getBoundingClientRect();
          showMenu(rect.left, rect.bottom, typeof entry.items === 'function' ? entry.items() : entry.items);
          btn.classList.add('open');
          setTimeout(() => btn.classList.remove('open'), 600);
        });
      } else if (entry.onClick) {
        btn.addEventListener('click', entry.onClick);
      }
      this.menubar.append(btn);
    }
    this.client.prepend(this.menubar);
  }

  // -------------------------------------------------------------- 状态
  focus() {
    this.wm.focus(this);
  }

  minimize() {
    if (!this.minimizable || this.state === 'min') return;
    this.prevState = this.state;
    this.state = 'min';
    this.el.dataset.state = 'min';
    if (this.wm.active === this) this.wm.blurAll();
    bus.emit('window:state', this);
  }

  restore() {
    if (this.state === 'min') {
      this.state = this.prevState === 'max' ? 'max' : 'normal';
      this.el.dataset.state = this.state;
      this.applyBounds();
    }
    this.focus();
    bus.emit('window:state', this);
  }

  toggleMax() {
    if (!this.maximizable) return;
    if (this.state === 'max') {
      this.state = 'normal';
      this.el.dataset.state = 'normal';
      this.applyBounds();
    } else {
      if (this.state === 'normal') {
        this.restoreBounds = {
          x: this.el.offsetLeft, y: this.el.offsetTop,
          w: this.el.offsetWidth, h: this.el.offsetHeight,
        };
      }
      this.state = 'max';
      this.el.dataset.state = 'max';
      this.applyBounds();
    }
    this.focus();
    bus.emit('window:state', this);
    this.onResize?.();
  }

  applyBounds() {
    const area = this.wm.workArea();
    if (this.state === 'max') {
      this.el.style.left = '0px';
      this.el.style.top = '0px';
      this.el.style.width = `${area.w}px`;
      this.el.style.height = `${area.h}px`;
    } else if (this.restoreBounds) {
      this.el.style.left = `${this.restoreBounds.x}px`;
      this.el.style.top = `${this.restoreBounds.y}px`;
      this.el.style.width = `${this.restoreBounds.w}px`;
      this.el.style.height = `${this.restoreBounds.h}px`;
    }
  }

  setBounds({ x, y, w, h }) {
    if (this.state === 'max') {
      // 最大化时位置和尺寸由 workArea 决定，只同步还原尺寸，避免把窗口从满屏拽小。
      if (this.restoreBounds) {
        if (w != null) this.restoreBounds.w = Math.max(this.minW, w);
        if (h != null) this.restoreBounds.h = Math.max(this.minH, h);
      }
      this.onResize?.();
      return;
    }
    if (x != null) this.el.style.left = `${x}px`;
    if (y != null) this.el.style.top = `${y}px`;
    if (w != null) this.el.style.width = `${Math.max(this.minW, w)}px`;
    if (h != null) this.el.style.height = `${Math.max(this.minH, h)}px`;
    this.onResize?.();
  }

  get bounds() {
    return { x: this.el.offsetLeft, y: this.el.offsetTop, w: this.el.offsetWidth, h: this.el.offsetHeight };
  }

  // 从桌面会话存档恢复窗口：位置/尺寸、最大化/最小化。
  applySession(snap) {
    if (!snap) return;
    const b = snap.bounds;
    if (b && Number.isFinite(b.x) && Number.isFinite(b.y) && b.w > 0 && b.h > 0) {
      this.el.style.width = `${Math.max(this.minW, b.w)}px`;
      this.el.style.height = `${Math.max(this.minH, b.h)}px`;
      this.el.style.left = `${b.x}px`;
      this.el.style.top = `${b.y}px`;
    }
    if (snap.state === 'max' && this.maximizable) {
      this.restoreBounds = snap.restoreBounds || (b ? { ...b } : null);
      this.state = 'max';
      this.el.dataset.state = 'max';
      this.applyBounds();
    } else if (snap.state === 'min') {
      this.minimize();
    } else {
      this.state = 'normal';
      this.el.dataset.state = 'normal';
    }
    this.onResize?.();
    bus.emit('window:state', this);
  }

  close() {
    if (this._closing) return;
    if (this.closeGuard && this.closeGuard() === false) return;
    if (this.spec.onBeforeClose && this.spec.onBeforeClose(this) === false) return;
    this._closing = true;
    clearTimeout(this._openTimer);
    // 先移除打开动画类，再触发渐隐过渡。
    this.el.classList.remove('xp-opening');
    // 强制一次样式计算，确保从当前透明/缩放状态开始过渡。
    void this.el.offsetWidth;
    this.el.classList.add('closing');
    const finish = () => {
      if (this._closed) return;
      this._closed = true;
      this.el.remove();
      this.wm.windows = this.wm.windows.filter((w) => w !== this);
      if (this.wm.active === this) this.wm.blurAll();
      this.onClose?.();
      bus.emit('window:close', this);
    };
    this.el.addEventListener('transitionend', (e) => {
      if (e.target === this.el && e.propertyName === 'opacity') finish();
    });
    setTimeout(finish, WIN_CLOSE_MS + 60);
    bus.emit('window:closing', this);
  }

  // -------------------------------------------------------------- 拖动 / 缩放
  startDrag(e) {
    if (e.button !== 0) return;
    if (e.target.closest('.cap')) return;
    if (this.state === 'max') return;
    const start = { x: e.clientX, y: e.clientY, left: this.el.offsetLeft, top: this.el.offsetTop };
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const area = this.wm.workArea();
      const nx = start.left + ev.clientX - start.x;
      const ny = start.top + ev.clientY - start.y;
      this.el.style.left = `${clamp(nx, -this.el.offsetWidth + 80, area.w - 60)}px`;
      this.el.style.top = `${clamp(ny, 0, area.h - 30)}px`;
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      bus.emit('window:bounds', this);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  startResize(e, dir) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const start = { x: e.clientX, y: e.clientY, ...this.bounds };
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let frame = 0;
    let last = start;
    const move = (ev) => {
      const dx = ev.clientX - start.x;
      const dy = ev.clientY - start.y;
      let { x, y, w, h } = start;
      if (dir.includes('e')) w = Math.max(this.minW, start.w + dx);
      if (dir.includes('s')) h = Math.max(this.minH, start.h + dy);
      if (dir.includes('w')) { w = Math.max(this.minW, start.w - dx); x = start.x + (start.w - w); }
      if (dir.includes('n')) { h = Math.max(this.minH, start.h - dy); y = start.y + (start.h - h); }
      last = { x, y, w, h };
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          this.setBounds(last);
        });
      }
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      this.onResize?.();
      bus.emit('window:bounds', this);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }
}

export class WindowManager {
  constructor(layerEl) {
    this.layer = layerEl;
    this.windows = [];
    this.z = 100;
    this.cascade = 0;
    this.active = null;
    window.addEventListener('resize', () => {
      for (const win of this.windows) if (win.state === 'max') win.applyBounds();
    });
  }

  workArea() {
    return { w: this.layer.clientWidth, h: this.layer.clientHeight };
  }

  open(spec) {
    const win = new Win(this, spec);
    return win;
  }

  find(predicate) { return this.windows.find(predicate) || null; }

  findByApp(appId) { return this.windows.find((w) => w.appId === appId) || null; }

  focus(win) {
    if (this.active === win) {
      win.el.style.zIndex = String(++this.z);
      return;
    }
    const prev = this.active;
    this.active = win;
    win.el.style.zIndex = String(++this.z);
    for (const w of this.windows) w.el.classList.toggle('inactive', w !== win);
    win.el.classList.remove('inactive');
    if (win.state === 'min') win.restore();
    bus.emit('window:focus', win);
    if (prev && prev !== win) prev.onActivate?.(false);
    win.onActivate?.(true);
  }

  blurAll() {
    this.active = null;
    for (const w of this.windows) w.el.classList.add('inactive');
    bus.emit('window:focus', null);
  }
}
