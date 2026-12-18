'use strict';
// 皮肤库：扫描 skins 目录下的 .skn（zip 包）与拆开的目录版皮肤，
// 运行时在内存里解析 XML / 位图，向 Web 端输出 JSON 清单与 PNG 素材。
const fs = require('fs');
const path = require('path');
const { ZipArchive, normalize } = require('./zip');
const { decodeBMP } = require('./bmp');
const { decodePNG, encodePNG, isPNG } = require('./png');
const { decodeICO, isICO } = require('./ico');
const { parseXML, findChild, findDeep, attr } = require('./xml');

// 预览图的生成方式变了就改这个数，用来顶掉浏览器里缓存的旧图。
const PREVIEW_VERSION = 3;

const BUTTON_TAGS = new Set([
  'play', 'pause', 'prev', 'next', 'stop', 'mute', 'open', 'browser',
  'lyric', 'equalizer', 'playlist', 'minimize', 'minimode', 'exit', 'close',
  'ontop', 'desklrc', 'enabled', 'reset', 'profile', 'balance', 'surround',
  'preamp', 'mode_single', 'mode_loop', 'mode_slider', 'mode_circle', 'mode_random', 'set',
]);

const PANEL_SECTIONS = {
  player: 'player_window',
  playlist: 'playlist_window',
  lyric: 'lyric_window',
  eq: 'equalizer_window',
  mini: 'mini_window',
  browser: 'browser_window',
  // 桌面歌词的工具条：25 套皮肤在 Skin.xml 里写了 <desklrc_bar image="..."> 外加
  // icon/play/pause/prev/next/list/settings/kalaok/lines/lock/ontop/return/close
  // 十三个控件（每套的坐标和贴图都不一样，条宽 188~300px）。以前整节没人解析，
  // 网页版只能自己糊一条假工具栏。
  desklrc: 'desklrc_bar',
};

// ---------------------------------------------------------------- 文本解码
const gbkDecoder = (() => {
  try { return new TextDecoder('gbk'); } catch { return null; }
})();

function decodeText(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.subarray(3).toString('utf8');
  }
  const utf8 = buf.toString('utf8');
  const bad = (utf8.match(/\uFFFD/g) || []).length;
  if (bad === 0) return utf8;
  // 皮肤 XML 大多是 ANSI(GBK) 存的，UTF-8 解出替换字符就退回 GBK。
  if (/^\s*/m && buf.some((b) => b > 0x7f) && gbkDecoder) {
    try { return gbkDecoder.decode(buf); } catch { /* ignore */ }
  }
  return utf8.replace(/\uFFFD/g, '');
}

// ---------------------------------------------------------------- 颜色工具
function parseHexColor(value, fallback = null) {
  if (!value) return fallback;
  const m = /^\s*#?([0-9a-f]{6}|[0-9a-f]{8})\s*$/i.exec(value);
  if (!m) return fallback;
  const hex = m[1];
  if (hex.length === 8) {
    const a = parseInt(hex.slice(0, 2), 16);
    return [a, parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16), parseInt(hex.slice(6, 8), 16)];
  }
  return [255, parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function mix(a, b, t) { return [0, 1, 2, 3].map((i) => Math.round((a[i] ?? 0) * (1 - t) + (b[i] ?? 0) * t)); }
function luma(c) { return 0.299 * c[1] + 0.587 * c[2] + 0.114 * c[3]; }
function lighten(c, t) { return mix(c, [c[0], 255, 255, 255], t); }
function darken(c, t) { return mix(c, [c[0], 0, 0, 0], t); }

// ---------------------------------------------------------------- 位图
// 皮肤可以在 Skin.xml 里用 transparent_color 指定抠色（默认洋红）。dudu 这类皮肤用纯蓝，
// 只认洋红的话透明区就会留成一块蓝底。
function keyColor(img, key) {
  if (!key) return img;
  const [kr, kg, kb] = key;
  const { data } = img;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    if (Math.abs(data[i] - kr) <= 6 && Math.abs(data[i + 1] - kg) <= 6 && Math.abs(data[i + 2] - kb) <= 6) {
      data[i] = 0; data[i + 1] = 0; data[i + 2] = 0; data[i + 3] = 0;
    }
  }
  return img;
}

