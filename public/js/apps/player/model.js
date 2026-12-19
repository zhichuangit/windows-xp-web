// 皮肤模型：把皮肤清单变成可以绘制的对象。
// 清单有两种来源：纯静态模式下由浏览器端的 skn-parser.js 现场解析 .skn；
// 旧的 manifest + URL 清单也仍然兼容。
// 摆位规则逐条对应客户端 src/ui/skin_placement.cpp —— 那些特判是拿 143 套皮肤试出来的。
import { loadSkinPackage } from './skn-parser.js';

export class SkinModel {
  constructor(manifest, assetLoader = null) {
    this.m = manifest;
    this.id = manifest.id;
    this.assetLoader = assetLoader;
    this.images = new Map();
    this.pending = new Map();
  }

  // 整个解析过程带超时：.skn 下载、解压、位图解码任何一步卡住都不能让播放器初始化一直挂着。
  static async load(id, timeout = 15000) {
    const controller = new AbortController();
    let timer = 0;
    const timeoutTask = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('皮肤解析超时'));
      }, timeout);
    });
    let parsed;
    try {
      // 超时后 loadSkinPackage 仍可能继续跑完，结果直接丢弃即可。
      parsed = await Promise.race([
        loadSkinPackage(id, { signal: controller.signal }),
        timeoutTask,
      ]);
    } catch (err) {
      if (err && err.name === 'AbortError') throw new Error('皮肤解析超时');
      if (err && err.message) throw new Error(err.message);
      throw new Error('皮肤解析失败');
    } finally {
      clearTimeout(timer);
    }
    if (parsed.manifest.error) throw new Error(parsed.manifest.error);
    const model = new SkinModel(parsed.manifest, parsed.loadBitmap || null);
    await model.preload();
    return model;
  }

  get name() { return this.m.name; }
  get palette() { return this.m.palette; }
  get colors() { return this.m.colors; }
  get windowRects() { return this.m.windowRects; }
  get visual() { return this.m.visual || {}; }

  layout(key) { return this.m.windows[key] || null; }

  has(key) { return !!this.m.windows[key]; }

  // 素材名 → URL。清单里登记过的直接用；没登记的做一次状态后缀回退（xxx_selected → xxx），
  // 再没有就返回 null。
  // 以前没登记的名字也会硬拼一个 URL 去请求，结果 143 套皮肤里有一堆
  // playlist_selected.bmp / eq_fill.bmp / icon.ico 的 404，每个还因为重试请求两次。
  assetUrl(name) {
    if (!name) return null;
    const key = String(name).replace(/\\/g, '/').toLowerCase();
    const direct = this.m.assets[key];
    if (direct) return direct;
    const alt = key.replace(/_(selected|down|over|pressed|disabled|focus|hover)(\.[a-z0-9]+)$/, '$2');
    if (alt !== key && this.m.assets[alt]) return this.m.assets[alt];
    return null;
  }

  image(name) {
    if (!name) return null;
    return this.images.get(String(name).replace(/\\/g, '/').toLowerCase()) || null;
  }

  // 只要“名字对得上”的素材，不要 assetUrl 的状态后缀回退。
  // 起因：Let's Seven 声明了 selected_image="playlist_selected.bmp" 但包里根本没这张图，
  // 回退规则把 _selected 去掉命中 playlist.bmp（工具栏里 4 帧 "PL" 图标条 80×15），
  // 于是选中行被拉成一排巨大的 "PL" 压在歌名上。
  imageExact(name) {
    if (!name) return null;
    const entry = this.image(name);
    return entry && entry.exact !== false ? entry : null;
  }

  // 失败结果只缓存一次、且允许重试一轮：偶发的位图解码失败时不能把 null 永久记下来，
  // 否则这套皮肤整场都缺图，只有刷新页面才能恢复。
  loadImage(name, attempt = 0) {
    if (name == null || name === '') return Promise.resolve(null);
    const key = String(name).replace(/\\/g, '/').toLowerCase();
    const cached = this.images.get(key);
    if (cached) return Promise.resolve(cached);
    if (this.pending.has(key)) return this.pending.get(key);
    const direct = this.m.assets[key];
    const alt = key.replace(/_(selected|down|over|pressed|disabled|focus|hover)(\.[a-z0-9]+)$/, '$2');
    // 清单里没这张图：直接判空，不再发起请求。
    const resolved = direct ? key : (alt !== key && this.m.assets[alt] ? alt : null);
    if (!resolved) {
      this.images.set(key, null);
      return Promise.resolve(null);
    }
    const exact = resolved === key;
    const task = (async () => {
      try {
        let loaded;
        if (this.assetLoader) {
          // 纯静态：位图已经在浏览器内存里解码并抠过色，这里只转成可绘制的 ImageBitmap。
          loaded = await this.assetLoader(resolved);
        } else {
          // 兼容旧清单：assets 里存的是可直接加载的 URL。
          loaded = await loadImageViaUrl(this.m.assets[resolved]);
        }
        if (!loaded || !loaded.img || !loaded.w || !loaded.h) throw new Error('位图为空');
        const entry = { img: loaded.img, w: loaded.w, h: loaded.h, exact };
        this.images.set(key, entry);
        this.pending.delete(key);
        return entry;
      } catch {
        this.pending.delete(key);
        if (attempt < 1) return this.loadImage(name, attempt + 1);
        this.images.set(key, null);
        return null;
      }
    })();
    this.pending.set(key, task);
    return task;
  }

  // 预载：四块窗体背景 + 里面用到的所有贴图 + 常用图标条。
  async preload() {
    const names = new Set();
    const add = (name) => { if (name) names.add(name); };
    for (const key of ['player', 'playlist', 'lyric', 'eq', 'mini', 'desklrc', 'browser']) {
      const layout = this.layout(key);
      if (!layout) continue;
      add(layout.background);
      add(layout.icon);
      for (const element of Object.values(layout.elements)) {
        add(element.attrs.image);
        // 桌面歌词条上的窗口图标只有 icon 属性
        add(element.attrs.icon);
        for (const [name, value] of Object.entries(element.attrs)) {
          if (/_image$/.test(name) || name === 'ckbox_image') add(value);
        }
      }
    }
    for (const name of ['play.bmp', 'pause.bmp', 'prev.bmp', 'next.bmp', 'stop.bmp', 'mute.bmp',
      'playlist.bmp', 'equalizer.bmp', 'lyric.bmp', 'minimize.bmp', 'minimode.bmp', 'close.bmp',
      'number.bmp', 'scrollbar_bar.bmp', 'scrollbar_button.bmp', 'scrollbar_thumb.bmp']) {
      if (this.m.assets[name]) names.add(name);
    }
    await Promise.all([...names].map((name) => this.loadImage(name)));
  }

  // ---------------------------------------------------------------- 几何
  // 原生窗口尺寸由 PlayerEngine.nativeSize 统一算（要读 .skn.xml 的 position），
  // 这里不再重复实现一份，避免两处口径不一致。

  el(layout, tag) {
    if (!layout) return null;
    return layout.elements[tag] || null;
  }

  // 皮肤坐标 → 面板坐标。有 resize_rect 时按九宫格口径映射（与九宫格绘制同一套推导）。
  mapRect(layout, rect, panel) {
    if (!layout || !rect || !layout.width || !layout.height) return { x: 0, y: 0, w: 0, h: 0 };
    if (!layout.resize) {
      const sx = panel.w / layout.width;
      const sy = panel.h / layout.height;
      return {
        x: panel.x + rect.left * sx,
        y: panel.y + rect.top * sy,
        w: rect.width * sx,
        h: rect.height * sy,
      };
    }
    const rz = layout.resize;
    const left = clamp(rz.left, 0, layout.width);
    const rightEdge = clamp(rz.right, left, layout.width);
    const top = clamp(rz.top, 0, layout.height);
    const bottomEdge = clamp(rz.bottom, top, layout.height);
    const rightBand = layout.width - rightEdge;
    const bottomBand = layout.height - bottomEdge;
    const srcCenterW = Math.max(1, rightEdge - left);
    const srcCenterH = Math.max(1, bottomEdge - top);
    const dstCenterW = Math.max(0, panel.w - left - rightBand);
    const dstCenterH = Math.max(0, panel.h - top - bottomBand);
    const mapX = (x) => {
      if (x <= left) return panel.x + x;
      if (x >= rightEdge) return panel.x + panel.w - (layout.width - x);
      return panel.x + left + ((x - left) / srcCenterW) * dstCenterW;
    };
    const mapY = (y) => {
      if (y <= top) return panel.y + y;
      if (y >= bottomEdge) return panel.y + panel.h - (layout.height - y);
      return panel.y + top + ((y - top) / srcCenterH) * dstCenterH;
    };
    const x1 = mapX(rect.left);
    const x2 = mapX(rect.right);
    const y1 = mapY(rect.top);
    const y2 = mapY(rect.bottom);
    return { x: x1, y: y1, w: Math.max(0, x2 - x1), h: Math.max(0, y2 - y1) };
  }

  panelScale(layout, panel) {
    if (!layout || !layout.width) return 1;
    return panel.w / layout.width;
  }

  // 贴图按原比例贴在点击框里；缩小面板时图标一起缩小，不放大。
  fitButtonRect(box, w, h, uiScale) {
    if (w <= 0 || h <= 0 || box.w <= 0 || box.h <= 0) return box;
    let scale = Math.min(box.w / w, box.h / h);
    scale = Math.min(scale, uiScale);
    const dw = w * scale;
    const dh = h * scale;
    return { x: box.x + (box.w - dw) / 2, y: box.y + (box.h - dh) / 2, w: dw, h: dh };
  }

  // 一个按钮最终画在哪儿（绘制与热区共用）。dims 是单帧尺寸，不是整条图标条。
  // 皮肤 XML 里的按钮矩形偶尔是坏的：上下颠倒到只剩 1px（红粉佳人 mute 写成
  // "136, 124, 149, 123"），或者右沿超出窗口（_TimesTrain 的标题栏键 right=388，
  // 而窗口只有 342 宽）。照矩形硬缩会把图标压成一条线、或者画到窗口外面被裁掉，
  // 所以这里按 XML 的槽位做一次矫正：槽连图标一半都放不下时改用贴图原生尺寸，
  // 最后再把结果收进窗口内。
  buttonTarget(layoutKey, layout, tag, panel, state, dims) {
    const element = this.el(layout, tag);
    const rect = element && element.rect;
    if (!element || !rect) return null;
    const image = this.image(element.attrs.image);
    if (!image) return null;
    const frameW = (dims && dims.w) || image.w;
    const frameH = (dims && dims.h) || image.h;
    const mapped = this.mapRect(layout, rect, panel);
    if (!mapped) return null;
    const uiScale = this.panelScale(layout, panel);
    if (layoutKey === 'mini') {
      const exact = Math.min(1, uiScale);
      return { x: mapped.x, y: mapped.y, w: frameW * exact, h: frameH * exact };
    }
    const broken = mapped.w < 1 || mapped.h < 1
      || mapped.w < frameW * 0.6 || mapped.h < frameH * 0.6;
    let target;
    if (broken) {
      const exact = Math.min(1, uiScale);
      target = { x: mapped.x, y: mapped.y, w: frameW * exact, h: frameH * exact };
    } else {
      target = this.fitButtonRect(mapped, frameW, frameH, uiScale);
      let align = element.attrs.align || '';
      if (!align && layout.width > 0 && rect.right >= layout.width - 10 && rect.right <= layout.width + 2) align = 'right';
      const wideBox = mapped.w > target.w * 1.6;
      if (align === 'left') target.x = mapped.x;
      else if (align === 'right') target.x = mapped.x + mapped.w - target.w;
      else if (wideBox) target.x = mapped.x;
    }
    if (tag === 'close') {
      target.x = panel.x + panel.w - 4 - target.w;
      if (target.y < 2) target.y = 2;
    } else {
      // 收进窗口：贴图不该画到窗外（越界的标题栏键会被窗口边界裁掉半个图标）
      if (target.x + target.w > panel.x + panel.w) target.x = panel.x + panel.w - target.w;
      if (target.y + target.h > panel.y + panel.h) target.y = panel.y + panel.h - target.h;
      if (target.x < panel.x) target.x = panel.x;
      if (target.y < panel.y) target.y = panel.y;
    }
    return target;
  }
}

