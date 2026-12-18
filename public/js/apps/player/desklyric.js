// 桌面歌词（desklrc_bar）——按皮肤 XML 的 <desklrc_bar> 一节还原。
//
// 千千静听的桌面歌词 = 一条浮在桌面上的歌词 + 一条小工具条，工具条本身是皮肤里
// 的一整张位图（188~300px 宽、18~67px 高），按钮是 13 个独立小贴图：
//   icon / play / pause / prev / next / list / settings / kalaok / lines
//   / lock / ontop / return / close
// 每套皮肤的坐标都不一样，所以这里全部走 skin.el(layout, tag) + skin.mapRect，
// 不写死任何像素；皮肤没做这条 bar 的（143 套里 118 套没有）用皮肤配色画一条兜底工具条。
import { clamp, spriteFrame } from './model.js';
import { lyricProgress } from './lyrics.js';

const FONT_MIN = 14;
const FONT_MAX = 56;
const BAR_GAP = 8;
const PAD_X = 16;
const FALLBACK_BAR_H = 26;
// 没有 <desklrc_bar> 时兜底工具条上的按钮顺序（和皮肤里那 13 个键同序，只是省掉了 settings）
const FALLBACK_KEYS = ['play', 'prev', 'next', 'lines', 'lock', 'close'];

function rgba(c, a = 1) {
  if (!c) return `rgba(0,0,0,${a})`;
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}

function mix(a, b, t) {
  return [
    Math.round(a[0] * (1 - t) + b[0] * t),
    Math.round(a[1] * (1 - t) + b[1] * t),
    Math.round(a[2] * (1 - t) + b[2] * t),
  ];
}

// 清单里的颜色是 [a,r,g,b]
function colorOf(c, fallback) {
  if (!c) return fallback;
  return [c[1] ?? 0, c[2] ?? 0, c[3] ?? 0];
}

// 桌面上没有底板，亮度太低的字等于消失：按感知亮度朝白色提亮
function readable(rgb) {
  const lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  if (lum >= 140) return rgb;
  const t = Math.min(1, (140 - lum) / 140 + 0.35);
  return mix(rgb, [255, 255, 255], t);
}

export class DeskLyric {
  constructor(engine) {
    this.engine = engine;
    const s = engine.settings || {};
    this.font = clamp(Number(s.deskLyricFont) || 28, FONT_MIN, FONT_MAX);
    this.linesMode = s.deskLyricLines === 2 ? 2 : 1;
    this.karaoke = s.deskLyricKaraoke !== false;
    this.locked = !!s.deskLyricLock;
    this.onTop = s.deskLyricOnTop !== false;
    this.box = s.deskLyricBox && Number.isFinite(s.deskLyricBox.x) ? { ...s.deskLyricBox } : null;
    // 有存档位置就等于是「用户拖过」：否则下一次 persist 会把位置抹成 null
    this.dragged = !!this.box;
    this.skin = null;
    this.layoutInfo = null;
    this.buttons = [];
    this.hoverTag = null;
    this.pressedTag = null;
    this.drag = null;
    this.menu = null;
    this.disposers = [];
    this.lastDraw = 0;
    this.visible = false;
    this.baseSize = { w: 320, h: 100 };
  }

  // ------------------------------------------------------------ 挂载 / 卸载
  mount() {
    const host = document.getElementById('desktop-lyric') || (() => {
      const node = document.createElement('div');
      node.id = 'desktop-lyric';
      document.body.append(node);
      return node;
    })();
    host.className = 'desktop-lyric';
    host.textContent = '';
    this.host = host;
    host.tabIndex = -1;

    const canvas = document.createElement('canvas');
    canvas.className = 'desk-lyric-canvas';
    host.append(canvas);
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');

    const listen = (target, type, handler, options) => {
      target.addEventListener(type, handler, options);
      this.disposers.push(() => target.removeEventListener(type, handler, options));
    };
    listen(canvas, 'pointerdown', (e) => this.onPointerDown(e));
    listen(canvas, 'pointermove', (e) => this.onPointerMove(e));
    listen(window, 'pointerup', (e) => this.onPointerUp(e));
    listen(canvas, 'pointerleave', () => { this.hoverTag = null; this.hoverBar = false; this.requestDraw(true); });
    listen(canvas, 'pointerenter', () => { this.hoverBar = true; this.requestDraw(true); });
    listen(canvas, 'wheel', (e) => this.onWheel(e), { passive: false });
    listen(canvas, 'contextmenu', (e) => this.onContextMenu(e));
    // 视口变化要重新算宽（文字最大宽度跟视口走）再夹位置，只夹位置会在缩小窗口时溢出
    listen(window, 'resize', () => { if (this.visible) this.measure(); });
    // 锁定状态下指针穿透，从播放器那边解锁
    canvas.style.pointerEvents = '';
    this.visible = true;
    if (this.skin) this.measure();
    return this;
  }