function decodeImage(bytes, key) {
  let img;
  if (isICO(bytes)) img = decodeICO(bytes);
  else if (isPNG(bytes)) img = decodePNG(bytes);
  else img = decodeBMP(bytes);
  return keyColor(img, key || [255, 0, 255]);
}

function boxScale(img, maxWidth) {
  if (img.width <= maxWidth) return img;
  const scale = maxWidth / img.width;
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const out = Buffer.alloc(w * h * 4);
  const sx = img.width / w, sy = img.height / h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0, count = 0;
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
      for (let yy = y0; yy < y1 && yy < img.height; yy++) {
        for (let xx = x0; xx < x1 && xx < img.width; xx++) {
          const o = (yy * img.width + xx) * 4;
          const alpha = img.data[o + 3];
          if (!alpha) continue;
          r += img.data[o]; g += img.data[o + 1]; b += img.data[o + 2]; a += alpha; count++;
        }
      }
      const q = (y * w + x) * 4;
      if (count) {
        out[q] = Math.round(r / count); out[q + 1] = Math.round(g / count);
        out[q + 2] = Math.round(b / count); out[q + 3] = Math.round(a / count);
      }
    }
  }
  return { width: w, height: h, data: out };
}

function averageColor(img) {
  let r = 0, g = 0, b = 0, count = 0;
  const step = Math.max(1, Math.floor(img.data.length / 4 / 40000));
  for (let i = 0; i < img.data.length; i += 4 * step) {
    if (img.data[i + 3] < 32) continue;
    r += img.data[i]; g += img.data[i + 1]; b += img.data[i + 2]; count++;
  }
  if (!count) return [255, 40, 78, 110];
  return [255, Math.round(r / count), Math.round(g / count), Math.round(b / count)];
}

// ---------------------------------------------------------------- 皮肤来源
class PackSource {
  constructor(file) {
    this.file = file;
    this.zip = ZipArchive.open(file);
  }
  has(name) { return this.zip.has(name); }
  read(name) { return this.zip.read(name); }
}

class DirSource {
  constructor(dir) {
    this.dir = dir;
    this.files = new Map();
    for (const name of fs.readdirSync(dir)) {
      this.files.set(name.toLowerCase().replace(/\\/g, '/'), name);
    }
  }
  has(name) { return this.files.has(normalize(name)); }
  read(name) {
    const real = this.files.get(normalize(name));
    return real ? fs.readFileSync(path.join(this.dir, real)) : null;
  }
}

// ---------------------------------------------------------------- 解析
function parseRect(text) {
  if (!text) return null;
  const nums = String(text).replace(/,/g, ' ').trim().split(/\s+/).map(Number);
  if (nums.length < 4 || nums.some((v) => !Number.isFinite(v))) return null;
  let [l, t, r, b] = nums;
  if (r < l) [l, r] = [r, l];
  if (b < t) [t, b] = [b, t];
  return { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t };
}

function parseLogFont(value) {
  if (!value) return { face: '', px: 0 };
  const fields = String(value).split(',');
  const px = Math.abs(parseInt(fields[0], 10) || 0);
  let face = (fields[fields.length - 1] || '').replace(/^[\s"]+|[\s"]+$/g, '');
  return { face, px };
}

// Playlist.xml / Lyric.xml / Visual.xml 与 .skn.xml 里的同名段落字段完全一致，
// 三张表共用一组读取函数；只有「值仍然为空」时才被后一个来源补上。
function applyListColors(out, attrs, overwrite) {
  const get = (...names) => attr({ attrs }, ...names);
  const set = (field, value) => {
    if (value == null) return;
    if (overwrite || out.list[field] == null) out.list[field] = value;
  };
  set('text', parseHexColor(get('color_text')));
  set('highlight', parseHexColor(get('color_hilight')));
  const select = parseHexColor(get('color_select'));
  if (select) out.list.hasSelect = true;
  set('select', select);
  set('bg', parseHexColor(get('color_bkgnd')));
  set('bg2', parseHexColor(get('color_bkgnd2')));
  set('number', parseHexColor(get('color_number')));
  set('duration', parseHexColor(get('color_duration')));
  set('selText', parseHexColor(get('color_seltext')));
  // 个别皮肤只写了 <PlayList Color="#...">（7 套），当成正文色兜底
  if (out.list.text == null) out.list.text = parseHexColor(get('color'));
  const font = parseLogFont(get('font'));
  if (font.px || font.face) {
    if (overwrite || !out.list.px) out.list.px = font.px;
    if (overwrite || !out.list.face) out.list.face = font.face;
  }
}