function loadImageViaUrl(url) {
  return new Promise((resolve, reject) => {
    if (!url) { reject(new Error('缺少图片地址')); return; }
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) { reject(new Error('图片尺寸为空')); return; }
      resolve({ img, w: img.naturalWidth, h: img.naturalHeight });
    };
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = url;
  });
}

export function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

// 图标条：千千静听的按钮图固定是四态横排。客户端 LoadIcon 的判据是
// 「宽能被 4 整除，且切出来的单帧至少 6px 宽」——没有后半句的话，
// 20×5 的小图标会被切成四根 5px 的竖条（23 处皮肤中招）。
const FOUR_STATE_MIN_FRAME = 6;

// 光看「宽能被 4 整除」还不够：有些皮肤的单态图标宽度刚好是 4 的倍数（Spastel TT
// 就有两张），按四态切会把一张图切成四根竖条、只显示最左边 1/4。这里解码一次像素
// 看四段是否真的有差别，结果按 Image 对象缓存，只算一次。
const frameCountCache = new WeakMap();

function framesReallyDiffer(image) {
  if (typeof document === 'undefined' || !image.w || !image.h) return true;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = image.w;
    canvas.height = image.h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image.img, 0, 0);
    const data = ctx.getImageData(0, 0, image.w, image.h).data;
    const fw = Math.floor(image.w / 4);
    let diff = 0;
    // 必须逐像素比较：TTP Classic 的 mute.bmp 静音红叉只有 1px 宽，隔行隔列抽样
    // 刚好全部跳过，会被误判成单态图，整条 52px 的四态图叠到 13px 槽位上。
    for (let y = 0; y < image.h; y += 1) {
      for (let x = 0; x < fw; x += 1) {
        const a = (y * image.w + x) * 4;
        for (let f = 1; f < 4; f += 1) {
          const b = (y * image.w + x + f * fw) * 4;
          if (Math.abs(data[a] - data[b]) > 6
            || Math.abs(data[a + 1] - data[b + 1]) > 6
            || Math.abs(data[a + 2] - data[b + 2]) > 6
            || Math.abs(data[a + 3] - data[b + 3]) > 6) diff += 1;
        }
      }
    }
    return diff > 6;
  } catch {
    // 跨域图片取不到像素时保持原来的宽度判据
    return true;
  }
}