  dispose() {
    this.closeMenu();
    for (const off of this.disposers.splice(0)) {
      try { off(); } catch { /* ignore */ }
    }
    if (this.canvas) this.canvas.remove();
    this.canvas = null;
    this.ctx = null;
    if (this.host) {
      this.host.className = 'desktop-lyric hidden';
      this.host.textContent = '';
    }
    this.visible = false;
  }

  setSkin(skin) {
    this.skin = skin;
    const layout = skin && skin.layout('desklrc');
    this.barLayout = layout || null;
    // 工具条按皮肤原生尺寸画；只有条比视口还宽时才整体缩
    this.barScale = 1;
    if (layout && layout.width > 0) {
      const maxW = Math.max(200, window.innerWidth - 24);
      if (layout.width > maxW) this.barScale = maxW / layout.width;
    }
    if (this.visible) this.measure();
  }

  // ------------------------------------------------------------ 几何
  currentTexts() {
    const engine = this.engine;
    const lines = engine.lyricLines || [];
    const index = engine.lyricIndex;
    const cur = index >= 0 && lines[index] ? lines[index] : null;
    // 没有歌词时退回曲名（getTitle 带「windows-xp-web - 」前缀，桌面歌词上不要这串）
    const title = cur && cur.text ? cur.text : String(engine.getTitle() || '').replace(/^windows-xp-web\s*[-－—]\s*/, '');
    const next = this.linesMode === 2 && index + 1 < lines.length ? lines[index + 1].text : '';
    // LRC 里的 [翻译] 优先占第二行；没有译文时第二行才用「下一句」
    const trans = cur && cur.translation ? cur.translation : '';
    return { lines, index, cur, title: title || '', next: next || '', trans, sub: trans || next || '' };
  }

  measure() {
    if (!this.ctx) return;
    const layout = this.barLayout;
    const barW = layout ? Math.round(layout.width * this.barScale) : 0;
    const barH = layout ? Math.round(layout.height * this.barScale) : FALLBACK_BAR_H;
    const { title, sub } = this.currentTexts();

    this.ctx.font = `${this.font}px "Microsoft YaHei", "SimHei", sans-serif`;
    const wTitle = this.ctx.measureText(title).width;
    this.ctx.font = `${Math.round(this.font * 0.78)}px "Microsoft YaHei", "SimHei", sans-serif`;
    const wSub = this.ctx.measureText(sub).width;
    // 窄视口下 max 可能小于 min，先兜出合法的上限，避免 clamp 参数倒挂
    const maxTextW = Math.max(160, window.innerWidth - 40);
    const textW = clamp(Math.ceil(Math.max(wTitle, wSub)) + PAD_X * 2, Math.min(220, maxTextW), maxTextW);

    const lineH = Math.round(this.font * 1.34);
    // 第二行有两种来源（译文 / 下一句）。只要这首歌可能有第二行，就把高度先留出来，
    // 否则每到有译文的那一句窗口就往下长一截，看着一直在跳。
    const subLineH = Math.round(this.font * 0.78 * 1.34) + 6;
    const reserveSub = this.linesMode === 2 || (this.engine.lyricLines || []).some((l) => l.translation);
    const textH = reserveSub ? lineH + subLineH : lineH;
    const w = Math.max(textW, barW, Math.min(220, maxTextW));
    const h = textH + BAR_GAP + barH;
    // 尺寸变化时保持「水平居中 + 底边不动」，否则改字号/切单双行时整块浮层会跳一下
    const prev = { w: this.baseSize.w, h: this.baseSize.h, box: this.box ? { ...this.box } : null };
    this.baseSize = { w, h };

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.host.style.width = `${w}px`;
    this.host.style.height = `${h}px`;
    if (prev.box && this.dragged) {
      this.box = { x: prev.box.x + (prev.w - w) / 2, y: prev.box.y + (prev.h - h) };
    }
    this.applyBox();
    this.buildButtons();
    this.requestDraw(true);
  }