function applyLyricColors(out, attrs, overwrite) {
  const get = (...names) => attr({ attrs }, ...names);
  const set = (field, value) => {
    if (value == null || value === 0) return;
    if (overwrite || out.lyric[field] == null || out.lyric[field] === 0) out.lyric[field] = value;
  };
  set('text', parseHexColor(get('textcolor')));
  set('highlight', parseHexColor(get('hilightcolor')));
  set('bg', parseHexColor(get('bkgndcolor')));
  const font = parseLogFont(get('font'));
  if (font.px || font.face) {
    if (overwrite || !out.lyric.px) out.lyric.px = font.px;
    if (overwrite || !out.lyric.face) out.lyric.face = font.face;
  }
  // 行距微调（客户端 lyric_panel.h 会把它加在「字格 × 1.45」之上）。
  set('lineGap', parseFloat(get('line_gap')) || 0);
}

function applyVisualColors(out, attrs, overwrite) {
  const get = (...names) => attr({ attrs }, ...names);
  const set = (field, value) => {
    if (value == null) return;
    if (overwrite || out.visual[field] == null) out.visual[field] = value;
  };
  set('top', parseHexColor(get('spectrumtopcolor')));
  set('mid', parseHexColor(get('spectrummidcolor')));
  set('bottom', parseHexColor(get('spectrumbtmcolor')));
  set('peak', parseHexColor(get('spectrumpeakcolor')));
  // 第二套顶色（5 套皮肤）+ 模糊余晖色（94 套全量都写了）
  set('top2', parseHexColor(get('spectrumtopcolor0')));
  set('blurScope', parseHexColor(get('blurscopecolor')));
  // 示波线的线色 / 频谱区文字色与字体
  set('text', parseHexColor(get('textcolor')));
  const font = parseLogFont(get('font'));
  if (font.px || font.face) {
    if (overwrite || !out.visual.px) out.visual.px = font.px;
    if (overwrite || !out.visual.face) out.visual.face = font.face;
  }
  const config = out.visualConfig || (out.visualConfig = {});
  const put = (field, value) => { if (value != null && (overwrite || config[field] == null)) config[field] = value; };
  const type = get('type');
  if (type !== '') put('type', clamp(parseInt(type, 10) || 0, 0, 12));
  const fps = get('framespersec');
  if (fps !== '') put('fps', clamp(parseInt(fps, 10) || 0, 8, 60));
  const wide = get('spectrumwide');
  if (wide !== '') put('wide', !(wide === '0' || wide === 'false'));
  const blur = get('blur');
  if (blur !== '') put('blur', !(blur === '0' || blur === 'false'));
  const speed = get('blurspeed');
  if (speed !== '') put('blurSpeed', parseInt(speed, 10) || 0);
}

function parseManifest(text) {
  if (!text) return null;
  const doc = parseXML(text);
  // 清单根节点是 <ttplayer>，<Player> 是它的子节点，不能只看顶层。
  const player = findDeep(doc, 'player');
  if (!player) return null;
  const rect = (key) => parseRect(player.attrs[String(key).toLowerCase()]);
  const visible = (key, fallback) => {
    const v = player.attrs[String(key).toLowerCase()];
    if (v == null || v === '') return fallback;
    return !(v === '0' || v === 'false');
  };
  // 清单里的 <Visual>/<Lyric>/<PlayList> 段：七套内置皮肤的配色只写在这里，
  // 包里并没有单独的 Playlist.xml。以前整段没人读，这些皮肤的配色全落空。
  const section = (name) => {
    const node = findDeep(doc, name);
    return node && node.attrs ? node.attrs : null;
  };
  return {
    player: rect('playerwnd'),
    player2: rect('playerwnd2'),
    eq: rect('equalizerwnd'),
    playlist: rect('playlistwnd'),
    lyric: rect('lyricwnd'),
    browser: rect('browserwnd'),
    browser2: rect('browserwnd2'),
    mobile: rect('mobilewnd'),
    visible: {
      eq: visible('equalizervisible', true),
      playlist: visible('playlistvisible', true),
      lyric: visible('lyricvisible', true),
      browser: visible('browservisible', false),
      listState: player.attrs.listshowstate || '',
    },
    sections: {
      visual: section('visual'),
      lyric: section('lyric'),
      playlist: section('playlist'),
    },
  };
}