export function frameCount(image) {
  if (!image) return 1;
  const byWidth = (image.w % 4 === 0 && image.w / 4 >= FOUR_STATE_MIN_FRAME) ? 4 : 1;
  if (byWidth === 1 || !image.img) return byWidth;
  const key = image.img;
  const cached = frameCountCache.get(key);
  if (cached) return cached;
  const frames = framesReallyDiffer(image) ? 4 : 1;
  frameCountCache.set(key, frames);
  return frames;
}

export function spriteFrame(image, state) {
  if (!image) return null;
  const frames = frameCount(image);
  const frameW = Math.floor(image.w / frames);
  return { sx: clamp(state, 0, frames - 1) * frameW, sy: 0, sw: frameW, sh: image.h };
}

// 滑块的滑块图也是四态：横排优先，其次竖排。判据与按钮一致（单帧至少 6px）。
export function sliderFrame(image, state) {
  if (!image) return null;
  if (image.w % 4 === 0 && image.w / 4 >= FOUR_STATE_MIN_FRAME) {
    const fw = image.w / 4;
    return { sx: clamp(state, 0, 3) * fw, sy: 0, sw: fw, sh: image.h };
  }
  if (image.h % 4 === 0 && image.h / 4 >= FOUR_STATE_MIN_FRAME) {
    const fh = image.h / 4;
    return { sx: 0, sy: clamp(state, 0, 3) * fh, sw: image.w, sh: fh };
  }
  return { sx: 0, sy: 0, sw: image.w, sh: image.h };
}

export function rgba(color, alphaScale = 1) {
  // 清单里的颜色是 [a,r,g,b]；缺项时给 0 而不是让 Math.round(undefined) 变成 NaN，
  // 否则 canvas 会整帧丢弃这条 fillStyle（表现为整块面板凭空消失）。
  if (!color) return 'rgba(0,0,0,0)';
  const a = Number(color[0]) || 0;
  const r = Number(color[1]) || 0;
  const g = Number(color[2]) || 0;
  const b = Number(color[3]) || 0;
  const alpha = clamp(Math.round((a / 255) * alphaScale * 1000) / 1000, 0, 1);
  return `rgba(${r},${g},${b},${alpha})`;
}