  // 桌面可用区域：任务栏以上。以前按 window.innerHeight 夹位置，开到最大字号时
  // 底部会压住任务栏 22px（实测 1280 宽 × 676 高视口）。
  workArea() {
    const tb = document.getElementById('taskbar');
    const rect = tb ? tb.getBoundingClientRect() : null;
    const bottom = rect && rect.height > 0 ? Math.round(rect.top) : window.innerHeight;
    return { w: window.innerWidth, bottom };
  }

  applyBox() {
    if (!this.host || !this.baseSize) return;
    const { w, h } = this.baseSize;
    const area = this.workArea();
    const maxX = Math.max(8, area.w - w - 8);
    const maxY = Math.max(8, area.bottom - h - 8);
    let box = this.box;
    if (!box) {
      // 默认贴在任务栏上方居中（和千千静听第一次开桌面歌词的位置一致）
      box = { x: Math.round((area.w - w) / 2), y: Math.round(area.bottom - h - 56) };
      this.dragged = false;
    } else if (!this.dragged) {
      // 没拖过的浮层在字号/行数变化后应当继续居中贴底，而不是钉住旧的左上角
      box = { x: Math.round((area.w - w) / 2), y: maxY };
    }
    box.x = clamp(Math.round(box.x), 8, maxX);
    box.y = clamp(Math.round(box.y), 8, maxY);
    this.box = box;
    this.host.style.left = `${box.x}px`;
    this.host.style.top = `${box.y}px`;
    this.host.style.transform = 'none';
    this.host.style.zIndex = this.onTop ? '990' : '8';
  }

  buildButtons() {
    const layout = this.barLayout;
    this.buttons = [];
    if (!this.host) return;
    const barH = layout ? layout.height * this.barScale : FALLBACK_BAR_H;
    const y0 = this.baseSize.h - barH;
    const barW = layout ? layout.width * this.barScale : this.baseSize.w;
    const x0 = Math.round((this.baseSize.w - barW) / 2);

    if (layout) {
      for (const [tag, element] of Object.entries(layout.elements)) {
        if (!element.rect || !element.rect.width || !element.rect.height) continue;
        // 千千静听用「坐标搬到屏幕外」表示这个控件不要显示（Remembrance 的 icon 是
        // -500,-500、Spastel TT 是 -1024,-1024）。照画会得到一块看不见但能点到/能拖动的热区。
        if (element.rect.right <= 0 || element.rect.bottom <= 0) continue;
        const image = this.skin.image(element.attrs.image || element.attrs.icon);
        const bx = x0 + element.rect.left * this.barScale;
        const by = y0 + element.rect.top * this.barScale;
        const bw = element.rect.width * this.barScale;
        const bh = element.rect.height * this.barScale;
        this.buttons.push({ tag: tag.toLowerCase(), x: bx, y: by, w: bw, h: bh, image, element });
      }
      return;
    }
    // 兜底工具条：没有 <desklrc_bar> 的皮肤
    const size = 20;
    const gap = 6;
    const total = FALLBACK_KEYS.length * size + (FALLBACK_KEYS.length - 1) * gap;
    let x = Math.round((this.baseSize.w - total) / 2);
    const y = y0 + Math.round((barH - size) / 2);
    for (const tag of FALLBACK_KEYS) {
      this.buttons.push({ tag, x, y, w: size, h: size, fallback: true });
      x += size + gap;
    }
  }