// 皮肤作者写歪的属性名：值都是对的，只是拼错/多打一个字。attr() 本身支持多名兜底，
// 两个名字都传进去，读到的配置才不至于白写在 XML 里。
// 同一套皮肤里同一个 tag 可能声明两次（070209151316z 的 player_window 有两条 <visual>）。
// 客户端 ParseSkinPanel 是「后写覆盖先写」，这里跟着走，否则两边画的不是同一块地方。
function parsePanel(node) {
  if (!node) return null;
  const layout = {
    background: attr(node, 'image'),
    declared: parseRect(attr(node, 'position', 'position0')),
    resize: parseRect(attr(node, 'resize_rect', 'resize_rect0')),
    tile: attr(node, 'resize_tile') === '1',
    // 均衡器推子间距有三种写法：eq_interval / eeq_interval（3 套皮肤多打了一个 e）
    eqInterval: parseInt(attr(node, 'eq_interval', 'eeq_interval'), 10) || 0,
    icon: attr(node, 'icon', 'image'),
    // 窗口级抠色：browser_window 34 套、playlist_window / mini_window 各 1 套单独声明，
    // 只认根节点的话这些窗口的透明区会留成一块洋红。
    transparentColor: attr(node, 'transparent_color'),
    // playlist_window@hilight / lyric_window@hilight：列表与歌词行的强调色
    hilight: parseHexColor(attr(node, 'hilight')),
    width: 0,
    height: 0,
    elements: {},
    buttons: [],
  };
  for (const child of node.children) {
    const element = {
      tag: child.name,
      rect: parseRect(attr(child, 'position')),
      attrs: child.attrs,
    };
    if (child.name === 'icon' && !layout.icon) layout.icon = attr(child, 'icon', 'image');
    layout.elements[child.name] = element;
  }
  layout.buttons = [];
  for (const element of Object.values(layout.elements)) {
    const attrs = element.attrs;
    if (element.rect && attrs.image) {
      layout.buttons.push({ tag: element.tag, image: attrs.image, align: attrs.align, rect: element.rect });
    }
  }
  // 皮肤作者把控件写成 close0 / ontop0 / title0 / open0 / lyric0（多一个 0）：
  // 这是千千静听里「第二套同名控件」的老写法，正名缺席时当成正名用。
  for (const [src, dst] of [['close0', 'close'], ['ontop0', 'ontop'], ['title0', 'title'],
    ['open0', 'open'], ['lyric0', 'lyric']]) {
    if (layout.elements[src] && !layout.elements[dst]) layout.elements[dst] = layout.elements[src];
  }
  return layout;
}

// ---------------------------------------------------------------- 皮肤
class Skin {
  constructor(filePath, library) {
    this.library = library;
    this.file = filePath;
    this.base = path.basename(filePath, path.extname(filePath));
    this.id = this.base.replace(/[^\w\u4e00-\u9fa5.\- ]+/g, '_');
    this.source = null;
    this.manifest = null;
    this.imageCache = new Map();
    this.files = null;
  }

