// 皮肤渲染：所有图元都从皮肤清单算出来，画在同一个 canvas 里。
import { frameCount, spriteFrame, sliderFrame, rgba, clamp } from './model.js';
import { lyricIndexAt, lyricProgress } from './lyrics.js';

const TOOLBAR_BOUNDS = [0, 0.1504, 0.2966, 0.4364, 0.5636, 0.7182, 0.8686, 1];
// 皮肤播放列表工具栏上烘焙的图标顺序是固定的一套（抽 _Blue Dawn / Let's Seven / TTP Classic
// 等皮肤的工具条位图确认过）：＋ 添加、－ 删除、列表、排序、查找、编辑、模式。
// 以前这里写成 add/remove/sort/clear/shuffle/import/mute，点第 4 个「排序」会落到 clear，
// 一下把整个播放列表清空——属于会丢数据的错配。
const TOOLBAR_ACTIONS = ['add', 'remove', 'list', 'sort', 'find', 'edit', 'mode'];

// 皮肤 XML 里的字体名未必带 CJK，兜一个能显示中文的家族。
const fontStack = (face) => {
  const name = face && String(face).trim() ? String(face).trim().replace(/"/g, '') : 'Microsoft YaHei';
  return `"${name}", "Microsoft YaHei", "SimSun", sans-serif`;
};

const probe = document.createElement('canvas');
probe.width = 1;
probe.height = 1;
const probeCtx = probe.getContext('2d', { willReadFrequently: true });
const colorCache = new Map();

// 程序图标兜底：很多皮肤（68 套）的 <icon> 只写了位置、没写贴图，或 XML 里的扩展名/大小写和包内文件对不上。
// 这些槽位不能手画一个绿色音符——用客户端真正的 TTPlayer 图标（从 TTPlayer.exe 抠出来的原图）顶上。
const appIconProbe = new Image();
let appIconReady = false;
appIconProbe.onload = () => { appIconReady = true; };
appIconProbe.src = 'icons/xp/48/ttplayer.png';

// 任意 CSS 颜色 → [r,g,b]（皮肤 XML 里 #rrggbb / 命名色 / rgb() 都能吃）
function rgbOf(color) {
  // 皮肤清单里的颜色统一是 [a, r, g, b]（Skin.xml 的 color_* 带 alpha，解析器就是按这个口径存的，
  // model.js 的 rgba() 也按这个口径读）。以前这里把数组原样返回，于是 alpha 被当成红色：
  // 歌词正文的 #0080C0 画成粉紫、当前行的高亮 #00FF00 画成紫红，和列表、桌面歌词对不上。
  if (Array.isArray(color)) {
    return color.length >= 4
      ? [Number(color[1]) || 0, Number(color[2]) || 0, Number(color[3]) || 0]
      : [Number(color[0]) || 0, Number(color[1]) || 0, Number(color[2]) || 0];
  }
  if (colorCache.has(color)) return colorCache.get(color);
  probeCtx.clearRect(0, 0, 1, 1);
  probeCtx.fillStyle = '#fff';
  probeCtx.fillStyle = color;
  probeCtx.fillRect(0, 0, 1, 1);
  const d = probeCtx.getImageData(0, 0, 1, 1).data;
  const out = [d[0], d[1], d[2]];
  colorCache.set(color, out);
  return out;
}

const lumaOf = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const mixColor = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

// 皮肤声明的字色落到同亮度的底板上会糊成一片：保持色相，把亮度翻过去。
// 规则照抄客户端 ContrastOn：亮度差 < 88 就提亮/压暗，还不够就黑白兜底。
function inkOn(color, plate) {
  const c = rgbOf(color);
  if (!plate) return c;
  const lt = lumaOf(c);
  const lb = lumaOf(plate);
  if (Math.abs(lt - lb) >= 88) return c;
  let adj = lb < 120 ? mixColor(c, [255, 255, 255], 0.62) : mixColor(c, [0, 0, 0], 0.62);
  if (Math.abs(lumaOf(adj) - lb) < 60) adj = lb < 120 ? [245, 248, 252] : [18, 24, 32];
  return adj;
}

// 任何形式（#rrggbb、[a,r,g,b]、[r,g,b]）都收口到 rgb()，省得每个调用点自己记口径
const cssRgb = (c) => {
  const v = rgbOf(c);
  return `rgb(${Math.round(v[0])},${Math.round(v[1])},${Math.round(v[2])})`;
};

// 横向跑马灯：两端各停一下，然后折返（客户端 MarqueeOffset 的简化版）。
function marqueeOffset(textW, viewW, clock, dwell = 0.3, speed = 30, phase = 0) {
  const span = textW - viewW + 6;
  if (span <= 0) return 0;
  const one = span / speed;
  const cycle = 2 * (one + dwell);
  let t = (clock + phase) % cycle;
  if (t < 0) t += cycle;
  if (t < one) return t * speed;
  t -= one;
  if (t < dwell) return span;
  t -= dwell;
  if (t < one) return span - t * speed;
  return 0;
}

const BUTTON_STATES = {
  prev: 'normal', next: 'normal', stop: 'normal', open: 'normal',
  minimize: 'normal', minimode: 'normal', exit: 'normal', close: 'normal',
  ontop: 'toggle', desklrc: 'toggle', playlist: 'toggle', equalizer: 'toggle',
  lyric: 'toggle', browser: 'toggle', mute: 'toggle', set: 'normal',
  enabled: 'toggle', reset: 'normal', profile: 'normal',
};

export class Renderer {
  constructor(canvas, app) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.app = app;
    this.hits = [];
    this.peaks = new Float32Array(96);
    this.stars = [];
    this.waveFrames = [];
    this.visCanvas = document.createElement('canvas');
    this.visCtx = this.visCanvas.getContext('2d');
    this.visKey = '';
    this.lastBars = new Float32Array(48);
  }

  render() {
    const app = this.app;
    const skin = app.skin;
    const ctx = this.ctx;
    this.hits = [];
    if (!skin) return;

    const view = app.view;
    const zoom = app.state.zoom || 1;
    const dpr = window.devicePixelRatio || 1;
    // 画布必须和 stage 等大：以前有 240×120 的下限，迷你条（25px 高）会得到一块
    // 比窗口高一倍的画布，多出来的部分溢出舞台、还把上一帧的像素留在外面。
    const cssW = Math.max(1, Math.round(view.w * zoom));
    const cssH = Math.max(1, Math.round(view.h * zoom));
    const pxW = Math.round(cssW * dpr);
    const pxH = Math.round(cssH * dpr);
    if (this.canvas.width !== pxW || this.canvas.height !== pxH) {
      this.canvas.width = pxW;
      this.canvas.height = pxH;
    }
    // style 只在尺寸真的变了才写：每帧写 width/height 会触发一次样式重算
    if (this.cssW !== cssW || this.cssH !== cssH) {
      this.cssW = cssW;
      this.cssH = cssH;
      this.canvas.style.width = cssW + 'px';
      this.canvas.style.height = cssH + 'px';
    }

    // 全画布清屏（含画布被缩放后 view 之外的部分）
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pxW, pxH);
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, -view.x0 * dpr * zoom, -view.y0 * dpr * zoom);
    ctx.imageSmoothingEnabled = false;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    const panels = app.panels;
    // 拆分成独立窗口后，每块画布只画自己那一块面板（only = main/lyric/playlist/eq）；
    // 没有 only 的老调用方（单窗模式）仍按老逻辑整幅场景都画。
    const only = this.only || '';
    if (only === 'browser') {
      if (app.state.showBrowser && panels.browser) this.drawBrowser(panels.browser);
      return;
    }
    if (only === 'lyric') {
      if (app.state.showLyric && panels.lyric) this.drawLyric(panels.lyric);
      return;
    }
    if (only === 'playlist') {
      if (app.state.showList && panels.playlist) this.drawPlaylist(panels.playlist);
      return;
    }
    if (only === 'eq') {
      if (app.state.showEq && panels.eq) this.drawEq(panels.eq);
      return;
    }
    if (only === 'main' || !only) {
      if (app.state.compact) {
        const mini = panels.mini;
        if (!mini) { this.app.hits = this.hits; return; }
        if (skin.layout('mini')) this.drawMini(mini);
        else this.drawPlayer(mini);
        // 迷你条也要把热区交回去，否则点击仍命中收起前那套按钮，迷你模式里点不动
        this.app.hits = this.hits;
        return;
      }
      this.drawPlayer(panels.player);
      if (only === 'main') { this.app.hits = this.hits; return; }
    }
    if (app.state.showList && panels.playlist) this.drawPlaylist(panels.playlist);
    if (app.state.showEq && panels.eq) this.drawEq(panels.eq);
    if (app.state.showLyric && panels.lyric) this.drawLyric(panels.lyric);
    this.app.hits = this.hits;
  }

  pushHit(hit) { this.hits.push(hit); }

  // ------------------------------------------------------------ 基础图元
  panelOf(key) {
    const layout = this.app.skin.layout(key);
    if (!layout) return null;
    return this.app.panels[key];
  }

  drawPanelBackground(layout, panel) {
    const ctx = this.ctx;
    const image = this.app.skin.image(layout.background);
    ctx.save();
    ctx.beginPath();
    ctx.rect(panel.x, panel.y, panel.w, panel.h);
    ctx.clip();
    if (image) {
      // 底板是"位图缩放"，必须开插值：关掉之后放大的皮肤底会满是锯齿，
      // 只有精灵图/LED 需要硬边（那里单独关）。
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      if (layout.resize) {
        this.drawNineSlice(image, panel, layout.resize, layout.width, layout.height, layout.tile);
      } else if (Math.abs(panel.w - image.w) < 0.6 && Math.abs(panel.h - image.h) < 0.6) {
        ctx.drawImage(image.img, panel.x, panel.y);
      } else {
        ctx.drawImage(image.img, panel.x, panel.y, panel.w, panel.h);
      }
      ctx.imageSmoothingEnabled = false;
    } else {
      ctx.fillStyle = rgba(this.app.skin.palette.titleBg);
      ctx.fillRect(panel.x, panel.y, panel.w, panel.h);
    }
    ctx.restore();
  }

  drawNineSlice(image, target, resize, sourceWidth, sourceHeight, tileMiddle) {
    const ctx = this.ctx;
    const left = clamp(resize.left, 0, sourceWidth);
    const right = clamp(sourceWidth - resize.right, 0, sourceWidth);
    const top = clamp(resize.top, 0, sourceHeight);
    const bottom = clamp(sourceHeight - resize.bottom, 0, sourceHeight);
    const leftW = clamp(left, 0, sourceWidth);
    const rightW = clamp(right, 0, sourceWidth - leftW);
    const topH = clamp(top, 0, sourceHeight);
    const bottomH = clamp(bottom, 0, sourceHeight - topH);

    const dstLeft = Math.min(left, target.w);
    const dstRight = Math.min(right, target.w);
    const dstTop = Math.min(top, target.h);
    const dstBottom = Math.min(bottom, target.h);
    const srcMidW = sourceWidth - left - right;
    const srcMidH = sourceHeight - top - bottom;
    const dstMidW = Math.max(0, target.w - dstLeft - dstRight);
    const dstMidH = Math.max(0, target.h - dstTop - dstBottom);

    const piece = (sx, sy, sw, sh, dx, dy, dw, dh) => {
      if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return;
      ctx.drawImage(image.img, sx, sy, sw, sh, dx, dy, dw, dh);
    };

    piece(0, 0, left, top, target.x, target.y, dstLeft, dstTop);
    piece(sourceWidth - right, 0, right, top, target.x + target.w - dstRight, target.y, dstRight, dstTop);
    piece(0, sourceHeight - bottom, left, bottom, target.x, target.y + target.h - dstBottom, dstLeft, dstBottom);
    piece(sourceWidth - right, sourceHeight - bottom, right, bottom,
      target.x + target.w - dstRight, target.y + target.h - dstBottom, dstRight, dstBottom);
    piece(left, 0, srcMidW, top, target.x + dstLeft, target.y, dstMidW, dstTop);
    piece(left, sourceHeight - bottom, srcMidW, bottom,
      target.x + dstLeft, target.y + target.h - dstBottom, dstMidW, dstBottom);
    piece(0, top, left, srcMidH, target.x, target.y + dstTop, dstLeft, dstMidH);
    piece(sourceWidth - right, top, right, srcMidH,
      target.x + target.w - dstRight, target.y + dstTop, dstRight, dstMidH);

    if (tileMiddle && srcMidW > 1 && srcMidH > 1 && dstMidW > 0.5 && dstMidH > 0.5) {
      // 平铺单元只用同一个缩放比：以前 tw 按宽、th 按宽（没按高算），
      // 竖向被拉长的底板会在纵向糊成一条条横纹。
      const scale = Math.min(target.w / sourceWidth, target.h / sourceHeight);
      const tw = Math.max(1, srcMidW * scale);
      const th = Math.max(1, srcMidH * scale);
      ctx.save();
      ctx.beginPath();
      ctx.rect(target.x + dstLeft, target.y + dstTop, dstMidW, dstMidH);
      ctx.clip();
      for (let y = target.y + dstTop; y < target.y + dstTop + dstMidH; y += th) {
        for (let x = target.x + dstLeft; x < target.x + dstLeft + dstMidW; x += tw) {
          piece(left, top, srcMidW, srcMidH, x, y, tw, th);
        }
      }
      ctx.restore();
    } else {
      piece(left, top, srcMidW, srcMidH, target.x + dstLeft, target.y + dstTop, dstMidW, dstMidH);
    }
  }

  drawPlate(name, rect, align = 'center', state = 0, sliceable = false) {
    const image = this.app.skin.image(name);
    if (!image || !rect) return;
    const ctx = this.ctx;
    const frames = sliceable ? frameCount(image) : 1;
    const fw = image.w / frames;
    const scale = Math.min(rect.w / fw, rect.h / image.h, 1.6);
    const dw = fw * scale;
    const dh = image.h * scale;
    let x = rect.x + (rect.w - dw) / 2;
    if (align === 'left') x = rect.x;
    else if (align === 'right') x = rect.x + rect.w - dw;
    const y = rect.y + (rect.h - dh) / 2;
    ctx.drawImage(image.img, clamp(state, 0, frames - 1) * fw, 0, fw, image.h,
      Math.round(x), Math.round(y), Math.round(dw), Math.round(dh));
  }

  // ------------------------------------------------------------ 按钮
  drawButton(layoutKey, layout, tag, panel, opts = {}) {
    const app = this.app;
    const skip = (why) => {
      if (app.debug) (app.btnSkips || (app.btnSkips = [])).push(`${tag}@${layoutKey}:${why}`);
      return false;
    };
    const element = app.skin.el(layout, tag);
    if (!element || !element.attrs.image) return skip('no-element');
    const image = app.skin.image(element.attrs.image);
    if (!image) return skip('no-image:' + element.attrs.image);
    const state = opts.state != null ? opts.state : this.buttonState(tag, opts.on);
    const frames = frameCount(image);
    const frameW = Math.floor(image.w / frames);
    const target = app.skin.buttonTarget(layoutKey, layout, tag, panel, state, { w: frameW, h: image.h });
    if (!target) return skip('no-target');
    const ctx = this.ctx;
    const frame = spriteFrame(image, state);
    if (!frame || frame.sw <= 0) return skip('no-frame');
    const dx = Math.round(target.x);
    const dy = Math.round(target.y);
    const dw = Math.round(target.w);
    const dh = Math.round(target.h);
    ctx.drawImage(image.img, frame.sx, frame.sy, frame.sw, frame.sh, dx, dy, dw, dh);
    const action = opts.action || app.actionForTag(tag);
    if (action) {
      this.pushHit({ kind: 'button', tag, action, x: target.x, y: target.y, w: target.w, h: target.h, panel: layoutKey });
    }
    return true;
  }

  buttonState(tag, onOverride) {
    const app = this.app;
    const behavior = BUTTON_STATES[tag] || 'normal';
    const pressed = app.pointer.pressedTag === tag;
    const hover = app.pointer.hoverTag === tag && !app.pointer.dragging;
    if (behavior === 'toggle') {
      const on = onOverride != null ? onOverride : app.isTagOn(tag);
      if (on) return 2;
      if (pressed) return 3;
      if (hover) return 1;
      return 0;
    }
    if (pressed) return 2;
    if (hover) return 1;
    return 0;
  }

  // ------------------------------------------------------------ 音乐窗外壳
  // 皮肤里的 browser_window 布局没填 layout.width/height，映射时用整窗贴图尺寸做源坐标。
  browserSrc(layout) {
    const bg = this.app.skin.image(layout.background);
    return {
      w: layout.width > 0 ? layout.width : (bg ? bg.w : 1) || 1,
      h: layout.height > 0 ? layout.height : (bg ? bg.h : 1) || 1,
    };
  }

  browserMap(layout, rect, panel) {
    const src = this.browserSrc(layout);
    const sx = panel.w / src.w;
    const sy = panel.h / src.h;
    return {
      x: panel.x + rect.left * sx,
      y: panel.y + rect.top * sy,
      w: rect.width * sx,
      h: rect.height * sy,
    };
  }

  drawBrowserSprite(layout, tag, panel, opts) {
    const app = this.app;
    const skin = app.skin;
    const el = skin.el(layout, tag);
    if (!el || !el.rect) return;
    const image = skin.image(el.attrs.image || el.attrs.ckbox_image);
    if (!image) return;
    const box = this.browserMap(layout, el.rect, panel);
    if (opts.square) {
      // 勾选框素材只有方块本身，按底条高度画在左边
      box.w = Math.min(box.w, box.h);
    }
    if (box.w <= 1 || box.h <= 1) return;
    const frames = frameCount(image);
    const frame = Math.max(0, Math.min(frames - 1, opts.state || 0));
    const ctx = this.ctx;
    let fw = image.w / frames;
    // 四帧横条（按钮/页签）按帧切；单帧贴图整张画
    if (frames > 1) {
      const sx = frame * fw;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image.img, sx, 0, fw, image.h, Math.round(box.x), Math.round(box.y), Math.round(box.w), Math.round(box.h));
    } else {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image.img, 0, 0, image.w, image.h, Math.round(box.x), Math.round(box.y), Math.round(box.w), Math.round(box.h));
    }
    ctx.imageSmoothingEnabled = false;
    if (opts.action) {
      this.pushHit({
        kind: 'button', tag, action: opts.action,
        x: box.x, y: box.y, w: Math.max(8, box.w), h: Math.max(8, box.h), panel: 'browser',
      });
    }
  }

  drawBrowser(panel) {
    const app = this.app;
    const skin = app.skin;
    const layout = skin.layout('browser');
    const ctx = this.ctx;
    this.pushHit({ kind: 'panel', panel: 'browser', x: panel.x, y: panel.y, w: panel.w, h: panel.h });

    const hover = (tag) => app.pointer.hoverTag === tag && !app.pointer.dragging;
    const pressed = (tag) => app.pointer.pressedTag === tag;
    const stateOf = (tag) => (pressed(tag) ? 2 : (hover(tag) ? 1 : 0));

    if (app.browserHasChrome() && layout) {
      this.drawPanelBackground(layout, panel);

      this.drawBrowserSprite(layout, 'backward', panel, { state: stateOf('backward'), action: 'browserback' });
      this.drawBrowserSprite(layout, 'forward', panel, { state: stateOf('forward'), action: 'browserforward' });
      this.drawBrowserSprite(layout, 'refresh', panel, { state: stateOf('refresh'), action: 'browserrefresh' });
      this.drawBrowserSprite(layout, 'close', panel, { state: stateOf('close'), action: 'hide' });

      // 顶行两个页签：音乐窗（介绍）/ 本地管理；激活态用素材第 3 帧
      const tab = app.state.browserTab === 1 ? 1 : 0;
      const tabState = (tag, active) => (active ? 2 : (hover(tag) ? 1 : 0));
      this.drawBrowserSprite(layout, 'minibtn', panel, { state: tabState('minibtn', tab === 0), action: 'browsertab0' });
      this.drawBrowserSprite(layout, 'downloadbtn', panel, { state: tabState('downloadbtn', tab === 1), action: 'browsertab1' });

      // 底条左侧：启动时自动显示（勾选框素材 + 文字）
      const st = skin.el(layout, 'startup');
      if (st && st.rect) {
        const box = this.browserMap(layout, st.rect, panel);
        const side = Math.min(box.h, box.w);
        const on = !!app.state.browserAutoStart;
        const hot = hover('startup') || pressed('startup');
        const img = skin.image(st.attrs.ckbox_image);
        let drew = false;
        if (img) {
          const frames = frameCount(img);
          const state = on ? (hot ? Math.min(3, frames - 1) : Math.min(2, frames - 1)) : (hot ? Math.min(1, frames - 1) : 0);
          const fw = img.w / frames;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img.img, state * fw, 0, fw, img.h, Math.round(box.x), Math.round(box.y), Math.round(side), Math.round(side));
          ctx.imageSmoothingEnabled = false;
          drew = true;
        }
        if (!drew) {
          ctx.save();
          ctx.strokeStyle = 'rgba(210,220,232,.8)';
          ctx.lineWidth = 1;
          ctx.strokeRect(Math.round(box.x) + 0.5, Math.round(box.y) + 0.5, Math.round(side) - 1, Math.round(side) - 1);
          if (on) {
            ctx.strokeStyle = '#2f7fc1';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(box.x + side * 0.22, box.y + side * 0.52);
            ctx.lineTo(box.x + side * 0.44, box.y + side * 0.74);
            ctx.lineTo(box.x + side * 0.8, box.y + side * 0.26);
            ctx.stroke();
          }
          ctx.restore();
        }
        const size = parseFloat(st.attrs.font_size) || 12;
        const color = st.attrs.color || '#e8eef5';
        this.drawCaptionFit('启动时自动显示', {
          x: box.x + side + 4, y: box.y - 1, w: Math.max(20, box.w - side - 2), h: side + 2,
        }, size, color, 'left', st.attrs.font);
        this.pushHit({ kind: 'button', tag: 'startup', action: 'browserautostart', x: box.x, y: box.y, w: box.w, h: Math.max(8, box.h), panel: 'browser' });
      }

      // 底条右侧：链接文字（无线上站点时点击回到音乐窗介绍页）
      const lk = skin.el(layout, 'linktxt');
      if (lk && lk.rect) {
        const box = this.browserMap(layout, lk.rect, panel);
        const text = '千音爱听音乐窗';
        const hot = hover('linktxt');
        const color = hot ? '#145abe' : (lk.attrs.color || '#5c7c9c');
        const size = parseFloat(lk.attrs.font_size) || 12;
        this.drawCaptionFit(text, { x: box.x - 2, y: box.y, w: box.w + 2, h: box.h }, size, color, 'right', lk.attrs.font);
        if (hot) {
          let px = Math.max(8, Math.min(Math.round(size) - 1, Math.round(box.h) + 1));
          ctx.save();
          ctx.font = `${px}px ${fontStack(lk.attrs.font)}`;
          while (px > 8 && ctx.measureText(text).width > box.w - 1) { px -= 1; ctx.font = `${px}px ${fontStack(lk.attrs.font)}`; }
          const tw = ctx.measureText(text).width;
          ctx.strokeStyle = color;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(Math.round(box.x + box.w - tw), Math.round(box.y + box.h - 2) + 0.5);
          ctx.lineTo(Math.round(box.x + box.w), Math.round(box.y + box.h - 2) + 0.5);
          ctx.stroke();
          ctx.restore();
        }
        this.pushHit({ kind: 'button', tag: 'linktxt', action: 'browserlink', x: box.x, y: box.y, w: Math.max(10, box.w), h: Math.max(8, box.h), panel: 'browser' });
      }
      return;
    }

    // 没有音乐窗皮肤的：内置深色圆角版式（560×440 或清单给出的 BrowserWnd 尺寸）
    const w = panel.w;
    const h = panel.h;
    ctx.save();
    ctx.fillStyle = '#16181d';
    ctx.strokeStyle = 'rgba(255,255,255,.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(panel.x + 0.5, panel.y + 0.5, w - 1, h - 1, 10);
    else ctx.rect(panel.x + 0.5, panel.y + 0.5, w - 1, h - 1);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    this.drawCaptionFit('音乐窗', { x: panel.x + 16, y: panel.y + 7, w: 100, h: 22 }, 15, '#f0f2f5', 'left', 'Microsoft YaHei UI');

    const closeBox = { x: panel.x + w - 28, y: panel.y + 8, w: 18, h: 18 };
    const closeHot = hover('close');
    if (closeHot) {
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,.14)';
      ctx.fillRect(closeBox.x, closeBox.y, closeBox.w, closeBox.h);
      ctx.restore();
    }
    ctx.save();
    ctx.strokeStyle = closeHot ? '#ffffff' : 'rgba(200,205,212,.9)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(closeBox.x + 4.5, closeBox.y + 4.5);
    ctx.lineTo(closeBox.x + closeBox.w - 4.5, closeBox.y + closeBox.h - 4.5);
    ctx.moveTo(closeBox.x + closeBox.w - 4.5, closeBox.y + 4.5);
    ctx.lineTo(closeBox.x + 4.5, closeBox.y + closeBox.h - 4.5);
    ctx.stroke();
    ctx.restore();
    this.pushHit({ kind: 'button', tag: 'close', action: 'hide', x: closeBox.x, y: closeBox.y, w: closeBox.w, h: closeBox.h, panel: 'browser' });
  }

  // ------------------------------------------------------------ 播放器
  drawPlayer(panel) {
    const app = this.app;
    const skin = app.skin;
    const layout = skin.layout('player');
    if (!layout) return;
    this.drawPanelBackground(layout, panel);
    this.pushHit({ kind: 'panel', panel: 'player', x: panel.x, y: panel.y, w: panel.w, h: panel.h });

    const scale = skin.panelScale(layout, panel);

    // 皮肤自带的程序图标位：优先用皮肤包里的贴图（XML 写错扩展名时按同名换扩展名再找），
    // 皮肤确实没带图标时用客户端真正的程序图标兜底。
    const iconEl = skin.el(layout, 'icon');
    if (iconEl && iconEl.rect) this.drawIconSlot(layout, panel, iconEl);

    // 少数皮肤的播放器上还挂着一条工具条（3 套），贴图照画，按钮不做命中——
    // 它对应的功能网页版没有（搜索/换肤那种），画个假按钮反而更误导。
    const toolbarEl = skin.el(layout, 'toolbar');
    if (toolbarEl && toolbarEl.rect && toolbarEl.attrs.image) {
      this.drawPlate(toolbarEl.attrs.image, skin.mapRect(layout, toolbarEl.rect, panel),
        toolbarEl.attrs.align || 'center');
    }
    // 皮肤自带的登录/VIP 位（2 套）：只画皮肤声明的贴图，不编造账号状态文字。
    for (const tag of ['login', 'vip_gray', 'vip_gold', 'vip_white']) {
      const el = skin.el(layout, tag);
      if (el && el.rect && el.attrs.image) {
        this.drawPlate(el.attrs.image, skin.mapRect(layout, el.rect, panel), el.attrs.align || 'center');
      }
    }

    const infoEl = skin.el(layout, 'info');
    if (infoEl && infoEl.rect) {
      const box = skin.mapRect(layout, infoEl.rect, panel);
      // 客户端：字号按面板比例缩放，且不许顶到信息板上下边框。
      let size = (infoEl.attrs.font_size ? parseFloat(infoEl.attrs.font_size) : 12) * scale;
      if (box.h > 4) size = Math.min(size, box.h - 3);
      size = Math.max(9.5, size);
      let px = Math.max(10, Math.round(size) + 1);
      if (box.h > 8) px = Math.min(px, Math.round(box.h) + 2);
      const plate = this.plateFor(infoEl, layout);
      const color = cssRgb(inkOn(infoEl.attrs.color || infoEl.attrs.clolor || '#e8f2ff', plate), 1);
      this.drawInfoCycle(box, px, color, infoEl.attrs.font, app.infoLines());
    }

    const ledEl = skin.el(layout, 'led');
    if (ledEl && ledEl.rect) {
      const box = skin.mapRect(layout, ledEl.rect, panel);
      const text = app.ledText();
      // led 的枚举色（2 套皮肤写了 color）是点阵图缺失时文字色。
      // fillStyle 只吃字符串，直接塞 [a,r,g,b] 会让这一行整句丢掉颜色（画成上一帧的色）。
      const ledColor = cssRgb(ledEl.attrs.color || skin.palette.accent);
      if (!this.drawLed(layout, ledEl, box, panel, text)) {
        const px = Math.max(9, 11 * scale);
        this.drawText(text, box, px, ledColor, ledEl.attrs.align || ledEl.attrs.algin || 'right', 'center');
      }
    }

    const visualEl = skin.el(layout, 'visual');
    if (visualEl && visualEl.rect) {
      const box = skin.mapRect(layout, visualEl.rect, panel);
      this.drawVisual(box);
    }

    // 状态行与「立体声」标签：字号逐像素收缩到框内，颜色按底板亮度修正。
    const stereoEl = skin.el(layout, 'stereo');
    if (stereoEl && stereoEl.rect) {
      const box = skin.mapRect(layout, stereoEl.rect, panel);
      const size = Math.max(9, (stereoEl.attrs.font_size ? parseFloat(stereoEl.attrs.font_size) : 11) * scale);
      const plate = this.plateFor(stereoEl, layout);
      const color = cssRgb(inkOn(stereoEl.attrs.color || stereoEl.attrs.color2 || '#cfe8ff', plate), 1);
      this.drawCaptionFit('立体声', box, size, color, stereoEl.attrs.align || 'right', stereoEl.attrs.font);
    }

    const statusEl = skin.el(layout, 'status');
    if (statusEl && statusEl.rect) {
      const box = skin.mapRect(layout, statusEl.rect, panel);
      const size = Math.max(9, (statusEl.attrs.font_size ? parseFloat(statusEl.attrs.font_size) : 11) * scale);
      const plate = this.plateFor(statusEl, layout);
      const color = cssRgb(inkOn(statusEl.attrs.color || statusEl.attrs.color2 || '#dfe9f5', plate), 1);
      const state = app.state.playing
        ? (app.audio.paused ? '状态： 暂停' : '状态： 播放')
        : '状态： 就绪';
      this.drawCaptionFit(state, box, size, color, statusEl.attrs.align || 'right', statusEl.attrs.font);
    }

    const duration = app.audio.duration;
    const ratio = duration > 0 ? clamp(app.audio.position / duration, 0, 1) : 0;
    if (skin.el(layout, 'progress')) {
      this.drawSlider('player', layout, 'progress', panel, ratio, { vertical: false });
    }
    const volumeEl = skin.el(layout, 'volume');
    if (volumeEl) {
      const vertical = volumeEl.rect.height > volumeEl.rect.width;
      this.drawSlider('player', layout, 'volume', panel, app.audio.volume / 100, { vertical });
    }

    // 按钮：先画控制键，再画标题栏键，最后画开关标签
    const playing = app.state.playing && !app.audio.paused;
    // 皮肤在 player_window 里另写了 play_mini / pause_mini（1 套），是给迷你形态用的：
    // 没有 mini_window 的皮肤靠缩放主窗口当迷你条，这时就该用这两个贴图。
    const miniPlay = app.state.compact && !skin.layout('mini');
    const playTag = playing ? (miniPlay ? 'pause_mini' : 'pause') : (miniPlay ? 'play_mini' : 'play');
    const playFallback = playing ? 'pause' : 'play';
    this.drawButton('player', layout, 'prev', panel);
    if (!this.drawButton('player', layout, playTag, panel, { action: 'toggle' }) && playTag !== playFallback) {
      this.drawButton('player', layout, playFallback, panel, { action: 'toggle' });
    }
    this.drawButton('player', layout, 'next', panel);
    this.drawButton('player', layout, 'stop', panel);
    const modeTag = app.modeIconTag(layout);
    if (modeTag) this.drawButton('player', layout, modeTag, panel, { action: 'mode', state: app.pointer.hoverTag === modeTag ? 1 : 0 });
    this.drawButton('player', layout, 'open', panel);
    this.drawButton('player', layout, 'browser', panel);
    this.drawButton('player', layout, 'playlist', panel, { on: app.state.showList });
    this.drawButton('player', layout, 'equalizer', panel, { on: app.state.showEq });
    this.drawButton('player', layout, 'lyric', panel, { on: app.state.showLyric });
    this.drawButton('player', layout, 'mute', panel, { on: app.audio.muted });
    this.drawButton('player', layout, 'set', panel);
    // 有几套皮肤把「总在最前 / 桌面歌词」放在播放器上而不是歌词窗上，
    // 以前只在歌词窗里画，这两颗键就凭空消失（点也点不到）。
    this.drawButton('player', layout, 'ontop', panel, { on: app.state.onTop });
    this.drawButton('player', layout, 'desklrc', panel, { on: app.state.deskLyric });
    this.drawButton('player', layout, 'minimize', panel);
    this.drawButton('player', layout, 'minimode', panel);
    this.drawButton('player', layout, 'exit', panel);
  }

  // 皮肤 <icon> 元素对应的贴图：先按声明的名字找；找不到时按同名换扩展名（.ico/.png/.bmp）再找
  // ——不少旧皮肤的 XML 写 TTPlayer.png 而包里实际是 TTPlayer.ico（或反过来）。
  iconImageOf(skin, el) {
    const name = el.attrs.icon || el.attrs.image || el.attrs.icon1;
    if (!name) return null;
    const direct = skin.image(name);
    if (direct) return direct;
    const base = String(name).replace(/\\/g, '/').toLowerCase().replace(/\.[a-z0-9]+$/, '');
    if (!base) return null;
    for (const ext of ['.ico', '.png', '.bmp']) {
      const alt = skin.image(base + ext);
      if (alt) return alt;
    }
    return null;
  }

  // 画一个图标位：贴图优先，其次客户端真正的程序图标，最后才是内置音符。
  // 位置写成 500,500,500,500 或 -50,-50 这类窗口外坐标的（表示“不用这个槽”）直接跳过。
  // 有些皮肤（如「炫紫神话」）把「千千静听」标题直接烙在题图背景里。
  // 这类皮肤的 icon 槽位若因坐标差异落到标题上，图标就会压在字中间；
  // 在背景里找到烘焙标题的实际范围，把 icon 摆到标题左侧，避免遮挡。
  bakedTitleBox(layout, el) {
    if (!layout || !el || !el.rect) return null;
    if (layout !== this.app.skin.layout('player')) return null;
    if (layout.resize) return null;
    const bg = this.app.skin.image(layout.background);
    if (!bg || !bg.w || !bg.h) return null;
    if (!this.bakedTitleCache) this.bakedTitleCache = new Map();
    const key = `${layout.background}|${bg.w}x${bg.h}|${el.rect.top}-${el.rect.bottom}`;
    if (this.bakedTitleCache.has(key)) return this.bakedTitleCache.get(key);
    if (!this.bgPixelCache) this.bgPixelCache = new Map();
    let entry = this.bgPixelCache.get(bg.img);
    if (!entry) {
      const c = document.createElement('canvas');
      c.width = bg.w; c.height = bg.h;
      const cx = c.getContext('2d', { willReadFrequently: true });
      cx.drawImage(bg.img, 0, 0);
      entry = cx;
      this.bgPixelCache.set(bg.img, entry);
    }
    // 只扫标题栏内侧：外圈 1~2px 是窗口描边高光，混进来会把整条边框当成「文字」。
    const y0 = clamp(Math.ceil(el.rect.top) + 2, 0, bg.h - 1);
    const y1 = clamp(Math.floor(el.rect.bottom) - 2, y0 + 1, bg.h);
    const x0 = 12;
    const x1 = clamp(Math.round(bg.w * 0.58), x0 + 1, bg.w);
    const w = x1 - x0;
    const h = y1 - y0;
    let data;
    try { data = entry.getImageData(x0, y0, w, h).data; } catch {
      this.bakedTitleCache.set(key, null);
      return null;
    }
    const lum = new Float32Array(w * h);
    let sum = 0;
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const v = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
      lum[p] = v; sum += v;
    }
    const mean = sum / (w * h);
    const thr = Math.max(72, mean + 48);
    let minX = w, maxX = -1, minY = h, maxY = -1, bright = 0, transitions = 0;
    const colHits = new Uint16Array(w);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = lum[y * w + x];
        if (v > thr) {
          bright++;
          colHits[x]++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        if (x > 0 && Math.abs(v - lum[y * w + x - 1]) > 55) transitions++;
      }
    }
    // 文字的特征：亮像素稀疏（不是整片高光），但横向跳变多、分布多列。
    let cols = 0;
    for (let x = 0; x < w; x++) if (colHits[x] >= 2) cols++;
    const bx = x0 + minX;
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const fill = bw > 0 && bh > 0 ? bright / (bw * bh) : 0;
    const textLike = bright >= 34 && cols >= 8 && transitions >= 28
      && bx >= 12 && bw >= 18 && bw <= 72 && bh >= 8 && bh <= 15
      && fill >= 0.12 && fill <= 0.42;
    const out = textLike ? { x: bx, y: y0 + minY, w: bw, h: bh } : null;
    this.bakedTitleCache.set(key, out);
    return out;
  }

  drawIconSlot(layout, panel, el) {
    if (!el || !el.rect) return false;
    const r = el.rect;
    if (r.width < 4 || r.height < 4) return false;
    if (r.left >= layout.width || r.top >= layout.height || r.right <= 0 || r.bottom <= 0) return false;
    const skin = this.app.skin;
    const box = skin.mapRect(layout, r, panel);
    if (box.w < 4 || box.h < 4) return false;
    // 背景自带标题时，图标固定在标题左边，不能压住文字。
    const title = this.bakedTitleBox(layout, el);
    if (title) {
      // 烘焙标题坐标属于背景图，先按当前面板缩放映射到画布坐标。
      const tb = skin.mapRect(layout, {
        left: title.x, top: title.y, right: title.x + title.w, bottom: title.y + title.h,
        width: title.w, height: title.h,
      }, panel);
      const gap = 4;
      // 有些皮肤（如 PurpleMyth（原版））的 icon 槽横跨整个标题（宽 70px），
      // 不能拿槽宽当图标宽；按槽高取一个方形图标位，贴在标题左边。
      const iw = Math.max(4, Math.min(box.w, box.h));
      const ih = iw;
      const tx = tb.x - gap - iw;
      if (tx < panel.x + 1) return false;
      box.x = tx;
      box.w = iw;
      box.y = tb.y + tb.h / 2 - ih / 2;
      box.h = ih;
    }
    const ctx = this.ctx;
    const image = this.iconImageOf(skin, el);
    if (image) {
      const scale = Math.min(box.w / image.w, box.h / image.h, 1.6);
      const dw = image.w * scale;
      const dh = image.h * scale;
      let x = box.x + (box.w - dw) / 2;
      const align = el.attrs.align || 'center';
      if (align === 'left') x = box.x;
      else if (align === 'right') x = box.x + box.w - dw;
      const y = box.y + (box.h - dh) / 2;
      ctx.drawImage(image.img, Math.round(x), Math.round(y), Math.round(dw), Math.round(dh));
      return true;
    }
    if (appIconReady) {
      const s = Math.min(box.w, box.h);
      ctx.drawImage(appIconProbe, Math.round(box.x + (box.w - s) / 2), Math.round(box.y + (box.h - s) / 2), Math.round(s), Math.round(s));
      return true;
    }
    if (box.w > 4) this.drawNoteIcon(box, skin.palette.accent);
    return false;
  }

  // 子窗自己的图标位（列表/歌词/均衡器各有 1~2 套皮肤写了 <icon>）。
  drawWindowIcon(layout, panel) {
    const el = this.app.skin.el(layout, 'icon');
    if (el && el.rect) this.drawIconSlot(layout, panel, el);
  }

  drawNoteIcon(box, accent) {
    const ctx = this.ctx;
    const s = Math.min(box.w, box.h);
    ctx.save();
    ctx.fillStyle = rgba(accent, 0.9);
    ctx.beginPath();
    ctx.ellipse(box.x + s * 0.34, box.y + s * 0.76, s * 0.16, s * 0.12, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(box.x + s * 0.44, box.y + s * 0.2, Math.max(1.5, s * 0.08), s * 0.58);
    ctx.fillRect(box.x + s * 0.44, box.y + s * 0.2, s * 0.3, Math.max(1.5, s * 0.08));
    ctx.restore();
  }

  // 元素声明的 bkgnd="#rrggbb" 是「这块字压在自己的底色板上」，比从贴图上采样更准。
  plateFor(element, layout) {
    const declared = element && element.attrs && element.attrs.bkgnd;
    if (declared) return rgbOf(declared);
    return this.plateColor(layout, element && element.rect);
  }

  // ------------------------------------------------------------ 底板采样
  // 把面板背景图按原生分辨率摊到离屏画布上，再抽样求这块矩形区域的平均色，
  // 用来判断文字压上去之后该不该反色（对应客户端 SampleRegion / ContrastOn）。
  plateColor(layout, rect) {
    const bg = this.app.skin.image(layout.background);
    if (!bg || !rect) return null;
    // 每张面板底图各备一份离屏画布与取样缓存：同一套皮肤里 player/mini 的底图不同，
    // 而且两块板子的元素矩形经常重合，缓存必须按底图区分。
    if (!this.plateCache) this.plateCache = new Map();
    let entry = this.plateCache.get(bg.img);
    if (!entry) {
      const c = document.createElement('canvas');
      c.width = bg.w;
      c.height = bg.h;
      const cx = c.getContext('2d', { willReadFrequently: true });
      cx.drawImage(bg.img, 0, 0);
      entry = { ctx: cx, colors: new Map() };
      this.plateCache.set(bg.img, entry);
    }
    const key = `${rect.left},${rect.top},${rect.right},${rect.bottom}`;
    if (entry.colors.has(key)) return entry.colors.get(key);
    const sx = clamp(Math.round(rect.left), 0, bg.w - 1);
    const sy = clamp(Math.round(rect.top), 0, bg.h - 1);
    const ex = clamp(Math.round(rect.right), sx + 1, bg.w);
    const ey = clamp(Math.round(rect.bottom), sy + 1, bg.h);
    const w = ex - sx;
    const h = ey - sy;
    let data;
    try {
      data = entry.ctx.getImageData(sx, sy, w, h).data;
    } catch {
      // 跨域图（没带 CORS 头）会把画布标记为 tainted，取色直接抛 SecurityError：
      // 这种情况退回"不修正字色"，不能让整帧渲染挂掉。
      entry.colors.set(key, null);
      return null;
    }
    const step = Math.max(1, Math.floor(Math.min(w, h) / 24));
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const i = (y * w + x) * 4;
        if (data[i + 3] < 8) continue;
        r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
      }
    }
    const out = n ? [r / n, g / n, b / n] : null;
    entry.colors.set(key, out);
    return out;
  }

  // ------------------------------------------------------------ 信息条
  // 客户端的 info 是一块会滚动换行的信息板：歌名/歌手/专辑/时长/格式各占一行，
  // 停 3 秒后整行向上顶掉，一行放不下就横向走马灯。
  drawInfoCycle(box, px, color, face, lines) {
    if (!lines || !lines.length) return;
    const ctx = this.ctx;
    const count = lines.length;
    const hold = 3.0;
    const slide = 0.55;
    const period = hold + slide;
    const total = period * count;
    let t = this.app.clock % total;
    if (t < 0) t += total;
    const index = Math.floor(t / period) % count;
    const local = t % period;
    let e = count > 1 && local > hold ? (local - hold) / slide : 0;
    e = clamp(e, 0, 1);
    const eased = count > 1 ? e * e * (3 - 2 * e) : 0;

    // save() 返回 undefined，以前写成 `const state = ctx.save(); ctx.restore(state)`
    // 等于 restore(undefined)，只是碰巧没出错，状态栈一多就会错位。
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y - 2, box.w, box.h + 4);
    ctx.clip();
    // 信息板只有一两行高时，字号不能按皮肤给的值硬画，否则换行时两行字会叠在一起
    const fitPx = Math.max(8, Math.min(px, Math.floor(box.h * 0.72)));
    ctx.font = `400 ${fitPx}px ${fontStack(face)}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    // 换行行程就是信息板高度（客户端用 rect.Height 平移，不用字高）。
    const travel = box.h;
    const drawLine = (text, dy, clock) => {
      if (!text) return;
      const tw = ctx.measureText(text).width;
      const off = tw > box.w ? marqueeOffset(tw, box.w, clock, 0.3, 30) : 0;
      ctx.fillStyle = color;
      ctx.fillText(text, Math.round(box.x - off), Math.round(box.y + box.h / 2 + dy));
    };
    if (eased <= 0.001) drawLine(lines[index], 0, local);
    else if (travel < fitPx * 2.6) {
      // 板子比一行字还矮：滑动会把两行叠在一起，直接换下一行
      drawLine(lines[(index + 1) % count], 0, 0);
    } else {
      const dy = eased * travel;
      drawLine(lines[index], -dy, local);
      drawLine(lines[(index + 1) % count], travel - dy, 0);
    }
    ctx.restore();
  }

  // 单行说明文字：字号 px 从 round(size)-1 起逐像素收缩，直到塞进皮肤给的格子。
  drawCaptionFit(text, box, size, color, align, face) {
    const ctx = this.ctx;
    // 字号既不能超出格子宽度，也不能比格子还高（否则上下被裁成半行字）
    let px = Math.max(8, Math.min(Math.round(size) - 1, Math.round(box.h) + 1));
    ctx.font = `${px}px ${fontStack(face)}`;
    while (px > 8 && ctx.measureText(text).width > box.w - 1) {
      px -= 1;
      ctx.font = `${px}px ${fontStack(face)}`;
    }
    const tw = ctx.measureText(text).width;
    let x = box.x;
    if (align === 'right' || align === 'far') x = box.x + box.w - tw;
    else if (align === 'center') x = box.x + (box.w - tw) / 2;
    ctx.save();
    ctx.beginPath();
    // 右对齐的文字正好压在裁切边上，右边会被切掉半个笔画；左右各留 2px 余量。
    ctx.rect(box.x - 2, box.y - 2, box.w + 4, box.h + 4);
    ctx.clip();
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, Math.round(x), Math.round(box.y + box.h / 2));
    ctx.restore();
  }

  // ------------------------------------------------------------ 数字点阵
  drawLed(layout, element, box, panel, text) {
    const skin = this.app.skin;
    const image = skin.image(element.attrs.image);
    if (!image) return false;
    let frames = 0;
    if (image.w % 12 === 0) frames = 12;
    else if (image.w % 10 === 0) frames = 10;
    else if (image.w % 11 === 0) frames = 11;
    if (frames < 10) return false;
    const fw = image.w / frames;

    // 点阵数字必须整数倍、无插值绘制，否则细笔画会被插值糊成一片白框。
    const scaleNative = Math.max(0.0001, skin.panelScale(layout, panel));
    const count = Math.max(1, text.length);
    const fitScale = Math.min(scaleNative, box.h / image.h, box.w / (fw * count));
    if (fitScale <= 0) return false;
    const glyphW = Math.max(1, Math.floor(fw * fitScale));
    const glyphH = Math.max(1, Math.floor(image.h * fitScale));
    const totalW = glyphW * count;
    // algin 是皮肤里常见的拼写错误，和 align 一样当对齐用（4 套皮肤）。
    const align = element.attrs.align || element.attrs.algin || 'right';
    let x = box.x + box.w - totalW;
    if (align === 'left') x = box.x;
    else if (align === 'center') x = box.x + (box.w - totalW) / 2;
    if (x < panel.x + 1) x = panel.x + 1;
    let y = box.y + Math.floor((box.h - glyphH) / 2);
    if (y + glyphH > panel.y + panel.h - 1) y = panel.y + panel.h - 1 - glyphH;
    if (y < panel.y + 1) y = panel.y + 1;

    const ctx = this.ctx;
    const smoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    for (const ch of text) {
      let index = -1;
      if (ch >= '0' && ch <= '9') index = Number(ch);
      else if (ch === ':') index = 10;
      else if (ch === '-') index = 11;
      if (index >= 0 && index < frames) {
        ctx.drawImage(image.img, index * fw, 0, fw, image.h, Math.round(x), Math.round(y), glyphW, glyphH);
      }
      x += glyphW;
    }
    ctx.imageSmoothingEnabled = smoothing;
    return true;
  }

  // ------------------------------------------------------------ 滑杆
  drawSlider(layoutKey, layout, tag, panel, ratio, opts) {
    const app = this.app;
    const skin = app.skin;
    const element = skin.el(layout, tag);
    const sourceRect = opts.rectOverride || (element && element.rect);
    if (!sourceRect) return;
    const mapped = skin.mapRect(layout, sourceRect, panel);
    if (mapped.w <= 0 || mapped.h <= 0) return;
    ratio = clamp(ratio, 0, 1);
    const ctx = this.ctx;
    const img = (attr) => skin.image(element && (element.attrs[attr] || (attr === 'image' ? element.attrs.image : '')));
    const bar = img('bar_image');
    const fill = img('fill_image');
    const fill2 = img('fill_image2');
    const thumb = img('thumb_image');
    // 滑杆也要有悬停/按下反馈：以前 state 恒为 0，贴图里的后几帧永远用不上
    const sliderState = app.pointer.drag && app.pointer.drag.kind === 'slider' ? 2
      : (app.pointer.hoverTag === tag ? 1 : (opts.state || 0));

    if (bar) ctx.drawImage(bar.img, mapped.x, mapped.y, mapped.w, mapped.h);

    const scale = skin.panelScale(layout, panel);
    let thickness = opts.vertical ? mapped.w : mapped.h;
    if (fill) thickness = Math.min(thickness, (opts.vertical ? fill.w : fill.h) * scale);
    if (fill2) thickness = Math.min(thickness, (opts.vertical ? fill2.w : fill2.h) * scale);
    const track = opts.vertical
      ? { x: mapped.x + (mapped.w - thickness) / 2, y: mapped.y, w: thickness, h: mapped.h }
      : { x: mapped.x, y: mapped.y + (mapped.h - thickness) / 2, w: mapped.w, h: thickness };

    if (fill2) {
      if (opts.vertical) {
        ctx.drawImage(fill2.img, track.x, track.y, fill2.w * scale, track.h);
      } else {
        ctx.drawImage(fill2.img, track.x, track.y, track.w, fill2.h * scale);
      }
    }

    const frame = thumb ? sliderFrame(thumb, sliderState) : null;
    const frameW = frame ? frame.sw * scale : 0;
    const frameH = frame ? frame.sh * scale : 0;
    let travelMinX = mapped.x, travelMaxX = mapped.x + mapped.w;
    let travelMinY = mapped.y, travelMaxY = mapped.y + mapped.h;
    if (frame) {
      travelMinX = mapped.x + frameW / 2;
      travelMaxX = mapped.x + mapped.w - frameW / 2;
      travelMinY = mapped.y + frameH / 2;
      travelMaxY = mapped.y + mapped.h - frameH / 2;
      if (travelMaxX < travelMinX) travelMinX = travelMaxX = mapped.x + mapped.w / 2;
      if (travelMaxY < travelMinY) travelMinY = travelMaxY = mapped.y + mapped.h / 2;
    }
    const knobX = opts.vertical ? mapped.x + mapped.w / 2 : travelMinX + (travelMaxX - travelMinX) * ratio;
    const knobY = opts.vertical ? travelMaxY - (travelMaxY - travelMinY) * ratio : mapped.y + mapped.h / 2;

    if (fill) {
      ctx.save();
      ctx.beginPath();
      if (opts.centerOut) {
        // 居中滑杆（均衡器各频段/前级、平衡）：填充只从 0 点（中心）画到滑块，
        // 不能从底端画满整条，也不能左右对称同时填。
        if (opts.vertical) {
          const cy = mapped.y + mapped.h / 2;
          const top = Math.min(cy, knobY);
          ctx.rect(track.x, top, track.w, Math.abs(knobY - cy));
        } else {
          const cx = mapped.x + mapped.w / 2;
          const left = Math.min(cx, knobX);
          ctx.rect(left, track.y, Math.abs(knobX - cx), track.h);
        }
      } else if (opts.vertical) {
        ctx.rect(track.x, knobY, track.w, mapped.y + mapped.h - knobY);
      } else {
        ctx.rect(mapped.x, track.y, Math.max(0, knobX - mapped.x), track.h);
      }
      ctx.clip();
      if (opts.vertical) {
        const fw = (fill.w || track.w) * scale;
        ctx.drawImage(fill.img, track.x + (track.w - fw) / 2, track.y, fw, track.h);
      } else {
        const fh = (fill.h || track.h) * scale;
        ctx.drawImage(fill.img, mapped.x, track.y + (track.h - fh) / 2, mapped.w, fh);
      }
      ctx.restore();
    }

    if (frame) {
      ctx.drawImage(thumb.img, frame.sx, frame.sy, frame.sw, frame.sh,
        Math.round(knobX - frameW / 2), Math.round(knobY - frameH / 2),
        Math.max(1, Math.round(frameW)), Math.max(1, Math.round(frameH)));
    }

    this.pushHit({
      kind: tag === 'progress' ? 'seek' : (tag === 'volume' ? 'volume' : 'slider'),
      tag,
      panel: layoutKey,
      // 两个方向都放大 3px：滑块只有 2~3px 厚时，差一像素就抓不住
      x: mapped.x - 3,
      y: mapped.y - 3,
      w: mapped.w + 6,
      h: mapped.h + 6,
      vertical: !!opts.vertical,
      mapped,
      centerOut: !!opts.centerOut,
      bandIndex: opts.bandIndex,
    });
    return track;
  }

  // ------------------------------------------------------------ 频谱
  drawVisual(box, panelKey = 'player') {
    if (box.w < 4 || box.h < 4) return;
    const app = this.app;
    // 频谱区本身是可点的：点一下换一种频谱样式（和右键菜单同一组开关）
    this.pushHit({ kind: 'visual', panel: panelKey, x: box.x, y: box.y, w: box.w, h: box.h });
    const visual = app.skin.visual;
    const mode = app.state.visualMode != null ? app.state.visualMode : (visual.type != null ? Math.min(2, visual.type) : 0);
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();

    const key = `${Math.round(box.w)}x${Math.round(box.h)}`;
    if (this.visKey !== key) {
      this.visCanvas.width = Math.max(1, Math.round(box.w));
      this.visCanvas.height = Math.max(1, Math.round(box.h));
      this.visCtx.clearRect(0, 0, this.visCanvas.width, this.visCanvas.height);
      this.visKey = key;
      this.peaks = new Float32Array(96);
    }
    const vctx = this.visCtx;
    const w = this.visCanvas.width;
    const h = this.visCanvas.height;

    const useBlur = app.state.blur != null ? !!app.state.blur : (app.skin.visual.blur !== false);
    if (useBlur) {
      vctx.save();
      vctx.globalCompositeOperation = 'destination-out';
      vctx.fillStyle = 'rgba(0,0,0,0.42)';
      vctx.fillRect(0, 0, w, h);
      vctx.restore();
      // Visual.xml 的 blurscopecolor 是「余晖的颜色」（94 套皮肤都写了）：
      // 客户端用它给拖尾上色，这里压一层极淡的同色叠加，观感接近又不至于糊成色块。
      const scope = app.skin.colors.visual.blurScope;
      if (scope) {
        vctx.save();
        vctx.fillStyle = rgba([scope[0], scope[1], scope[2], scope[3]], 0.05);
        vctx.fillRect(0, 0, w, h);
        vctx.restore();
      }
    } else {
      vctx.clearRect(0, 0, w, h);
    }

    // 停止/暂停时不要画示波器基线或星空：真机此时频谱区就是一块黑，画一条直线反而很显脏。
    // 注意这里必须先 restore 再返回，否则画布上的裁剪区会一直留到后面所有面板。
    const active = !!(app.state.playing && !app.audio.paused);
    if (!active && mode !== 0) {
      ctx.restore();
      return;
    }

    const colors = app.skin.colors.visual;
    const top = colors.top || app.skin.palette.accent;
    // spectrumtopcolor0 是第二套顶色（5 套皮肤），跟着「宽柱」开关走。
    const topAlt = colors.top2 || top;
    const mid = colors.mid || top;
    const bottom = colors.bottom || [255, 26, 74, 138];
    const peak = colors.peak || [255, 255, 255, 255];
    const waveColor = colors.text || top;

    if (mode === 1) {
      // 示波
      const wave = app.audio.getWave(Math.max(32, Math.round(w)));
      vctx.beginPath();
      for (let i = 0; i < wave.length; i++) {
        const x = (i / (wave.length - 1)) * w;
        const y = h / 2 - wave[i] * (h / 2 - 2);
        if (i === 0) vctx.moveTo(x, y); else vctx.lineTo(x, y);
      }
      vctx.strokeStyle = rgba(waveColor, 0.9);
      vctx.lineWidth = Math.max(1, h / 60);
      vctx.stroke();
    } else if (mode === 2) {
      // 梦幻星空
      const count = clamp(Math.round((w * h) / 90), 40, 120);
      if (this.stars.length !== count) {
        this.stars = Array.from({ length: count }, () => ({
          x: Math.random() * w, y: Math.random() * h,
          r: 0.6 + Math.random() * 1.4, phase: Math.random() * 6.28, speed: 0.2 + Math.random() * 0.7,
        }));
      }
      const bars = app.audio.getBars(16);
      const energy = bars.reduce((a, b) => a + b, 0) / bars.length;
      vctx.clearRect(0, 0, w, h);
      for (const star of this.stars) {
        star.x -= star.speed * (0.4 + energy * 2);
        if (star.x < -2) { star.x = w + 2; star.y = Math.random() * h; }
        const tw = 0.35 + 0.65 * Math.abs(Math.sin(app.clock * 1.6 + star.phase));
        vctx.fillStyle = rgba(tw > 0.75 ? peak : top, 0.25 + tw * 0.7);
        vctx.fillRect(star.x, star.y, star.r, star.r);
      }
    } else {
      // 频谱柱：几何完全照客户端 DrawBars —— 柱宽 4/3px、间隙 1px，
      // 条数按 (宽+间隙)/(柱宽+间隙) 向下取整，正好把皮肤给的槽铺满。
      const wideBars = app.state.wide != null ? !!app.state.wide : (app.skin.visual.wide !== false);
      const barW = wideBars ? 4 : 3;
      const gap = 1;
      const barCount = Math.max(8, Math.floor((w + gap) / (barW + gap)));
      // 峰值线数组必须和柱数等长：宽面板上柱数会超过 96，以前的定长数组会让
      // 第 96 根之后的峰值永远不显示（写入被静默丢弃）。
      if (this.peaks.length !== barCount) this.peaks = new Float32Array(barCount);
      const bars = app.audio.getBars(barCount);
      const topColor = wideBars ? topAlt : top;
      const grad = vctx.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0, rgba([255, bottom[1], bottom[2], bottom[3]], 0.95));
      grad.addColorStop(0.55, rgba([255, mid[1], mid[2], mid[3]], 0.95));
      grad.addColorStop(1, rgba([255, topColor[1], topColor[2], topColor[3]], 1));
      vctx.fillStyle = grad;
      for (let i = 0; i < barCount; i++) {
        const value = Math.min(1, bars[i] || 0);
        const x = i * (barW + gap);
        if (value > 0.004) {
          const bh = Math.max(2, value * (h - 2));
          vctx.fillRect(x, h - bh, barW, bh);
        }
        const last = this.peaks[i] || 0;
        this.peaks[i] = Math.max(value > last ? value : 0, last - 0.012);
        if (this.peaks[i] > 0.02) {
          const py = h - Math.max(3, this.peaks[i] * (h - 2));
          vctx.fillStyle = rgba(peak, 0.85);
          vctx.fillRect(x, py - 1, barW, 1.5);
          vctx.fillStyle = grad;
        }
      }
    }
    ctx.drawImage(this.visCanvas, box.x, box.y);
    ctx.restore();
  }

  // ------------------------------------------------------------ 播放列表
  drawPlaylist(panel) {
    const app = this.app;
    const skin = app.skin;
    const layout = skin.layout('playlist');
    if (!layout) return;
    this.drawPanelBackground(layout, panel);
    this.pushHit({ kind: 'panel', panel: 'playlist', x: panel.x, y: panel.y, w: panel.w, h: panel.h });

    const titleEl = skin.el(layout, 'title');
    if (titleEl && titleEl.rect) {
      const titleBox = skin.mapRect(layout, titleEl.rect, panel);
      // 皮肤把标题写在 x=0 处，正好压在窗口左上角的圆角边框上；往里收一点才像客户端那样立在标题栏里。
      if (titleBox.x < 6) titleBox.x = 6 + (layout.resize && layout.resize.left ? Math.min(8, layout.resize.left / 2) : 0);
      this.drawPlate(titleEl.attrs.image, titleBox, titleEl.attrs.align || 'center');
    }

    // 工具栏：一张七格条图，按图标实际分界切片
    const toolbarEl = skin.el(layout, 'toolbar');
    if (toolbarEl && toolbarEl.rect) {
      const img = skin.image(toolbarEl.attrs.image);
      const box = skin.mapRect(layout, toolbarEl.rect, panel);
      if (img && box.w > 4 && box.h > 4) {
        const ctx = this.ctx;
        for (let i = 0; i < 7; i++) {
          const sx0 = TOOLBAR_BOUNDS[i] * img.w;
          const sx1 = TOOLBAR_BOUNDS[i + 1] * img.w;
          const dx0 = box.x + TOOLBAR_BOUNDS[i] * box.w;
          const dx1 = box.x + TOOLBAR_BOUNDS[i + 1] * box.w;
          const cellW = dx1 - dx0;
          if (cellW <= 1 || sx1 - sx0 <= 1) continue;
          const scale = Math.min(cellW / (sx1 - sx0), box.h / img.h);
          const dw = (sx1 - sx0) * scale;
          const dh = img.h * scale;
          ctx.drawImage(img.img, sx0, 0, sx1 - sx0, img.h,
            dx0 + (cellW - dw) / 2, box.y + (box.h - dh) / 2, dw, dh);
          const hovered = app.pointer.hoverTag === 'toolbar:' + i;
          const pressed = app.pointer.pressedTag === 'toolbar:' + i;
          if (hovered || pressed) {
            ctx.fillStyle = `rgba(255,255,255,${pressed ? 0.28 : 0.14})`;
            ctx.fillRect(dx0 + 1, box.y, cellW - 2, box.h);
          }
          this.pushHit({
            kind: 'button', tag: 'toolbar:' + i, action: TOOLBAR_ACTIONS[i],
            x: dx0, y: box.y, w: Math.max(8, cellW), h: box.h, panel: 'playlist',
          });
        }
      }
    }
    this.drawButton('playlist', layout, 'close', panel, { action: 'hide' });
    this.drawWindowIcon(layout, panel);

    const listEl = skin.el(layout, 'playlist');
    if (!listEl || !listEl.rect) return;
    const body = skin.mapRect(layout, listEl.rect, panel);
    // 左侧歌单栏（照 QYMusic app.cpp 的 DrawPlaylists）：
    // 固定 80px（body 太窄时最多占一半）；右侧用皮肤自带的 scrollbar_bar.bmp 竖条图当分隔线，
    // 竖条正中画收起/展开三角；歌单行是紧凑的单行文字清单，激活行=主题色淡底+左侧 2px 亮条。
    const sideCollapsed = !!app.state.sidebarCollapsed;
    const sidebarW = sideCollapsed ? 0 : Math.min(80, body.w * 0.5);
    // 分隔条收窄到 3px 且不再在两侧各留 1px 空槽，播放列表往左贴紧左栏；
    // 左栏选中条延伸到分隔条边缘，避免「歌单名 | 一大片空白 | 曲目序号」的观感。
    const dividerW = 3;
    const sideRect = { x: body.x, y: body.y, w: sidebarW, h: body.h };
    const dividerX = body.x + sidebarW;
    const listX = dividerX + dividerW;
    const listRect = { x: listX, y: body.y, w: Math.max(24, body.x + body.w - listX), h: body.h };

    const colors = skin.colors.list;
    const ctx = this.ctx;
    const scale = skin.panelScale(layout, panel);
    // 字号口径照客户端：Playlist.xml 的 LOGFONT 高度优先，其次播放器信息板字号 -1，
    // 再不行 12px；下限 12，且不随面板拉伸（窗口拉大不改字号）。
    const playerInfo = skin.el(skin.layout('player'), 'info');
    const infoPx = playerInfo && playerInfo.attrs.font_size ? parseFloat(playerInfo.attrs.font_size) : 0;
    let declared = colors.px > 0 ? colors.px : (infoPx > 0 ? infoPx - 1 : 12);
    declared = Math.max(declared, 12);
    const px = Math.max(8, Math.round(declared));
    const face = colors.face || 'Microsoft YaHei';
    // 列表底板：皮肤在 Playlist.xml 里写了 color_bkgnd 才铺色，没写就保留皮肤
    // 自己画的列表贴图（客户端也是这样，只在有底色时才盖掉底图）。
    const plate = this.plateColor(layout, listEl.rect);
    if (colors.bg) {
      ctx.fillStyle = rgba(colors.bg);
      ctx.fillRect(body.x, body.y, body.w, body.h);
    }

    // 行高：客户端 ListRowHeight = round(max(23, 25 * scale))，再让所有行把列表高填满
    // （除不尽的余数逐行补 1px），所以最后一行不会留一条空缝。
    const rowH = Math.round(Math.max(23, 25 * scale));
    const gridCount = Math.max(1, Math.round(body.h / rowH));
    const baseH = Math.floor(body.h / gridCount);
    const extra = Math.round(body.h) - baseH * gridCount;
    const rowHeightAt = (r) => baseH + (r < extra ? 1 : 0);
    const rowTopAt = (r) => body.y + r * baseH + Math.min(r, extra);

    if (app.debug) {
      this.ctx.canvas.dataset.listGeo =
        `body=${body.x},${body.y},${body.w},${body.h} px=${px} rowH=${rowH} rows=${gridCount}`;
    }

    const fallbackText = colors.text ? rgba(colors.text) : cssRgb(inkOn([150, 185, 205], plate));
    const textColor = fallbackText;
    const highlight = colors.highlight ? rgba(colors.highlight) : cssRgb(inkOn([245, 252, 255], plate));
    // 序号列与时长列在 Playlist.xml 里有自己的颜色（color_number / color_duration，95 套皮肤都写了），
    // 没有时才沿用正文色并压一档透明度。
    const indexColor = colors.number ? rgba(colors.number) : (colors.text ? rgba(colors.text, 0.86) : textColor);
    const lenColor = colors.duration ? rgba(colors.duration) : (colors.text ? rgba(colors.text, 0.8) : textColor);
    const selectText = colors.selText ? rgba(colors.selText) : highlight;
    const accent = rgba(skin.palette.accent);

    // —— 左侧歌单栏：不铺额外底色，沿用皮肤列表底板 ——
    {
      // 分隔线：QYMusic 用皮肤里的 scrollbar_bar.bmp 横向压成 5px、纵向拉满内容区。
      // 注意有的皮肤里这张图是横向滚动条（宽大于高），竖着拉会变成一道白板；
      // 只认竖向素材（如 Thebes 8×48、TTP Classic 9×57），其余走 1px 半透明线回退。
      const dividerRaw = skin.image('scrollbar_bar.bmp') || skin.image('scrollbar_bar.png') || skin.image('scrollbar_bar');
      const divider = dividerRaw && dividerRaw.img && (dividerRaw.h || 0) > (dividerRaw.w || 0) ? dividerRaw : null;
      const divH = Math.max(0, body.h - 2);
      if (divider && divider.img && divH > 0) {
        ctx.drawImage(divider.img, dividerX, body.y + 1, dividerW, divH);
      } else if (divH > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.23)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(dividerX + 0.5, body.y + 1);
        ctx.lineTo(dividerX + 0.5, body.y + body.h - 1);
        ctx.stroke();
        ctx.restore();
      }

      // 竖条正中的收起/展开三角（QYMusic：展开时尖端朝左，收起时朝右）。
      const tcx = dividerX + dividerW * 0.5;
      const tcy = body.y + body.h * 0.5;
      const mark = colors.text || [30, 52, 74];
      ctx.save();
      ctx.fillStyle = rgba([mark[0] * 0.45, mark[1] * 0.45, mark[2] * 0.45], 1);
      ctx.beginPath();
      if (sideCollapsed) {
        ctx.moveTo(tcx - 2, tcy - 6);
        ctx.lineTo(tcx - 2, tcy + 6);
        ctx.lineTo(tcx + 2.5, tcy);
      } else {
        ctx.moveTo(tcx + 2, tcy - 6);
        ctx.lineTo(tcx + 2, tcy + 6);
        ctx.lineTo(tcx - 2.5, tcy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      this.pushHit({ kind: 'plist-collapse', x: dividerX - 1, y: Math.round(tcy - 10), w: dividerW + 2, h: 20 });

      // 歌单清单：sideRowH = max(17, listPx + 8)，行高紧凑，只有激活行高亮并滚动长名字。
      const order = (Array.isArray(app.playlistOrder) && app.playlistOrder.length) ? app.playlistOrder : ['default'];
      const sideRowH = Math.max(17, px + 8);
      const sidePx = Math.max(9, px);
      const childRows = sideCollapsed ? 0 : Math.max(0, Math.floor((sideRect.h - 3) / sideRowH));
      const maxSideScroll = Math.max(0, order.length - childRows);
      let sideScroll = clamp(Math.floor(Number(app.sidebarScroll) || 0), 0, maxSideScroll);
      // 当前激活的歌单必须始终露在左栏可见范围内（新建歌单/刷新恢复时自动滚到它）。
      const activeSideIdx = order.indexOf(app.playlistViewId);
      if (activeSideIdx >= 0 && childRows > 0
        && (activeSideIdx < sideScroll || activeSideIdx >= sideScroll + childRows)) {
        sideScroll = clamp(activeSideIdx < sideScroll ? activeSideIdx : activeSideIdx - childRows + 1, 0, maxSideScroll);
      }
      app.sidebarScroll = sideScroll;
      app.listSidebarGeo = {
        x: sideRect.x, y: sideRect.y, w: sideRect.w, h: sideRect.h,
        rowH: sideRowH, rows: childRows, maxScroll: maxSideScroll,
      };
      const sideSelectBg = colors.select || skin.palette.accent;
      for (let r = 0; r < childRows; r++) {
        const idx = sideScroll + r;
        const pid = order[idx];
        const pv = app.playlistViews && app.playlistViews[pid];
        if (!pv) continue;
        const active = app.playlistViewId === pid;
        const item = {
          x: sideRect.x + 1,
          y: sideRect.y + 2 + r * sideRowH,
          w: sideRect.w - 2,
          h: sideRowH - 1,
        };
        if (active) {
          this.roundRect(item.x, item.y, item.w, item.h, 2);
          ctx.fillStyle = rgba(sideSelectBg, 70 / 255);
          ctx.fill();
          // 激活行左侧 2px 亮条（alpha 230）
          this.roundRect(item.x, item.y + 2, 2, Math.max(1, item.h - 4), 1);
          ctx.fillStyle = rgba(skin.palette.accent, 230 / 255);
          ctx.fill();
        }
        const textX = item.x + 6;
        const textW = Math.max(8, item.w - 8);
        ctx.save();
        ctx.beginPath();
        ctx.rect(textX, item.y, textW, item.h);
        ctx.clip();
        ctx.font = `${sidePx}px ${fontStack(face)}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = active ? highlight : textColor;
        const label = pv.name || '';
        const labelW = ctx.measureText(label).width;
        if (active && labelW > textW) {
          const off = marqueeOffset(labelW, textW, app.clock, 0.9, 24, idx * 0.6);
          ctx.fillText(label, textX - off, item.y + item.h / 2);
        } else {
          ctx.fillText(this.clipText(label, textW), textX, item.y + item.h / 2);
        }
        ctx.restore();
        this.pushHit({ kind: 'plist', id: pid, x: item.x, y: item.y, w: item.w, h: item.h });
      }
    }

    // 播放列表窗展示当前选中的歌单（默认本地列表 / 各在线仓库歌单）。
    const tracks = app.playlistViewTracks || app.tracks || [];
    const scrollGeo = this.playlistScrollbar(skin, layout, panel, listRect, tracks.length, rowH, gridCount);
    const rowsVisible = gridCount;
    app.listRows = rowsVisible;
    app.listScrollMax = Math.max(0, tracks.length - rowsVisible);
    // 行下标必须是整数：脏数据（旧版滚轮存下 7.5、设置里带小数）会让 tracks[7.5] 变 undefined，
    // 整块列表从这一行起直接不画。
    app.state.scroll = clamp(Math.floor(Number(app.state.scroll) || 0), 0, app.listScrollMax);
    if (app.viewScrolls) app.viewScrolls[app.playlistViewId] = app.state.scroll;

    ctx.save();
    ctx.beginPath();
    ctx.rect(listRect.x, listRect.y, listRect.w, listRect.h);
    ctx.clip();

    // 空列表提示：皮肤用 <static_tip color/font_size/align/bkgnd> 声明了一段提示语的位置，
    // 客户端在空列表时会把提示画在这里（3 套皮肤）。
    const tipEl = skin.el(layout, 'static_tip');
    if (!tracks.length && tipEl && tipEl.rect) {
      const tipBox = skin.mapRect(layout, tipEl.rect, panel);
      const tipPlate = this.plateFor(tipEl, layout);
      const size = (tipEl.attrs.font_size ? parseFloat(tipEl.attrs.font_size) : 12) * scale;
      const color = cssRgb(inkOn(tipEl.attrs.color || '#b9cdda', tipPlate), 1);
      this.drawCaptionFit('列表是空的，把歌曲拖进来或点工具栏「添加」', tipBox, size, color,
        tipEl.attrs.align || 'center', tipEl.attrs.font);
    }

    // 取一次就行：以前放在逐行循环里，两三百行的列表每帧要重复查几十次属性
    const selectedImage = skin.el(layout, 'playlist').attrs.selected_image;
    ctx.font = `${px}px ${fontStack(face)}`;
    ctx.textBaseline = 'middle';

    // 序号列宽固定（照 QYMusic：不要按总曲目数 1000+ 去量四位数宽度，
    // 那样一位数序号前会空出一大片，歌名整体被推到右边）。
    const numberW = Math.max(14, 16 * scale);
    // 时长列只需要容纳 "88:00"（mm:ss）；以前按 "00:00:00" 量出 50 多像素，
    // 歌名被截断后会在时长列前留下一大块空隙，这里收回到 QYMusic 的 2.6 字宽口径。
    const durW = Math.max(30, px * 2.6);

    for (let row = 0; row < gridCount; row++) {
      const index = app.state.scroll + row;
      if (index >= tracks.length) break;
      const track = tracks[index];
      if (!track) break;
      const y = rowTopAt(row);
      // 客户端的行矩形就是整格高（ListRowRect 的 -1 只用在别处），
      // 右边界按 tracksBody.Width - 8 - 滚动条宽，好让滚动条箭头不被行盖住。
      const h = rowHeightAt(row);
      const rowRect = { x: listRect.x + 1, y, w: Math.max(20, listRect.w - 11 - scrollGeo.width), h };
      const isCurrent = app.isViewTrackPlaying(index);
      const isSelected = app.selection.has(index);
      const isHover = app.pointer.hoverRow === index;
      // 没有选中行素材（143 套里 30 套声明了图名但包里没图）时不能借别的图，
      // 也不能什么都不画，退回主题色淡底。
      const rowImage = (isCurrent || isSelected) && selectedImage ? skin.imageExact(selectedImage) : null;
      if (rowImage) {
        this.tileSelectedRow(rowImage, rowRect);
      } else if (isCurrent) {
        // 客户端：FillRound(rect, 2, rgba(accent, 46/255))
        this.roundRect(rowRect.x, rowRect.y, rowRect.w, rowRect.h, 2);
        ctx.fillStyle = rgba(skin.palette.accent, 46 / 255);
        ctx.fill();
      } else if (isSelected) {
        this.roundRect(rowRect.x, rowRect.y, rowRect.w, rowRect.h, 2);
        ctx.fillStyle = colors.select ? rgba(colors.select, 0.45) : 'rgba(255,255,255,0.15)';
        ctx.fill();
      } else if (isHover) {
        this.roundRect(rowRect.x, rowRect.y, rowRect.w, rowRect.h, 2);
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        ctx.fill();
      }

      // 序号列：右对齐到 rowRect.X + 3 + numberW（比原版少 1px 左侧空隙）
      ctx.textAlign = 'right';
      ctx.fillStyle = isCurrent ? highlight : indexColor;
      ctx.fillText(String(index + 1) + '.', rowRect.x + 3 + numberW, rowRect.y + h / 2);

      // 歌名紧接序号列，宽度扣掉序号、时长与 10px 留白，尽量把面板横向空间用满。
      const captionX = rowRect.x + numberW + 6;
      const captionW = Math.max(10, rowRect.w - numberW - durW - 10);
      const caption = track.artist ? `${track.artist} - ${track.title}` : track.title;
      const activeRow = isCurrent || isSelected;
      ctx.save();
      ctx.beginPath();
      ctx.rect(captionX, rowRect.y, captionW, h);
      ctx.clip();
      ctx.textAlign = 'left';
      ctx.fillStyle = isSelected && !isCurrent ? selectText : (activeRow ? highlight : textColor);
      const captionFull = caption || '';
      const capWidth = ctx.measureText(captionFull).width;
      if (activeRow && capWidth > captionW) {
        // 每行错开 0.45s 起步，一屏里同时滚的几行不会像墙一样一起撞过来。
        const off = marqueeOffset(capWidth, captionW, app.clock, 0.9, 24, (index % 7) * 0.45);
        ctx.fillText(captionFull, captionX - off, rowRect.y + h / 2);
      } else {
        ctx.fillText(this.clipText(captionFull, captionW), captionX, rowRect.y + h / 2);
      }
      ctx.restore();

      // 时长列：矩形从 rowW - durW - 4 开始、右对齐，整列宽度固定才对得齐。
      ctx.textAlign = 'right';
      ctx.fillStyle = isCurrent ? highlight : lenColor;
      // 还没探测到时长（大列表里靠后的行 / 探测失败）显示 --:--，写 00:00 会被当成 0 秒的坏文件
      ctx.fillText(track.duration > 0 ? app.formatTime(track.duration) : '--:--', rowRect.x + rowRect.w - 3, rowRect.y + h / 2);

      if (isCurrent && !app.audio.paused) {
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(rowRect.x + rowRect.w - durW - 4, rowRect.y + h / 2, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      this.pushHit({ kind: 'row', index, x: rowRect.x, y: rowRect.y, w: rowRect.w, h: rowRect.h });
    }
    ctx.restore();

    if (tracks.length) this.drawPlaylistScrollbar(scrollGeo, panel);
  }

  // <playlist selected_image="..."> 的素材都是一条整行底图（64×8、184×14、300×17 这类，
  // 实测放大看是纯色/渐变条），按行矩形整条拉伸即可。
  tileSelectedRow(image, rect) {
    const ctx = this.ctx;
    if (!image || !image.img) return;
    ctx.drawImage(image.img, rect.x, rect.y, rect.w, rect.h);
  }

  // <scrollbar bar_image thumbs_image align thumb_resize_center> 是皮肤真正声明滚动条素材的地方，
  // 125 套皮肤都写了；其中 15 套的素材名并不叫 scrollbar_bar/thumb/button，
  // 以前写死文件名会在这些皮肤上画错图（TTP Classic 声明的是 scrollbar_bar1.bmp）。
  scrollbarSpec(skin, layout) {
    const element = skin.el(layout, 'scrollbar');
    const attrs = (element && element.attrs) || {};
    const pick = (name) => {
      const declared = attrs[name];
      if (declared && skin.image(declared)) return declared;
      return null;
    };
    return {
      bar: pick('bar_image') || pick('fill_image') || 'scrollbar_bar.bmp',
      thumb: pick('thumb_image') || 'scrollbar_thumb.bmp',
      button: pick('buttons_image') || 'scrollbar_button.bmp',
      align: (attrs.align || 'right').toLowerCase(),
      thumbCenter: parseInt(attrs.thumb_resize_center, 10) || 0,
      thumbTile: attrs.thumb_resize_tile === '1',
      rect: element && element.rect,
    };
  }

  playlistScrollbar(skin, layout, panel, body, totalRows, rowH, rowsVisible) {
    const scale = skin.panelScale(layout, panel);
    const spec = this.scrollbarSpec(skin, layout);
    const barImage = skin.image(spec.bar);
    const thumbImage = skin.image(spec.thumb);
    const buttonImage = skin.image(spec.button);
    const anySkin = barImage || thumbImage || buttonImage;
    let frameW = 8;
    if (buttonImage) frameW = buttonImage.w / 3;
    else if (thumbImage) frameW = thumbImage.w / 3;
    const width = anySkin ? Math.max(7, frameW * scale) : Math.max(7, 9 * scale);
    // 个别皮肤给 <scrollbar> 也写了 position，那就按它的矩形定列位置（3 套）。
    const declared = spec.rect ? skin.mapRect(layout, spec.rect, panel) : null;
    let columnRight = body.x + body.w - 1;
    let columnTop = body.y + 1;
    let columnBottom = body.y + body.h - 1;
    let columnW = width;
    if (declared && declared.w > 2) {
      columnW = Math.min(declared.w, body.w);
      if (spec.align === 'left') columnRight = declared.x + columnW;
      else if (spec.align === 'center') columnRight = declared.x + declared.w / 2 + columnW / 2;
      columnTop = Math.max(body.y, declared.y);
      columnBottom = Math.min(body.y + body.h, declared.y + declared.h);
    } else if (spec.align === 'left') {
      columnRight = body.x + columnW + 1;
    }
    const right = columnRight;
    const top = columnTop;
    const bottom = columnBottom;
    const scrollWidth = columnW;
    let buttonH = width * 0.75;
    if (buttonImage) {
      let fh = buttonImage.h;
      if (fh * 0.5 >= 4) fh *= 0.5;
      buttonH = Math.max(6, fh * scale);
    }
    const geo = {
      width: scrollWidth, x: right - scrollWidth, top, bottom, buttonH,
      barImage, thumbImage, buttonImage, spec,
    };
    if (bottom - top > buttonH * 2 + 2) {
      geo.up = { x: right - scrollWidth, y: top, w: scrollWidth, h: buttonH };
      geo.down = { x: right - scrollWidth, y: bottom - buttonH, w: scrollWidth, h: buttonH };
      geo.track = {
        x: right - scrollWidth, y: top + buttonH, w: scrollWidth,
        h: bottom - buttonH - (top + buttonH),
      };
    } else {
      geo.track = { x: right - scrollWidth, y: top, w: scrollWidth, h: bottom - top };
    }
    // 可见行数必须用列表实际排出来的行数：以前这里按 (body.h-4)/rowH 另算一遍，
    // 和 drawPlaylist 的 gridCount 差 1 行，滚轮滚到底、拖滑块却到不了底。
    const visible = Math.max(1, rowsVisible || Math.floor((body.h - 4) / rowH));
    const maxScroll = Math.max(0, totalRows - visible);
    geo.maxScroll = maxScroll;
    if (maxScroll > 0 && geo.track.h > 6) {
      let thumbH = 22;
      if (thumbImage) thumbH = thumbImage.h * scale;
      thumbH = Math.min(geo.track.h, thumbH);
      const thumbY = geo.track.y + (geo.track.h - thumbH) * (this.app.state.scroll / maxScroll);
      let thumbW = geo.track.w;
      if (thumbImage) thumbW = Math.min(thumbW, (thumbImage.w / 3) * scale);
      geo.thumb = {
        x: geo.track.x + (geo.track.w - thumbW) / 2,
        y: thumbY,
        w: Math.max(6, thumbW),
        h: thumbH,
      };
    }
    return geo;
  }

  drawPlaylistScrollbar(geo, panel) {
    const skin = this.app.skin;
    const ctx = this.ctx;
    const { barImage, thumbImage, buttonImage } = geo;
    if (geo.track.h < 4 || geo.width < 3) return;

    if (barImage) {
      // 槽底是一张 13x6 的小图，客户端是平铺的；拉成一条会把浅色放成一块白板。
      const colNative = Math.max(barImage.w, thumbImage ? thumbImage.w / 3 : 0, buttonImage ? buttonImage.w / 3 : 0);
      const s = colNative > 0 ? geo.width / colNative : 1;
      const barW = Math.min(geo.track.w, barImage.w * s);
      ctx.save();
      ctx.beginPath();
      ctx.rect(geo.track.x, geo.track.y, geo.track.w, geo.track.h);
      ctx.clip();
      const bx = geo.track.x + (geo.track.w - barW) / 2;
      const pat = ctx.createPattern(barImage.img, 'repeat');
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(bx, geo.track.y, barW, geo.track.h);
      } else {
        ctx.drawImage(barImage.img, bx, geo.track.y, barW, geo.track.h);
      }
      ctx.restore();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(geo.track.x, geo.track.y, geo.track.w, geo.track.h);
    }

    if (buttonImage) {
      const fw = buttonImage.w / 3;
      const twoRows = buttonImage.h * 0.5 >= 4;
      const fh = buttonImage.h / (twoRows ? 2 : 1);
      if (geo.up) ctx.drawImage(buttonImage.img, 0, 0, fw, fh, geo.up.x, geo.up.y, geo.up.w, geo.up.h);
      if (geo.down) {
        if (twoRows) {
          ctx.drawImage(buttonImage.img, 0, fh, fw, fh, geo.down.x, geo.down.y, geo.down.w, geo.down.h);
        } else {
          ctx.save();
          ctx.translate(geo.down.x + geo.down.w / 2, geo.down.y + geo.down.h / 2);
          ctx.rotate(Math.PI);
          ctx.drawImage(buttonImage.img, 0, 0, fw, fh, -geo.down.w / 2, -geo.down.h / 2, geo.down.w, geo.down.h);
          ctx.restore();
        }
      }
    }

    if (geo.thumb) {
      // 拖动滑块时 pressedTag 是空的（滑块不是按钮），按下态要看 drag.kind
      const dragging = this.app.pointer.drag && this.app.pointer.drag.kind === 'thumb';
      const state = this.app.pointer.hoverTag === 'scrollthumb' ? (dragging ? 2 : 1) : (dragging ? 2 : 0);
      if (thumbImage) {
        const f = sliderFrame(thumbImage, state);
        const center = geo.spec ? geo.spec.thumbCenter : 0;
        if (center > 0 && f.sh > center * 2 && geo.thumb.h > f.sh * 0.9) {
          // thumb_resize_center：滑块图是九宫格，两端各 center 像素不拉伸，中间拉长/平铺。
          const scaleY = geo.thumb.h / f.sh;
          const cap = Math.max(1, Math.round(center * scaleY));
          const midSrc = f.sh - center * 2;
          ctx.drawImage(thumbImage.img, f.sx, f.sy, f.sw, center,
            geo.thumb.x, geo.thumb.y, geo.thumb.w, cap);
          ctx.drawImage(thumbImage.img, f.sx, f.sy + center, f.sw, midSrc,
            geo.thumb.x, geo.thumb.y + cap, geo.thumb.w, geo.thumb.h - cap * 2);
          ctx.drawImage(thumbImage.img, f.sx, f.sy + f.sh - center, f.sw, center,
            geo.thumb.x, geo.thumb.y + geo.thumb.h - cap, geo.thumb.w, cap);
        } else {
          ctx.drawImage(thumbImage.img, f.sx, f.sy, f.sw, f.sh, geo.thumb.x, geo.thumb.y, geo.thumb.w, geo.thumb.h);
        }
      } else {
        ctx.fillStyle = rgba(skin.palette.accent);
        ctx.fillRect(geo.thumb.x, geo.thumb.y, geo.thumb.w, geo.thumb.h);
      }
      this.pushHit({ kind: 'scrollthumb', x: geo.thumb.x, y: geo.thumb.y, w: geo.thumb.w, h: geo.thumb.h, geo });
    }
    if (geo.up) this.pushHit({ kind: 'scrollup', x: geo.up.x, y: geo.up.y, w: geo.up.w, h: geo.up.h });
    if (geo.down) this.pushHit({ kind: 'scrolldown', x: geo.down.x, y: geo.down.y, w: geo.down.w, h: geo.down.h });
  }

  // ------------------------------------------------------------ 歌词
  drawLyric(panel) {
    const app = this.app;
    const skin = app.skin;
    const layout = skin.layout('lyric');
    if (!layout) return;
    this.drawPanelBackground(layout, panel);
    this.pushHit({ kind: 'panel', panel: 'lyric', x: panel.x, y: panel.y, w: panel.w, h: panel.h });

    const titleEl = skin.el(layout, 'title');
    if (titleEl && titleEl.rect) {
      const titleBox = skin.mapRect(layout, titleEl.rect, panel);
      if (titleBox.x < 6) titleBox.x = 6 + (layout.resize && layout.resize.left ? Math.min(8, layout.resize.left / 2) : 0);
      this.drawPlate(titleEl.attrs.image, titleBox, titleEl.attrs.align || 'center');
    }
    this.drawButton('lyric', layout, 'close', panel, { action: 'hide' });
    this.drawButton('lyric', layout, 'ontop', panel, { on: app.state.onTop });
    this.drawButton('lyric', layout, 'desklrc', panel, { on: app.state.deskLyric });
    this.drawWindowIcon(layout, panel);

    const bodyEl = skin.el(layout, 'lyric');
    const body = bodyEl && bodyEl.rect
      ? skin.mapRect(layout, bodyEl.rect, panel)
      : { x: panel.x + 8, y: panel.y + 30, w: panel.w - 16, h: panel.h - 38 };
    // 客户端 LyricTextArea：文字区不许越过面板右边/下边 6px。
    body.w = Math.min(body.w, panel.x + panel.w - 6 - body.x);
    body.h = Math.min(body.h, panel.y + panel.h - 6 - body.y);

    const colors = skin.colors.lyric;
    const ctx = this.ctx;
    if (colors.bg) {
      ctx.fillStyle = rgba(colors.bg);
      ctx.fillRect(body.x, body.y, body.w, body.h);
    }
    // <mini_border left_top_color right_bottom_color>：歌词字区外面那圈 1px 渐变描边
    // （40 套皮肤写了），以前直接画一条白色半透明线代替。
    const borderEl = skin.el(layout, 'mini_border');
    if (borderEl && body.w > 2 && body.h > 2) {
      const from = borderEl.attrs.left_top_color ? rgbOf(borderEl.attrs.left_top_color) : null;
      const to = borderEl.attrs.right_bottom_color ? rgbOf(borderEl.attrs.right_bottom_color) : null;
      if (from || to) {
        const grad = ctx.createLinearGradient(body.x, body.y, body.x + body.w, body.y + body.h);
        grad.addColorStop(0, cssRgb(from || to));
        grad.addColorStop(1, cssRgb(to || from));
        ctx.save();
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1;
        ctx.strokeRect(body.x - 0.5, body.y - 0.5, body.w + 1, body.h + 1);
        ctx.restore();
      }
    }
    const lines = app.lyricLines;
    // 和 app.lyricIndex 用同一条时间轴：带歌词偏移，否则高亮行与逐字进度会差半个字。
    const time = app.audio.position + (app.lyricOffset || 0);
    const index = app.lyricIndex;
    if (body.h < 8 || body.w <= (lines.length ? 20 : 16)) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(body.x, body.y, body.w, body.h);
    ctx.clip();

    // 字号照客户端 LyricBodyPx：列表字号 / 歌词字号取大者，下限 12，不随面板拉伸。
    const declaredList = skin.colors.list && skin.colors.list.px > 0 ? skin.colors.list.px : 0;
    const declaredLyric = colors.px > 0 ? colors.px : 0;
    const px = Math.max(12, Math.round(Math.max(declaredList, declaredLyric)));
    const face = colors.face || (skin.colors.list && skin.colors.list.face) || 'Microsoft YaHei';
    const plate = this.plateColor(layout, bodyEl && bodyEl.rect ? bodyEl.rect : null);
    const base = plate || [12, 14, 18];
    const textRgb = colors.text ? rgbOf(colors.text) : inkOn([150, 185, 210], plate);
    const hlRgb = colors.highlight ? rgbOf(colors.highlight) : inkOn(skin.palette.accent, plate);
    const css = (c) => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;

    // 字格高度用真实字体度量（客户端 CaptionCellHeight），行距 = 字格 × 1.45 + 皮肤声明的
    // 额外行距（Lyric.xml 没写时按客户端默认留 4px），行框 = 字格 + min(4, 字格 × 0.22)。
    ctx.font = `${px}px ${fontStack(face)}`;
    let cell = px;
    const measured = ctx.measureText('测Ag');
    if (measured.fontBoundingBoxAscent != null && measured.fontBoundingBoxDescent != null) {
      cell = Math.max(px, Math.round(measured.fontBoundingBoxAscent + measured.fontBoundingBoxDescent));
    } else {
      cell = Math.max(px, Math.round(px * 1.35));
    }
    const height = cell;
    const lineGap = colors.lineGap > 0 ? colors.lineGap : 4;
    const gap = height * 1.45 + lineGap;
    const rowHeight = height + Math.min(4, height * 0.22);
    const inset = Math.min(4, body.h * 0.08);

    if (!lines.length) {
      const idle = app.getTitle();
      if (idle) {
        // 客户端：字号 max(10, min(px, 框高 × 0.72))，框高 = 字号 × 1.6，居中并自动缩到框宽。
        const size = Math.max(10, Math.min(px, body.h * 0.72));
        const box = { x: body.x + 8, y: body.y + (body.h - size * 1.6) / 2, w: body.w - 16, h: size * 1.6 };
        let drawPx = size;
        ctx.font = `${Math.round(drawPx)}px ${fontStack(face)}`;
        while (drawPx > size * 0.6 && ctx.measureText(idle).width > box.w) {
          drawPx -= 1;
          ctx.font = `${Math.round(drawPx)}px ${fontStack(face)}`;
        }
        ctx.fillStyle = css(textRgb);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(idle, box.x + box.w / 2, box.y + box.h / 2);
      }
      ctx.restore();
      return;
    }

    // 上下各放几行：按行距能塞几行算，最多 3 行。
    const half = clamp(Math.floor((body.h / gap - 1) / 2), 0, 3);
    if (app.debug) {
      this.ctx.canvas.dataset.lyricGeo =
        `body=${body.x},${body.y},${body.w},${body.h} px=${px} height=${height} gap=${gap.toFixed(1)} rowH=${rowHeight} half=${half}`;
    }
    const target = index < 0 ? 0 : index;
    app.lyricScroll = app.lyricScroll == null ? target : app.lyricScroll + (target - app.lyricScroll) * 0.18;

    ctx.textBaseline = 'middle';
    const debugRows = app.debug ? [] : null;
    let translationSpace = 0;
    const centerY = body.y + (body.h - rowHeight) / 2;

    for (let offset = -half; offset <= half; offset++) {
      // 用小数行号算 y：以前 Math.round 之后逐帧取整，滚动时是一跳一跳的
      const i = Math.round(app.lyricScroll) + offset;
      if (i < 0 || i >= lines.length) continue;
      const y = centerY + (offset + (app.lyricScroll - Math.round(app.lyricScroll))) * gap + translationSpace;
      // 邻行必须整行落在面板内，否则不画（客户端同款：WMP10 那种窄条只留当前行）
      if (offset !== 0 && (y < body.y + inset || y + rowHeight > body.y + body.h - inset)) continue;
      const line = lines[i];
      const isCurrent = i === index;
      const row = { x: body.x + 10, y, w: body.w - 20, h: rowHeight };
      const cy = y + rowHeight / 2;

      ctx.save();
      ctx.beginPath();
      ctx.rect(row.x, row.y, row.w, row.h);
      ctx.clip();

      if (isCurrent) {
        // 当前行亮一档：客户端把高亮色朝白混 15%
        const active = mixColor(hlRgb, [255, 255, 255], 0.15);
        let drawPx = px;
        ctx.font = `${drawPx}px ${fontStack(face)}`;
        let width = ctx.measureText(line.text).width;
        // 长句自动缩字号，缩到 60% 还放不下才走马灯
        if (width > row.w - 2) {
          let fitted = px;
          while (fitted > px * 0.6 && ctx.measureText(line.text).width > row.w - 2) fitted -= 1;
          if (fitted > px * 0.6 + 0.5) {
            drawPx = fitted;
            ctx.font = `${drawPx}px ${fontStack(face)}`;
            width = ctx.measureText(line.text).width;
          }
        }
        if (width > row.w - 2) {
          const elapsed = Math.max(0, time - line.time);
          const off = marqueeOffset(width, row.w, elapsed, 0.9, 24);
          ctx.textAlign = 'left';
          ctx.fillStyle = css(active);
          ctx.fillText(line.text, row.x - off, cy);
        } else if (line.text) {
          // 卡拉OK：未唱部分 = 高亮色朝底板混 62%，已唱部分按进度裁出来
          const progress = lyricProgress(lines, index, time);
          ctx.textAlign = 'center';
          ctx.fillStyle = css(mixColor(active, base, 0.62));
          ctx.fillText(line.text, row.x + row.w / 2, cy);
          ctx.save();
          ctx.beginPath();
          ctx.rect(row.x, row.y, width * progress, row.h);
          ctx.clip();
          ctx.fillStyle = css(active);
          ctx.fillText(line.text, row.x + row.w / 2, cy);
          ctx.restore();
        }
      } else {
        // 非当前行：颜色朝底板混，越远越淡（客户端 0.16 × |offset|，上限 0.55），不叠透明度。
        ctx.font = `${px}px ${fontStack(face)}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = css(mixColor(textRgb, base, Math.min(0.55, 0.16 * Math.abs(offset))));
        ctx.fillText(line.text, row.x + row.w / 2, cy);
      }
      if (debugRows) debugRows.push(`${i}@${Math.round(y)}+${Math.round(ctx.measureText(line.text).width)}`);
      ctx.restore();
      // 点击歌词行要跳到"这一行真正开始唱"的位置：行时间是文件时间，
      // 播放位置是「文件时间 - 用户偏移」，直接拿 line.time 当播放位置会差一个偏移量。
      this.pushHit({ kind: 'lyricline', index: i, time: Math.max(0, line.time - (app.lyricOffset || 0)), x: row.x, y: row.y, w: row.w, h: row.h });

      // 译文只跟当前行，画在行框下方；画得下才画，并把后续行整体下推。
      if (offset === 0 && line.translation) {
        const sub = Math.max(7, Math.round(px * 0.74));
        ctx.font = `${sub}px ${fontStack(face)}`;
        const subCell = (() => {
          const m = ctx.measureText('测Ag');
          return m.fontBoundingBoxAscent != null ? Math.round(m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) : sub;
        })();
        const h = Math.max(subCell + 1, Math.round(px));
        if (y + height * 0.98 + h <= body.y + body.h - inset) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(row.x, y + height * 0.98, row.w, h);
          ctx.clip();
          ctx.textAlign = 'center';
          ctx.fillStyle = css(mixColor(hlRgb, base, 0.35));
          ctx.fillText(line.translation, row.x + row.w / 2, y + height * 0.98 + h / 2);
          ctx.restore();
          translationSpace = h;
        }
      }
    }
    if (debugRows) this.ctx.canvas.dataset.lyricRows = debugRows.join(' ');
    ctx.restore();
  }

  alphaColor(color, alpha) {
    if (typeof color === 'string' && color.startsWith('rgba')) {
      return color.replace(/[\d.]+\)$/, String(alpha) + ')');
    }
    return color;
  }

  // 圆角矩形路径（只负责 beginPath，填充/描边交给调用方）
  roundRect(x, y, w, h, r) {
    const ctx = this.ctx;
    const radius = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  // ------------------------------------------------------------ 均衡器
  drawEq(panel) {
    const app = this.app;
    const skin = app.skin;
    const layout = skin.layout('eq');
    if (!layout) return;
    this.drawPanelBackground(layout, panel);
    this.pushHit({ kind: 'panel', panel: 'eq', x: panel.x, y: panel.y, w: panel.w, h: panel.h });

    // 均衡器标题牌（10 套皮肤写了 title）。
    const titleEl = skin.el(layout, 'title');
    if (titleEl && titleEl.rect) {
      const titleBox = skin.mapRect(layout, titleEl.rect, panel);
      if (titleBox.x < 6) titleBox.x = 6 + (layout.resize && layout.resize.left ? Math.min(8, layout.resize.left / 2) : 0);
      if (titleEl.attrs.image) this.drawPlate(titleEl.attrs.image, titleBox, titleEl.attrs.align || 'center');
    }
    this.drawWindowIcon(layout, panel);

    this.drawButton('eq', layout, 'enabled', panel, { on: app.audio.eqOn });
    this.drawButton('eq', layout, 'reset', panel, { action: 'eqreset' });
    this.drawButton('eq', layout, 'profile', panel, { action: 'eqprofile' });
    this.drawButton('eq', layout, 'close', panel, { action: 'hide' });

    if (skin.el(layout, 'balance')) {
      this.drawSlider('eq', layout, 'balance', panel, (app.audio.balance + 100) / 200, { centerOut: true });
    }
    if (skin.el(layout, 'surround')) {
      this.drawSlider('eq', layout, 'surround', panel, app.audio.surround / 100, {});
    }
    if (skin.el(layout, 'preamp')) {
      this.drawSlider('eq', layout, 'preamp', panel, (app.audio.preamp + 12) / 24, { vertical: true, centerOut: true });
    }

    const factor = skin.el(layout, 'eqfactor');
    if (factor && factor.rect) {
      const step = Math.max(1, factor.rect.width + Math.max(0, layout.eqInterval));
      const ctx = this.ctx;
      for (let i = 0; i < 10; i++) {
        const rect = { ...factor.rect };
        rect.left += i * step;
        rect.right += i * step;
        if (rect.right > layout.width) break;
        const ratio = (app.audio.bands[i] + 12) / 24;
        this.drawSlider('eq', layout, 'eqfactor', panel, ratio, {
          vertical: true, centerOut: true, rectOverride: rect, bandIndex: i,
        });
        if (!app.audio.eqOn) {
          const box = skin.mapRect(layout, rect, panel);
          ctx.fillStyle = 'rgba(4,6,12,0.55)';
          ctx.fillRect(box.x, box.y, box.w, box.h);
        }
      }
    }
  }

  // ------------------------------------------------------------ 迷你条
  drawMini(panel) {
    const app = this.app;
    const skin = app.skin;
    const layout = skin.layout('mini');
    if (!layout) return;
    this.drawPanelBackground(layout, panel);
    this.pushHit({ kind: 'panel', panel: 'mini', x: panel.x, y: panel.y, w: panel.w, h: panel.h });

    // 迷你条在 XML 里其实声明了一整套控件：icon(115)、visual(48)、volume(23)、
    // playlist(12)、equalizer/stereo/status/browser 各 1~2 套。以前只画了按钮，
    // 音量推子和「切回列表」按钮都点不到。
    this.drawWindowIcon(layout, panel);

    const visualEl = skin.el(layout, 'visual');
    if (visualEl && visualEl.rect) {
      const box = skin.mapRect(layout, visualEl.rect, panel);
      this.drawVisual(box, 'mini');
    }

    const playTag = app.state.playing && !app.audio.paused ? 'pause' : 'play';
    this.drawButton('mini', layout, 'prev', panel);
    this.drawButton('mini', layout, playTag, panel, { action: 'toggle' });
    this.drawButton('mini', layout, 'next', panel);
    this.drawButton('mini', layout, 'stop', panel);
    this.drawButton('mini', layout, 'open', panel);
    this.drawButton('mini', layout, 'mute', panel, { on: app.audio.muted });
    // 迷你条上的三颗窗口键各有语义：回到完整播放器 / 收进任务栏 / 退出程序。
    // 以前它们全被绑成 compact，点"关闭"只是把迷你条又切回迷你模式，看着像按键失灵。
    this.drawButton('mini', layout, 'minimode', panel, { action: 'compact' });
    this.drawButton('mini', layout, 'minimize', panel, { action: 'minwin' });
    this.drawButton('mini', layout, 'exit', panel, { action: 'exit' });
    this.drawButton('mini', layout, 'close', panel, { action: 'exit' });
    this.drawButton('mini', layout, 'lyric', panel, { on: app.state.showLyric });
    this.drawButton('mini', layout, 'playlist', panel, { on: app.state.showList });
    this.drawButton('mini', layout, 'equalizer', panel, { on: app.state.showEq });
    this.drawButton('mini', layout, 'browser', panel);

    const volumeEl = skin.el(layout, 'volume');
    if (volumeEl) {
      const vertical = volumeEl.attrs.vertical != null
        ? !(volumeEl.attrs.vertical === '0' || volumeEl.attrs.vertical === 'false')
        : volumeEl.rect.height > volumeEl.rect.width;
      this.drawSlider('mini', layout, 'volume', panel, app.audio.volume / 100, { vertical });
    }

    const stereoEl = skin.el(layout, 'stereo');
    if (stereoEl && stereoEl.rect) {
      const box = skin.mapRect(layout, stereoEl.rect, panel);
      const scale = skin.panelScale(layout, panel);
      const size = Math.max(8, (stereoEl.attrs.font_size ? parseFloat(stereoEl.attrs.font_size) : 10) * scale);
      const color = cssRgb(inkOn(stereoEl.attrs.color || stereoEl.attrs.color2 || '#cfe8ff', this.plateFor(stereoEl, layout)), 1);
      this.drawCaptionFit('立体声', box, size, color, stereoEl.attrs.align || 'right', stereoEl.attrs.font);
    }
    const statusEl = skin.el(layout, 'status');
    if (statusEl && statusEl.rect) {
      const box = skin.mapRect(layout, statusEl.rect, panel);
      const scale = skin.panelScale(layout, panel);
      const size = Math.max(8, (statusEl.attrs.font_size ? parseFloat(statusEl.attrs.font_size) : 10) * scale);
      const color = cssRgb(inkOn(statusEl.attrs.color || statusEl.attrs.color2 || '#dfe9f5', this.plateFor(statusEl, layout)), 1);
      const state = app.state.playing ? (app.audio.paused ? '暂停' : '播放') : '就绪';
      this.drawCaptionFit(state, box, size, color, statusEl.attrs.align || 'right', statusEl.attrs.font);
    }

    const ledEl = skin.el(layout, 'led');
    if (ledEl && ledEl.rect) {
      const box = skin.mapRect(layout, ledEl.rect, panel);
      const text = app.ledText();
      if (!this.drawLed(layout, ledEl, box, panel, text)) {
        this.drawText(text, box, 9, cssRgb(skin.palette.accent), 'right', 'center');
      }
    }
    // 迷你模式的歌词不再「挂一条尾巴在窗口右边」：那条尾巴会把 window 撑宽、
    // 还会盖到旁边的窗口上。皮肤里 mini_window 本来就留了标题/信息槽位
    // （<lyric position="…"/> 是歌词开关按钮，标题走 info/led），歌词直接画在信息槽里。
    // mini_window 里的信息槽：多数皮肤叫 info，少数只有 title，两者取到一个即可
    const infoEl = skin.el(layout, 'info') || skin.el(layout, 'title');
    const lyricText = app.state.showLyric ? this.miniLyricText() : '';
    if (infoEl) {
      const box = skin.mapRect(layout, infoEl.rect, panel);
      const scale = skin.panelScale(layout, panel);
      let size = (infoEl.attrs.font_size ? parseFloat(infoEl.attrs.font_size) : 11) * scale;
      if (box.h > 4) size = Math.min(size, box.h - 2);
      const px = Math.max(8, Math.round(size));
      const plate = this.plateFor(infoEl, layout);
      const color = lyricText
        ? cssRgb(inkOn(skin.colors.lyric.highlight || skin.palette.accent, plate), 1)
        : cssRgb(inkOn(infoEl.attrs.color || infoEl.attrs.clolor || '#e8f2ff', plate), 1);
      this.drawMarquee(lyricText || app.getTitle(), box, px, color, infoEl.attrs.font || '', app.clock * 40, 0);
    }
    if (skin.el(layout, 'progress')) {
      const duration = app.audio.duration;
      this.drawSlider('mini', layout, 'progress', panel, duration > 0 ? app.audio.position / duration : 0, {});
    }

    // 迷你条上没留信息槽位的皮肤（119 套里有 63 套）：整条画歌词会压在按钮和推子上。
    // 这里把已经登记的热区（按钮/推子/进度/频谱）当作"被占用的横段"，找最宽的一段空白，
    // 空白太窄就不画——宁可没有歌词，也不要在按钮上糊一层字。
    if (lyricText && !infoEl) {
      const box = this.miniFreeBox(panel);
      if (box) {
        this.drawMarquee(lyricText, box, Math.max(9, Math.min(13, Math.round(panel.h * 0.42))),
          cssRgb(skin.colors.lyric.highlight || skin.palette.accent, 1), skin.colors.lyric.face || '', app.clock * 40, 0);
      }
    }
    // 右侧歌词条：皮肤贴图外多出来的一段（和客户端 QYMusic 迷你条右侧那条一致）
    this.drawMiniLyricStrip(panel, skin);
  }

  // 迷你条右侧的歌词条（照客户端 QYMusic app.cpp::DrawMiniLyricStrip）：
  // 一整块底色，一行字居中；当前行逐字染色，长句折返滚动；没词时显示「歌手 - 歌名」。
  // 颜色跟皮肤 Lyric.xml 声明走（底板/正文/高亮），没声明就按主题色派生，再做对比度修正。
  drawMiniLyricStrip(panel, skin) {
    const app = this.app;
    const stripW = app.miniLyricStripWidth ? app.miniLyricStripWidth() : 0;
    if (!(stripW > 0.5)) return;
    const strip = { x: panel.x + panel.w, y: panel.y, w: stripW, h: panel.h };
    // 整条歌词条都是空白区：拖动移动迷你条窗口，双击回完整模式
    this.pushHit({ kind: 'panel', panel: 'mini', x: strip.x, y: strip.y, w: strip.w, h: strip.h });
    const ctx = this.ctx;
    const ly = (skin.colors && skin.colors.lyric) || {};
    let plate; let ink; let hot;
    if (ly.bg || ly.text || ly.highlight) {
      plate = ly.bg ? rgbOf(ly.bg) : [49, 71, 91];
      ink = ly.text ? rgbOf(ly.text) : [139, 186, 198];
      hot = ly.highlight ? rgbOf(ly.highlight) : [234, 245, 252];
    } else {
      const accent = rgbOf(skin.palette.accent || [240, 150, 40]);
      plate = mixColor(mixColor(accent, [16, 22, 30], 0.45), [0, 0, 0], 0.35);
      ink = mixColor(accent, [255, 255, 255], 0.45);
      hot = [255, 255, 255];
    }
    // 近黑底配深字之类对不上的组合：按对比度把字翻亮/压暗，色相不动
    ink = inkOn(ink, plate);
    hot = inkOn(hot, plate);
    const lightPlate = lumaOf(plate) > 140;

    ctx.save();
    ctx.fillStyle = cssRgb(plate);
    ctx.fillRect(strip.x, strip.y, strip.w, strip.h);
    // 上下各一道 1px 明暗边，左侧贴迷你条处一道分隔线
    ctx.fillStyle = lightPlate ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.15)';
    ctx.fillRect(strip.x, strip.y, strip.w, 1);
    ctx.fillStyle = lightPlate ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.22)';
    ctx.fillRect(strip.x, strip.y + strip.h - 1, strip.w, 1);
    ctx.fillStyle = lightPlate ? 'rgba(0,0,0,0.18)' : 'rgba(168,206,226,0.27)';
    ctx.fillRect(strip.x, strip.y, 1, strip.h);

    // 字号夹在 10~13px；字框按字格高给，别用字号当高度（汉字会切头切尾）
    const px = Math.round(clamp(strip.h * 0.5, 10, 13));
    const face = ly.face || '';
    ctx.font = `${px}px ${fontStack(face)}`;
    const box = {
      x: strip.x + 7,
      y: strip.y + (strip.h - px * 1.62) / 2,
      w: Math.max(4, strip.w - 11),
      h: px * 1.62,
    };
    const lines = app.lyricLines || [];
    let text = '';
    let karaoke = false;
    let progress = 0;
    if (lines.length) {
      let index = app.lyricIndex;
      if (index < 0) index = 0;
      if (index >= lines.length) index = lines.length - 1;
      text = (lines[index] && lines[index].text) || '';
      karaoke = app.lyricIndex >= 0;
      if (karaoke) {
        const time = app.audio.position + (app.lyricOffset || 0);
        progress = lyricProgress(lines, app.lyricIndex, time);
      }
    } else {
      // 没词就显示「歌手 - 歌名」，没有曲目再退回程序名
      text = app.getTitle() || '';
    }
    if (!text) text = '千千静听';

    const width = ctx.measureText(text).width;
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    ctx.beginPath();
    ctx.rect(box.x, strip.y, box.w, strip.h);
    ctx.clip();
    ctx.textBaseline = 'middle';
    if (width > box.w) {
      // 长句整句左右折返滚动；这时候不做逐字染色，否则滚动和染色叠一起只会更糊
      const off = marqueeOffset(width, box.w, app.clock || 0, 0.9, 24);
      ctx.textAlign = 'left';
      ctx.fillStyle = cssRgb(ink);
      ctx.fillText(text, box.x + (box.w - width) / 2 - off, cy);
    } else if (karaoke) {
      // 未唱部分用正文色，已唱部分按进度从左往右裁出来用高亮色
      ctx.textAlign = 'center';
      ctx.fillStyle = cssRgb(ink);
      ctx.fillText(text, cx, cy);
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - width / 2, strip.y, width * clamp(progress, 0, 1), strip.h);
      ctx.clip();
      ctx.fillStyle = cssRgb(hot);
      ctx.fillText(text, cx, cy);
      ctx.restore();
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = cssRgb(ink);
      ctx.fillText(text, cx, cy);
    }
    ctx.restore();
  }

  // 在迷你条里找一段没有被按钮/推子占用的横向空白（返回 null 表示没有可用位置）
  miniFreeBox(panel) {
    const used = [];
    for (const hit of this.hits) {
      if (hit.kind === 'panel') continue;
      if (hit.panel && hit.panel !== 'mini') continue;
      if (!hit.w || !hit.h) continue;
      used.push([hit.x, hit.x + hit.w]);
    }
    used.sort((a, b) => a[0] - b[0]);
    let best = null;
    let cursor = panel.x + 4;
    const right = panel.x + panel.w - 4;
    for (const [l, r] of used) {
      if (l > cursor) {
        const gap = l - cursor;
        if (!best || gap > best.w) best = { x: cursor, w: gap };
      }
      cursor = Math.max(cursor, r);
    }
    if (right > cursor) {
      const gap = right - cursor;
      if (!best || gap > best.w) best = { x: cursor, w: gap };
    }
    if (!best || best.w < 56) return null;
    return { x: best.x, y: panel.y + 3, w: best.w - 4, h: Math.max(10, panel.h - 6) };
  }

  // 迷你条要显示的当前歌词（没有歌词时退回曲名，由 drawMini 那边决定画什么）
  miniLyricText() {
    const app = this.app;
    const lines = app.lyricLines;
    const index = app.lyricIndex;
    if (lines.length && index >= 0 && lines[index] && lines[index].text) return lines[index].text;
    return '';
  }

  // ------------------------------------------------------------ 文本工具
  drawText(text, box, px, color, align = 'left', baseline = 'middle', face = '') {
    if (!text || box.w <= 2) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.font = `${px}px ${fontStack(face)}`;
    const vs = baseline === 'center' ? 'middle' : baseline;
    ctx.textAlign = align;
    ctx.textBaseline = vs;
    ctx.fillStyle = color;
    const x = align === 'right' ? box.x + box.w : (align === 'center' ? box.x + box.w / 2 : box.x);
    const y = vs === 'middle' ? box.y + box.h / 2 : box.y;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  drawMarquee(text, box, px, color, face, offset, delay) {
    if (!text || box.w <= 2) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    ctx.clip();
    ctx.font = `${px}px ${fontStack(face)}`;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    const width = ctx.measureText(text).width;
    const y = box.y + box.h / 2;
    if (width <= box.w) {
      ctx.textAlign = 'left';
      ctx.fillText(text, box.x + 1, y);
    } else {
      const span = width + 42;
      const shift = (offset + delay) % span;
      ctx.textAlign = 'left';
      ctx.fillText(text, box.x + 1 - shift, y);
      ctx.fillText(text, box.x + 1 - shift + span, y);
    }
    ctx.restore();
  }

  // 逐字裁剪以前是从尾往前一个字一个字量，长标题一帧要量上百次。
  // 宽度对字符数单调，二分就够了。
  clipText(text, maxWidth) {
    const ctx = this.ctx;
    if (maxWidth <= 0) return '';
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
}