  // ------------------------------------------------------------ 绘制
  requestDraw(force = false) {
    if (!this.visible) return;
    const now = performance.now();
    if (!force && now - this.lastDraw < 32) return;
    this.lastDraw = now;
    this.render();
  }

  update() {
    if (!this.visible) return;
    this.requestDraw(false);
  }

  render() {
    const ctx = this.ctx;
    if (!ctx || !this.skin) return;
    const dpr = this.dpr || 1;
    const { w, h } = this.baseSize;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = this.skin.colors.lyric || {};
    const palette = this.skin.palette || {};
    const plateRgb = colorOf(colors.bg, colorOf(palette.titleBg, [10, 20, 36]));
    // 桌面歌词浮在壁纸/任何窗口上，深色皮肤给的「正文色」直接画会看不见，
    // 亮度不足时朝纯白提亮（这是桌面歌词和歌词窗最大的差别）。
    const textRgb = readable(colorOf(colors.text, [226, 240, 255]));
    const hlRgb = readable(colorOf(colors.highlight, colorOf(palette.accent, [120, 200, 255])));
    const face = colors.face || 'Microsoft YaHei';

    this.drawTextBlock(w, { colors, textRgb, hlRgb, plateRgb, face });
    this.drawBar(w, h, { plateRgb, hlRgb, colors });
    if (this.menu) this.drawMenuAnchor();
  }

  drawTextBlock(w, { textRgb, hlRgb, plateRgb, face }) {
    const ctx = this.ctx;
    const engine = this.engine;
    const { lines, index, cur, title, sub } = this.currentTexts();
    const font = this.font;
    const lineH = Math.round(font * 1.34);
    const baseY = Math.round(lineH * 0.78);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.82)';
    ctx.shadowBlur = Math.max(3, Math.round(font * 0.16));
    ctx.shadowOffsetY = 1;