  ensureLoaded() {
    if (this.manifest) return this.manifest;
    if (this.file.toLowerCase().endsWith('.skn')) {
      this.source = new PackSource(this.file);
    } else {
      this.source = new DirSource(this.file);
    }
    const xmlBuf = this.source.read('Skin.xml') || this.source.read('skin.xml');
    if (!xmlBuf) throw new Error('包里没有 Skin.xml');
    const xmlText = decodeText(xmlBuf);
    const doc = parseXML(xmlText);
    const root = doc.children.find((c) => c.name === 'skin') || doc.children[0] || { attrs: {} };

    const name = attr(root, 'name') || this.base;
    // 抠色以皮肤自己声明的为准（默认洋红），必须赶在读素材之前定下来。
    const declaredKey = parseHexColor(attr(root, 'transparent_color'));
    this.keyColor = declaredKey ? [declaredKey[1], declaredKey[2], declaredKey[3]] : [255, 0, 255];
    const panels = {};
    // 每个窗口可以单独声明 transparent_color，抠色必须按图记下来：
    // decodeNamed() 只拿到素材名，靠这张表回查该用哪个键色。
    this.panelKeys = new Map();
    const registerKey = (layout) => {
      const key = parseHexColor(layout.transparentColor);
      if (!key) return;
      const rgb = [key[1], key[2], key[3]];
      const names = [layout.background, layout.icon];
      for (const element of Object.values(layout.elements)) {
        names.push(element.attrs.image, element.attrs.icon);
        for (const [name, value] of Object.entries(element.attrs)) {
          if (/_image$/.test(name) || name === 'ckbox_image') names.push(value);
        }
      }
      for (const name of names) {
        if (!name) continue;
        this.panelKeys.set(name.replace(/\\/g, '/').toLowerCase(), rgb);
      }
    };
    for (const [key, section] of Object.entries(PANEL_SECTIONS)) {
      const node = root.children.find((c) => c.name === section) || findChild(doc, section);
      const layout = parsePanel(node);
      if (layout) {
        registerKey(layout);
        const bg = this.imageInfo(layout.background);
        if (bg) { layout.width = bg.width; layout.height = bg.height; }
        else if (layout.declared) { layout.width = layout.declared.width; layout.height = layout.declared.height; }
        panels[key] = layout;
      }
    }
    if (!panels.player) throw new Error('皮肤缺少 player_window');
    if (!panels.player.background) {
      const fallback = this.imageInfo('player_skin.bmp');
      if (fallback) {
        panels.player.background = 'player_skin.bmp';
        panels.player.width = fallback.width;
        panels.player.height = fallback.height;
      }
    }
    // 均衡器/列表/歌词没写背景图时按原版约定猜素材名。
    const fallbacks = { playlist: ['playlist_skin.bmp'], lyric: ['lyric_skin.bmp'], eq: ['eq_skin.bmp'], mini: ['mini-player.bmp', 'mini_skin.bmp'] };
    for (const [key, list] of Object.entries(fallbacks)) {
      if (!panels[key]) continue;
      if (panels[key].background) continue;
      for (const candidate of list) {
        const info = this.imageInfo(candidate);
        if (info) { panels[key].background = candidate; panels[key].width = info.width; panels[key].height = info.height; break; }
      }
    }
    if (!panels.visualWindow) {
      // 兼容：有的皮肤把音乐窗贴图叫 browser_skin.bmp / skn_bro.bmp
      const node = root.children.find((c) => c.name === 'browser_window');
      if (node) panels.browser = parsePanel(node);
    }
    if (panels.browser && !panels.browser.background) {
      for (const candidate of ['browser_skin.bmp', 'skn_bro.bmp']) {
        const info = this.imageInfo(candidate);
        if (info) { panels.browser.background = candidate; panels.browser.width = info.width; panels.browser.height = info.height; break; }
      }
    }

    // 外层清单 xxx.skn.xml
    let manifest = null;
    const manifestPath = this.file + '.xml';
    if (fs.existsSync(manifestPath)) manifest = parseManifest(decodeText(fs.readFileSync(manifestPath)));
    if (!manifest) {
      const alt = path.join(path.dirname(this.file), 'manifest.xml');
      if (fs.existsSync(alt)) manifest = parseManifest(decodeText(fs.readFileSync(alt)));
    }

    const colors = this.readColors(manifest && manifest.sections);
    const playerBg = this.decodeNamed(panels.player.background);
    const avg = playerBg ? averageColor(playerBg) : [255, 40, 78, 110];
    let accent = (colors.lyric && colors.lyric.highlight) || (colors.list && colors.list.select) || null;
    if (!accent || luma(accent) < 40) accent = lighten(avg, 0.45);
    if (!accent || luma(accent) < 60) accent = [255, 120, 200, 255];
    const palette = {
      panel: [...avg],
      titleBg: darken(avg, 0.55),
      titleText: lighten(avg, 0.8),
      accent: [255, accent[1], accent[2], accent[3]],
      accent2: lighten([255, accent[1], accent[2], accent[3]], 0.3),
    };

    this.manifest = {
      id: this.id,
      file: path.basename(this.file),
      name,
      author: attr(root, 'author'),
      url: attr(root, 'url'),
      email: attr(root, 'email'),
      version: attr(root, 'version'),
      transparentColor: attr(root, 'transparent_color'),
      palette,
      colors,
      visual: colors.visualConfig || {},
      windows: panels,
      windowRects: manifest,
      assets: this.buildAssetMap(panels),
      preview: `/api/skins/${encodeURIComponent(this.id)}/preview?v=${PREVIEW_VERSION}`,
      loadNote: 'ok',
    };
    return this.manifest;
  }

  readColors(sections) {
    const out = {
      // number / duration / seltext 是 Playlist.xml 里序号列、时长列、选中行的独立配色，
      // 95 套皮肤都写了，缺了这三项整张列表只能用同一个颜色。
      list: { text: null, highlight: null, select: null, bg: null, bg2: null, hasSelect: false, face: '', px: 0 },
      lyric: { text: null, highlight: null, bg: null, face: '', px: 0, lineGap: 0 },
      visual: { top: null, mid: null, bottom: null, peak: null },
    };
    // 七套内置皮肤的配色直接写在 .skn.xml 的 <PlayList>/<Lyric>/<Visual> 段里，
    // 包里没有单独的 Playlist.xml —— 两种来源字段名一模一样，共用一套读取逻辑。
    const read = (name, kinds) => {
      const buf = this.source.read(name);
      if (!buf) return null;
      const catalog = {};
      for (const kind of kinds) catalog[kind] = findDeep(parseXML(decodeText(buf)), kind);
      return catalog;
    };
    const merge = (sources) => {
      for (const source of sources) {
        if (!source) continue;
        if (source.playlist) applyListColors(out, source.playlist.attrs, false);
        if (source.lyric) applyLyricColors(out, source.lyric.attrs, false);
        if (source.visual) applyVisualColors(out, source.visual.attrs, false);
      }
    };
    const fileColors = [
      read('Playlist.xml', ['playlist']),
      read('Lyric.xml', ['lyric']),
      read('Visual.xml', ['visual']),
    ].filter(Boolean);
    // 先铺清单（当兜底），再让独立 XML 覆盖它
    if (sections) {
      merge([{
        playlist: sections.playlist && { attrs: sections.playlist },
        lyric: sections.lyric && { attrs: sections.lyric },
        visual: sections.visual && { attrs: sections.visual },
      }]);
    }
    merge(fileColors);
    return out;
  }

  buildAssetMap(panels) {
    const assets = {};
    const add = (name) => {
      if (!name) return;
      const info = this.imageInfo(name);
      if (!info) return;
      const key = name.replace(/\\/g, '/').toLowerCase();
      if (assets[key]) return;
      assets[key] = `/api/skins/${encodeURIComponent(this.id)}/asset/${encodeURIComponent(key)}?v=${PREVIEW_VERSION}`;
    };
    for (const layout of Object.values(panels)) {
      add(layout.background);
      add(layout.icon);
      for (const child of Object.values(layout.elements)) {
        add(child.attrs.image);
        // <icon icon="xxx.ico"/> 这种写法（桌面歌词条的窗口图标）只有 icon 属性，
        // 以前不给它登记，前端取图时永远 miss。
        add(child.attrs.icon);
        for (const [key, value] of Object.entries(child.attrs)) {
          if (/_image$/.test(key) || key === 'ckbox_image') add(value);
        }
      }
    }
    // 常用素材（图标条、数字点阵等）优先登记，省掉一次探测请求。
    for (const name of ['play.bmp', 'pause.bmp', 'prev.bmp', 'next.bmp', 'stop.bmp', 'mute.bmp',
      'playlist.bmp', 'equalizer.bmp', 'lyric.bmp', 'minimize.bmp', 'minimode.bmp', 'close.bmp',
      'number.bmp', 'eq_enabled.bmp', 'eq_reset.bmp', 'eq_profile.bmp', 'progress_fill.bmp',
      'progress_thumb.bmp', 'volume_fill.bmp', 'volume_thumb.bmp', 'scrollbar_bar.bmp',
      'scrollbar_button.bmp', 'scrollbar_thumb.bmp']) {
      add(name);
    }
    return assets;
  }