    // 当前行：未唱部分=正文色朝底板混，已唱部分=高亮色；卡拉OK 关掉时整行都用高亮色
    let drawFont = font;
    ctx.font = `${drawFont}px ${face.includes(',') ? face : `"${face}", "Microsoft YaHei", sans-serif`}`;
    let textW = ctx.measureText(title).width;
    const maxW = w - PAD_X * 2;
    while (drawFont > FONT_MIN * 0.7 && textW > maxW) {
      drawFont -= 1;
      ctx.font = `${drawFont}px ${face.includes(',') ? face : `"${face}", "Microsoft YaHei", sans-serif`}`;
      textW = ctx.measureText(title).width;
    }
    const cx = w / 2;
    if (this.karaoke && index >= 0 && cur && textW <= maxW) {
      const time = engine.audio.position + (engine.lyricOffset || 0);
      const progress = lyricProgress(lines, index, time);
      // 未唱部分用歌词窗的正文色（保证在浅色壁纸上也看得清），
      // 已唱部分按 progress 从左往右盖高亮色——这就是千千静听的逐字上色。
      ctx.fillStyle = rgba(textRgb, 0.95);
      ctx.fillText(title, cx, baseY);
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - textW / 2, baseY - lineH, textW * progress, lineH * 2);
      ctx.clip();
      ctx.fillStyle = rgba(hlRgb, 1);
      ctx.fillText(title, cx, baseY);
      ctx.restore();
    } else {
      // 长句放不下时走马灯：按行开始时间偏移，保证能读完整句
      ctx.fillStyle = rgba(index >= 0 ? hlRgb : textRgb, 0.96);
      if (textW > maxW) {
        const elapsed = cur ? Math.max(0, engine.audio.position + (engine.lyricOffset || 0) - cur.time) : engine.clock;
        const span = textW + 60;
        const off = (elapsed * 46) % span;
        ctx.save();
        ctx.beginPath();
        ctx.rect(PAD_X, 0, maxW, lineH * 1.3);
        ctx.clip();
        ctx.textAlign = 'left';
        ctx.fillText(title, PAD_X - off, baseY);
        ctx.restore();
      } else {
        ctx.fillText(title, cx, baseY);
      }
    }

    if (sub) {
      const subPx = Math.round(font * 0.78);
      ctx.font = `${subPx}px ${face.includes(',') ? face : `"${face}", "Microsoft YaHei", sans-serif`}`;
      // 第二行（译文/下一句）要比主行暗一档，不然两行抢注意力
      ctx.fillStyle = rgba(textRgb, 0.66);
      ctx.textAlign = 'center';
      ctx.fillText(this.clip(sub, w - PAD_X * 2), cx, baseY + lineH * 0.92);
    }
    ctx.restore();
  }

  clip(text, maxWidth) {
    const ctx = this.ctx;
    if (ctx.measureText(text).width <= maxWidth) return text;
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(text.slice(0, mid) + '…').width <= maxWidth) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? text.slice(0, lo) + '…' : '…';
  }

  drawBar(w, h, { plateRgb, hlRgb, colors }) {
    const ctx = this.ctx;
    const layout = this.barLayout;
    const barH = layout ? Math.round(layout.height * this.barScale) : FALLBACK_BAR_H;
    const barW = layout ? Math.round(layout.width * this.barScale) : Math.min(w, 260);
    const y = h - barH;
    const x = Math.round((w - barW) / 2);
    const alpha = this.locked ? 0.55 : (this.hoverBar || this.drag ? 1 : 0.82);

    ctx.save();
    ctx.globalAlpha = alpha;
    if (layout && this.skin.image(layout.background)) {
      const bg = this.skin.image(layout.background);
      ctx.drawImage(bg.img, x, y, barW, barH);
    } else {
      // 兜底工具条：用皮肤配色画一条圆角长条
      ctx.fillStyle = rgba(plateRgb, 0.86);
      this.roundRect(x, y, barW, barH, Math.min(8, barH / 2));
      ctx.fill();
      ctx.strokeStyle = rgba(hlRgb, 0.45);
      ctx.lineWidth = 1;
      this.roundRect(x + 0.5, y + 0.5, barW - 1, barH - 1, Math.min(8, barH / 2));
      ctx.stroke();
    }

    for (const btn of this.buttons) {
      // 皮肤把 play/pause 两态放在了同一个 rect 上（例如 Let's Seven 都是 29,8,43,22），
      // 两张都画会互相盖住，只剩后画的那张。按当前播放状态只画其中一张。
      if (!this.buttonVisible(btn.tag)) continue;
      const on = this.isOn(btn.tag);
      const pressed = this.pressedTag === btn.tag;
      const hover = this.hoverTag === btn.tag;
      if (btn.image) {
        const frame = spriteFrame(btn.image, pressed ? 2 : (on ? 3 : (hover ? 1 : 0)));
        // 四态条只有 4 帧时按下态就是第 2 帧；没有四态的图直接用整张
        ctx.drawImage(btn.image.img, frame.sx, frame.sy, frame.sw, frame.sh, btn.x, btn.y, btn.w, btn.h);
      } else {
        this.drawFallbackGlyph(btn, { on, hover, pressed, hlRgb, colors });
      }
    }
    ctx.restore();
  }

  drawFallbackGlyph(btn, { on, hover, pressed, hlRgb, colors }) {
    const ctx = this.ctx;
    const cx = btn.x + btn.w / 2;
    const cy = btn.y + btn.h / 2;
    ctx.save();
    if (hover || pressed) {
      ctx.fillStyle = pressed ? rgba(hlRgb, 0.42) : rgba(hlRgb, 0.22);
      this.roundRect(btn.x, btn.y, btn.w, btn.h, 4);
      ctx.fill();
    }
    const ink = on ? rgba(hlRgb, 1) : 'rgba(236,244,255,0.86)';
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineWidth = 1.6;
    const s = btn.w / 2;
    if (btn.tag === 'play' || btn.tag === 'pause') {
      if (this.engine.state.playing && !this.engine.audio.paused) {
        ctx.fillRect(cx - 4, cy - 5, 3, 10);
        ctx.fillRect(cx + 1, cy - 5, 3, 10);
      } else {
        ctx.beginPath();
        ctx.moveTo(cx - 4, cy - 6);
        ctx.lineTo(cx + 5, cy);
        ctx.lineTo(cx - 4, cy + 6);
        ctx.closePath();
        ctx.fill();
      }
    } else if (btn.tag === 'prev' || btn.tag === 'next') {
      const dir = btn.tag === 'prev' ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + dir * 4, cy - 5);
      ctx.lineTo(cx + dir * 4, cy + 5);
      ctx.lineTo(cx - dir * 4, cy);
      ctx.closePath();
      ctx.fill();
    } else if (btn.tag === 'lines') {
      ctx.font = `600 ${Math.round(s * 0.72)}px "Microsoft YaHei", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(this.linesMode), cx, cy + 0.5);
    } else if (btn.tag === 'lock') {
      ctx.strokeRect(cx - 3.5, cy - 1, 7, 5.5);
      ctx.beginPath();
      ctx.arc(cx, cy - 1.5, 2.6, Math.PI, 0);
      ctx.stroke();
    } else if (btn.tag === 'close') {
      ctx.beginPath();
      ctx.moveTo(cx - 4, cy - 4);
      ctx.lineTo(cx + 4, cy + 4);
      ctx.moveTo(cx + 4, cy - 4);
      ctx.lineTo(cx - 4, cy + 4);
      ctx.stroke();
    } else if (btn.tag === 'ontop') {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 5);
      ctx.lineTo(cx + 4, cy);
      ctx.lineTo(cx + 1.4, cy);
      ctx.lineTo(cx + 1.4, cy + 5);
      ctx.lineTo(cx - 1.4, cy + 5);
      ctx.lineTo(cx - 1.4, cy);
      ctx.lineTo(cx - 4, cy);
      ctx.closePath();
      ctx.fill();
    } else if (btn.tag === 'settings') {
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 1.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (btn.tag === 'icon') {
      // 皮肤里这一格是 TTPlayer.ico，服务端不转 ICO，这里用一枚音符顶上
      ctx.beginPath();
      ctx.arc(cx - 1.5, cy + 2.5, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx + 0.6, cy + 2.5);
      ctx.lineTo(cx + 0.6, cy - 4);
      ctx.lineTo(cx + 4, cy - 5);
      ctx.lineTo(cx + 4, cy - 1.6);
      ctx.stroke();
    }
    ctx.restore();
  }

  isOn(tag) {
    const engine = this.engine;
    if (tag === 'lock') return this.locked;
    if (tag === 'ontop') return this.onTop;
    if (tag === 'kalaok') return this.karaoke;
    if (tag === 'lines') return this.linesMode === 2;
    if (tag === 'play' || tag === 'pause') return this.isPlaying();
    return false;
  }

  isPlaying() {
    return !!(this.engine.state.playing && !this.engine.audio.paused);
  }

  // play / pause 是同一格的两态贴图，同一时刻只有一张可见
  buttonVisible(tag) {
    if (tag === 'play') return !this.isPlaying();
    if (tag === 'pause') return this.isPlaying();
    return true;
  }

  roundRect(x, y, w, h, r) {
    const ctx = this.ctx;
    const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  // ------------------------------------------------------------ 交互
  localPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  hitButton(x, y) {
    for (let i = this.buttons.length - 1; i >= 0; i--) {
      const b = this.buttons[i];
      if (!this.buttonVisible(b.tag)) continue;
      // 小图标的点击热区统一外扩 2px，不然 10px 的图标很难点中
      if (x >= b.x - 2 && x <= b.x + b.w + 2 && y >= b.y - 2 && y <= b.y + b.h + 2) return b;
    }
    return null;
  }

  onPointerDown(e) {
    if (e.button !== 0) return;
    const p = this.localPoint(e);
    const btn = this.hitButton(p.x, p.y);
    if (btn) {
      this.pressedTag = btn.tag;
      this.requestDraw(true);
      return;
    }
    if (this.locked) return;
    // 记下「指针 - 盒子」的偏移，之后每次移动都用绝对坐标算，避免累加误差
    this.drag = { ox: e.clientX - this.box.x, oy: e.clientY - this.box.y };
    // 合成事件（自动化测试）里没有真实 pointer，捕获会抛 NotFoundError
    try { this.canvas.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    this.host.classList.add('is-dragging');
  }

  onPointerMove(e) {
    const p = this.localPoint(e);
    if (this.drag) {
      this.applyBoxTo(e.clientX - this.drag.ox, e.clientY - this.drag.oy);
      this.requestDraw(true);
      return;
    }
    const btn = this.hitButton(p.x, p.y);
    const tag = btn ? btn.tag : null;
    const barH = this.barLayout ? this.barLayout.height * this.barScale : FALLBACK_BAR_H;
    const overBar = p.y >= this.baseSize.h - barH;
    if (tag !== this.hoverTag || overBar !== this.hoverBar) {
      this.hoverTag = tag;
      this.hoverBar = overBar;
      this.requestDraw(true);
    }
    this.canvas.style.cursor = tag ? 'pointer' : (this.locked ? 'default' : 'move');
  }

  applyBoxTo(x, y) {
    const { w, h } = this.baseSize;
    const area = this.workArea();
    this.box = {
      x: clamp(Math.round(x), 8, Math.max(8, area.w - w - 8)),
      y: clamp(Math.round(y), 8, Math.max(8, area.bottom - h - 8)),
    };
    this.host.style.left = `${this.box.x}px`;
    this.host.style.top = `${this.box.y}px`;
  }

  onPointerUp(e) {
    if (!this.pressedTag) {
      if (this.drag) {
        this.drag = null;
        this.dragged = true;
        this.host.classList.remove('is-dragging');
        this.persist();
        this.requestDraw(true);
      }
      return;
    }
    const tag = this.pressedTag;
    this.pressedTag = null;
    const p = this.localPoint(e);
    const btn = this.hitButton(p.x, p.y);
    this.requestDraw(true);
    if (!btn || btn.tag !== tag) return;
    this.activate(tag);
  }

  activate(tag) {
    const engine = this.engine;
    switch (tag) {
      case 'play':
      case 'pause': engine.toggle(); break;
      case 'prev': engine.prevTrack(); break;
      case 'next': engine.nextTrack(); break;
      case 'list': engine.runAction('togglelist'); break;
      case 'kalaok': this.karaoke = !this.karaoke; this.persist(); break;
      case 'lines': this.linesMode = this.linesMode === 2 ? 1 : 2; this.measure(); this.persist(); break;
      case 'lock':
        this.locked = !this.locked;
        engine.showToast(this.locked ? '桌面歌词已锁定（在播放器菜单里解锁）' : '桌面歌词已解锁');
        this.persist();
        break;
      case 'ontop': this.onTop = !this.onTop; this.applyBox(); this.persist(); break;
      case 'settings': this.openMenu(); break;
      case 'return':
      case 'close':
        engine.toggleDeskLyric(false);
        break;
      default: break;
    }
    this.requestDraw(true);
  }

  onWheel(e) {
    // 滚轮改字号：这是桌面歌词最常用的操作（千千静听里也是这个手势）
    e.preventDefault();
    const next = clamp(this.font + (e.deltaY > 0 ? -2 : 2), FONT_MIN, FONT_MAX);
    if (next === this.font) return;
    this.font = next;
    this.measure();
    this.persist();
  }

  onContextMenu(e) {
    e.preventDefault();
    this.openMenu();
  }

  // ------------------------------------------------------------ 设置菜单
  openMenu() {
    this.closeMenu();
    const engine = this.engine;
    const colors = (this.skin && this.skin.colors.lyric) || {};
    const palette = (this.skin && this.skin.palette) || {};
    const bg = rgba(colorOf(colors.bg, colorOf(palette.titleBg, [12, 22, 38])), 0.96);
    const fg = rgba(colorOf(colors.text, [232, 244, 255]), 1);
    const accent = rgba(colorOf(colors.highlight, colorOf(palette.accent, [130, 200, 255])), 1);

    const menu = document.createElement('div');
    menu.className = 'desk-lyric-menu';
    menu.style.background = bg;
    menu.style.color = fg;
    menu.style.borderColor = accent;

    const items = [
      { label: `字号 ${this.font}px（滚轮可调）`, disabled: true },
      { label: '字号 +2', run: () => { this.font = clamp(this.font + 2, FONT_MIN, FONT_MAX); this.measure(); } },
      { label: '字号 -2', run: () => { this.font = clamp(this.font - 2, FONT_MIN, FONT_MAX); this.measure(); } },
      { sep: true },
      { label: this.linesMode === 2 ? '切成单行' : '切成双行', run: () => { this.linesMode = this.linesMode === 2 ? 1 : 2; this.measure(); } },
      { label: this.karaoke ? '关闭卡拉OK' : '开启卡拉OK', run: () => { this.karaoke = !this.karaoke; } },
      { label: this.locked ? '解锁（可拖动）' : '锁定位置', run: () => { this.locked = !this.locked; } },
      { label: this.onTop ? '取消置顶' : '总在最前', run: () => { this.onTop = !this.onTop; this.applyBox(); } },
      { sep: true },
      { label: '位置回到底部居中', run: () => { this.dragged = false; this.box = null; this.measure(); } },
      { label: '回到播放器', run: () => { engine.toggleDeskLyric(false); } },
      { label: '关闭桌面歌词', run: () => { engine.toggleDeskLyric(false); } },
    ];
    for (const item of items) {
      if (item.sep) {
        const line = document.createElement('div');
        line.className = 'desk-lyric-menu-sep';
        line.style.background = accent;
        menu.append(line);
        continue;
      }
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'desk-lyric-menu-row';
      row.textContent = item.label;
      if (item.disabled) row.classList.add('is-disabled');
      row.addEventListener('click', () => {
        item.run?.();
        this.closeMenu();
        this.persist();
        this.requestDraw(true);
      });
      row.addEventListener('mouseenter', () => { row.style.background = accent; row.style.color = '#08121f'; });
      row.addEventListener('mouseleave', () => { row.style.background = 'transparent'; row.style.color = fg; });
      menu.append(row);
    }
    this.host.append(menu);
    this.menu = menu;
    // 菜单默认贴在歌词上方右对齐；歌词被拖到屏幕顶边时菜单会跑到屏幕外，这里夹回来
    const mr = menu.getBoundingClientRect();
    const hostRect = this.host.getBoundingClientRect();
    if (mr.top < 4) {
      menu.style.bottom = 'auto';
      menu.style.top = `${Math.round(hostRect.height + 4)}px`;
    }
    if (mr.left < 4) {
      menu.style.right = 'auto';
      menu.style.left = '0px';
    } else if (mr.right > window.innerWidth - 4) {
      menu.style.right = '0px';
      menu.style.left = 'auto';
    }
    // 点歌词本体/桌面任何地方都该收起菜单（以前漏了 canvas，点歌词菜单还挂着）
    this.menuOutside = (ev) => {
      if (!this.menu) return;
      if (this.menu.contains(ev.target)) return;
      this.closeMenu();
    };
    this.menuKeys = (ev) => {
      if (ev.key === 'Escape') { ev.stopPropagation(); this.closeMenu(); }
    };
    setTimeout(() => {
      if (!this.menu) return;
      document.addEventListener('pointerdown', this.menuOutside, true);
      document.addEventListener('keydown', this.menuKeys, true);
    }, 0);
  }

  closeMenu() {
    if (this.menuOutside) {
      document.removeEventListener('pointerdown', this.menuOutside, true);
      this.menuOutside = null;
    }
    if (this.menuKeys) {
      document.removeEventListener('keydown', this.menuKeys, true);
      this.menuKeys = null;
    }
    if (this.menu) this.menu.remove();
    this.menu = null;
  }

  drawMenuAnchor() { /* 菜单是 DOM，锚点无需额外绘制 */ }

  persist() {
    this.engine.settings.deskLyricFont = this.font;
    this.engine.settings.deskLyricLines = this.linesMode;
    this.engine.settings.deskLyricKaraoke = this.karaoke;
    this.engine.settings.deskLyricLock = this.locked;
    this.engine.settings.deskLyricOnTop = this.onTop;
    // 只有用户真的拖过才记位置：否则换字号/换皮后应该继续贴底居中
    this.engine.settings.deskLyricBox = this.dragged ? { ...this.box } : null;
    this.engine.persistSoon();
  }
}