  imageInfo(name) {
    if (!name) return null;
    const cacheKey = 'info:' + name;
    if (this.imageCache.has(cacheKey)) return this.imageCache.get(cacheKey);
    let info = null;
    try {
      const img = this.decodeNamed(name);
      if (img) info = { width: img.width, height: img.height };
    } catch { info = null; }
    this.imageCache.set(cacheKey, info);
    return info;
  }

  decodeNamed(name) {
    if (!name) return null;
    const key = 'img:' + name;
    if (this.imageCache.has(key)) return this.imageCache.get(key);
    let img = null;
    try {
      const bytes = this.source.read(name);
      const keyColorForImage = (this.panelKeys && this.panelKeys.get(String(name).replace(/\\/g, '/').toLowerCase())) || this.keyColor;
      if (bytes) img = decodeImage(bytes, keyColorForImage);
    } catch { img = null; }
    this.imageCache.set(key, img);
    return img;
  }

  hasAsset(name) {
    try { return this.source.has(name); } catch { return false; }
  }

  assetPNG(name) {
    const key = 'png:' + name;
    if (this.imageCache.has(key)) return this.imageCache.get(key);
    const img = this.decodeNamed(name);
    if (!img) return null;
    const png = encodePNG(img.width, img.height, img.data);
    this.imageCache.set(key, png);
    return png;
  }

  previewPNG() {
    const key = 'preview';
    if (this.imageCache.has(key)) return this.imageCache.get(key);
    // 首选皮肤目录里同名的 .png 预览图。原图里的洋红（255,0,255）是千千静听的
    // 透明键色，直接下发会在卡片上露出粉色块，所以跟 .bmp 走同一条键色处理。
    const sibling = path.join(path.dirname(this.file), this.base + '.png');
    let png = null;
    if (fs.existsSync(sibling)) {
      try {
        const img = decodeImage(fs.readFileSync(sibling), this.keyColor);
        const small = boxScale(img, 260);
        png = encodePNG(small.width, small.height, small.data);
      } catch { png = null; }
    }
    if (!png) {
      const layout = (this.manifest && this.manifest.windows.player) || null;
      const bg = layout ? this.decodeNamed(layout.background) : this.decodeNamed('player_skin.bmp');
      if (bg) {
        const small = boxScale(bg, 260);
        png = encodePNG(small.width, small.height, small.data);
      }
    }
    this.imageCache.set(key, png);
    return png;
  }

  clearCache() {
    this.imageCache.clear();
  }
}

// ---------------------------------------------------------------- 皮肤库
class SkinLibrary {
  constructor(rootDir) {
    this.root = rootDir;
    this.skins = new Map();
    this.order = [];
    this.scan();
  }

  scan() {
    this.skins.clear();
    this.order = [];
    if (!fs.existsSync(this.root)) return;
    const files = fs.readdirSync(this.root).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    for (const name of files) {
      if (!/\.skn$/i.test(name)) continue;
      const full = path.join(this.root, name);
      const skin = new Skin(full, this);
      let id = skin.id;
      let n = 2;
      while (this.skins.has(id)) id = skin.id + '-' + (n++);
      skin.id = id;
      this.skins.set(id, skin);
      this.order.push(id);
    }
  }

  get(id) { return this.skins.get(id) || null; }

  list() {
    return this.order.map((id) => {
      const skin = this.skins.get(id);
      let manifest = null;
      try { manifest = skin.ensureLoaded(); } catch { manifest = null; }
      return {
        id,
        file: skin.base,
        name: manifest ? manifest.name : skin.base,
        author: manifest ? manifest.author : '',
        width: manifest ? manifest.windows.player.width : 0,
        height: manifest ? manifest.windows.player.height : 0,
        ok: !!manifest,
        preview: `/api/skins/${encodeURIComponent(id)}/preview?v=${PREVIEW_VERSION}`,
      };
    });
  }
}

module.exports = { SkinLibrary, decodeText, parseRect, decodeImage, keyColor, encodePNG, averageColor, lighten, darken, luma };
