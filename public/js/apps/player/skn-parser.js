// 纯前端的 .skn 皮肤解析：zip 解压、GBK/UTF-8 XML、BMP/ICO/PNG 解码、抠色与清单生成。
// 只依赖浏览器标准能力（fetch / DecompressionStream / createImageBitmap），不再需要 Node 服务端。
// 解析规则逐条对应 server/lib/skin.js，保证 143 套皮肤和原来服务端下发的清单一致。

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

// ---------------------------------------------------------------- 字节工具
async function inflateBytes(bytes, format) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前浏览器不支持 DecompressionStream，无法解压 .skn');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function concatBytes(chunks, total) {
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

// ---------------------------------------------------------------- zip
function normalize(name) {
  return String(name).replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
}

class ZipArchive {
  constructor(buffer) {
    this.buf = new Uint8Array(buffer);
    this.dv = new DataView(buffer);
    this.entries = new Map();
    this._parse();
  }

  _parse() {
    const buf = this.buf;
    const dv = this.dv;
    let eocd = -1;
    const min = Math.max(0, buf.length - 0xffff - 22);
    for (let i = buf.length - 22; i >= min; i--) {
      if (dv.getUint32(i, true) === EOCD_SIG) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是可读的 zip：找不到中央目录');
    const count = dv.getUint16(eocd + 10, true);
    const cenSize = dv.getUint32(eocd + 12, true);
    const cenOff = dv.getUint32(eocd + 16, true);
    if (cenOff === 0xffffffff) throw new Error('zip64 暂不支持');
    let p = cenOff;
    const cenEnd = Math.min(buf.length, cenOff + cenSize);
    for (let i = 0; i < count && p + 46 <= cenEnd; i++) {
      if (dv.getUint32(p, true) !== CEN_SIG) break;
      const flags = dv.getUint16(p + 8, true);
      const method = dv.getUint16(p + 10, true);
      const compSize = dv.getUint32(p + 20, true);
      const rawSize = dv.getUint32(p + 24, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const localOff = dv.getUint32(p + 42, true);
      const nameBytes = buf.subarray(p + 46, p + 46 + nameLen);
      // flag bit 11 = UTF-8；否则按 latin1 读，皮肤包里的名字基本都是 ASCII。
      let name;
      if (flags & 0x800) name = new TextDecoder('utf-8').decode(nameBytes);
      else { name = ''; for (let k = 0; k < nameBytes.length; k++) name += String.fromCharCode(nameBytes[k]); }
      p += 46 + nameLen + extraLen + commentLen;
      if (name.endsWith('/')) continue;
      const entry = { name, method, compSize, rawSize, localOff, flags };
      this.entries.set(normalize(name), entry);
    }
    if (!this.entries.size) throw new Error('zip 中央目录为空');
  }

  raw(entry) {
    const dv = this.dv;
    const p = entry.localOff;
    if (dv.getUint32(p, true) !== LOC_SIG) throw new Error('zip 本地头损坏：' + entry.name);
    const nameLen = dv.getUint16(p + 26, true);
    const extraLen = dv.getUint16(p + 28, true);
    const start = p + 30 + nameLen + extraLen;
    return this.buf.subarray(start, start + entry.compSize);
  }

  async read(name) {
    const entry = this.entries.get(normalize(name));
    if (!entry) return null;
    const data = this.raw(entry);
    if (entry.method === 0) return data.slice();
    if (entry.method === 8) return inflateBytes(data, 'deflate-raw');
    throw new Error('不支持的压缩方式 ' + entry.method + '：' + entry.name);
  }
}

// ---------------------------------------------------------------- XML
function parseXML(text) {
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const lt = text.indexOf('<', i);
    if (lt < 0) break;
    i = lt;
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (text.startsWith('<?', i) || text.startsWith('<!', i)) {
      const end = text.indexOf('>', i);
      i = end < 0 ? n : end + 1;
      continue;
    }
    const end = findTagEnd(text, i + 1);
    if (end < 0) break;
    const inner = text.slice(i + 1, end);
    i = end + 1;
    if (inner[0] === '/') {
      const name = inner.slice(1).trim().toLowerCase();
      for (let d = stack.length - 1; d > 0; d--) {
        if (stack[d].name === name) { stack.length = d; break; }
      }
      continue;
    }
    const selfClosing = inner.endsWith('/');
    const body = selfClosing ? inner.slice(0, -1) : inner;
    const node = parseTag(body);
    if (!node) continue;
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) stack.push(node);
  }
  return root;
}

function findTagEnd(text, start) {
  let quote = null;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) { if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '>') return i;
  }
  return -1;
}

function parseTag(body) {
  let i = 0;
  while (i < body.length && /\s/.test(body[i])) i++;
  const nameStart = i;
  while (i < body.length && !/[\s/>]/.test(body[i])) i++;
  const name = body.slice(nameStart, i).toLowerCase();
  if (!name) return null;
  const node = { name, attrs: {}, children: [] };
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i])) i++;
    if (i >= body.length) break;
    const keyStart = i;
    while (i < body.length && !/[\s=/>]/.test(body[i])) i++;
    const key = body.slice(keyStart, i).toLowerCase();
    while (i < body.length && /\s/.test(body[i])) i++;
    let value = '';
    if (body[i] === '=') {
      i++;
      while (i < body.length && /\s/.test(body[i])) i++;
      const quote = body[i];
      if (quote === '"' || quote === "'") {
        i++;
        const vStart = i;
        while (i < body.length && body[i] !== quote) i++;
        value = body.slice(vStart, i);
        i++;
      } else {
        const vStart = i;
        while (i < body.length && !/[\s/>]/.test(body[i])) i++;
        value = body.slice(vStart, i);
      }
    }
    if (key) node.attrs[key] = value;
  }
  return node;
}

function findChild(node, name) {
  if (!node) return null;
  for (const child of node.children) if (child.name === name) return child;
  return null;
}

function findDeep(node, name) {
  if (!node) return null;
  if (node.name === name) return node;
  for (const child of node.children) {
    const hit = findDeep(child, name);
    if (hit) return hit;
  }
  return null;
}

function attr(node, ...names) {
  if (!node) return '';
  for (const name of names) {
    if (node.attrs[name] != null && node.attrs[name] !== '') return node.attrs[name];
  }
  return '';
}

// ---------------------------------------------------------------- 文本解码
const utf8Decoder = new TextDecoder('utf-8');
const gbkDecoder = (() => {
  try { return new TextDecoder('gbk'); } catch { return null; }
})();

function decodeText(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return utf8Decoder.decode(buf.subarray(3));
  }
  const utf8 = utf8Decoder.decode(buf);
  const bad = (utf8.match(/\uFFFD/g) || []).length;
  if (bad === 0) return utf8;
  // 皮肤 XML 大多是 ANSI(GBK) 存的，UTF-8 解出替换字符就退回 GBK。
  if (gbkDecoder) {
    let hasHigh = false;
    for (let i = 0; i < buf.length; i++) if (buf[i] > 0x7f) { hasHigh = true; break; }
    if (hasHigh) {
      try { return gbkDecoder.decode(buf); } catch { /* ignore */ }
    }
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
// 皮肤可以在 Skin.xml 里用 transparent_color 指定抠色（默认洋红）。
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

function isPNG(buf) {
  return buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}

function isICO(buf) {
  return !!buf && buf.length > 6 && buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0;
}

function decodeBMP(buf) {
  if (buf.length < 26 || buf[0] !== 0x42 || buf[1] !== 0x4d) throw new Error('不是 BMP');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const pixelOffset = dv.getUint32(10, true);
  const headerSize = dv.getUint32(14, true);
  let width, height, bpp, compression = 0, colorsUsed = 0;
  let rMask = 0, gMask = 0, bMask = 0, aMask = 0;

  if (headerSize === 12) {
    width = dv.getUint16(18, true);
    height = dv.getInt16(20, true);
    bpp = dv.getUint16(24, true);
  } else {
    width = dv.getInt32(18, true);
    height = dv.getInt32(22, true);
    bpp = dv.getUint16(28, true);
    compression = dv.getUint32(30, true);
    colorsUsed = dv.getUint32(46, true);
  }

  const topDown = height < 0;
  height = Math.abs(height);
  if (width <= 0 || height <= 0 || width > 8192 || height > 8192) throw new Error('BMP 尺寸异常');

  if (compression === 3 || compression === 6) {
    if (headerSize >= 52) {
      rMask = dv.getUint32(54, true);
      gMask = dv.getUint32(58, true);
      bMask = dv.getUint32(62, true);
      if (headerSize >= 56) aMask = dv.getUint32(66, true);
    } else {
      rMask = dv.getUint32(14 + headerSize, true);
      gMask = dv.getUint32(18 + headerSize, true);
      bMask = dv.getUint32(22 + headerSize, true);
    }
  }

  const paletteCount = colorsUsed || (bpp <= 8 ? 1 << bpp : 0);
  const palette = new Uint8Array(paletteCount * 4);
  const palStart = 14 + headerSize;
  for (let i = 0; i < paletteCount; i++) {
    const o = palStart + i * 4;
    if (o + 3 >= buf.length) break;
    palette[i * 4] = buf[o + 2];
    palette[i * 4 + 1] = buf[o + 1];
    palette[i * 4 + 2] = buf[o];
    palette[i * 4 + 3] = 255;
  }

  const out = new Uint8ClampedArray(width * height * 4);
  const stride = Math.floor((bpp * width + 31) / 32) * 4;

  const maskShift = (mask) => {
    if (!mask) return { shift: 0, max: 0 };
    let shift = 0;
    while (!((mask >>> shift) & 1)) shift++;
    return { shift, max: mask >>> shift };
  };
  const toByte = (v, mask) => {
    const { shift, max } = maskShift(mask);
    if (!max) return 0;
    const x = (v & mask) >>> shift;
    return Math.round((x / max) * 255);
  };

  for (let y = 0; y < height; y++) {
    const srcRow = topDown ? y : height - 1 - y;
    let p = pixelOffset + srcRow * stride;
    let q = y * width * 4;
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0, a = 255;
      if (bpp === 32) {
        const v = dv.getUint32(p, true);
        if (compression === 3 || compression === 6) {
          r = toByte(v, rMask || 0x00ff0000);
          g = toByte(v, gMask || 0x0000ff00);
          b = toByte(v, bMask || 0x000000ff);
          a = aMask ? toByte(v, aMask) : 255;
        } else {
          b = buf[p]; g = buf[p + 1]; r = buf[p + 2]; a = buf[p + 3];
        }
        p += 4;
      } else if (bpp === 24) {
        b = buf[p]; g = buf[p + 1]; r = buf[p + 2]; p += 3;
      } else if (bpp === 16) {
        const v = dv.getUint16(p, true);
        if (compression === 3) {
          r = toByte(v, rMask || 0x7c00);
          g = toByte(v, gMask || 0x03e0);
          b = toByte(v, bMask || 0x001f);
        } else {
          // 16 位 BI_RGB：服务端写入 Buffer 时是截断取整，这里保持同样的口径。
          r = Math.floor(((v >> 10) & 0x1f) * 255 / 31);
          g = Math.floor(((v >> 5) & 0x1f) * 255 / 31);
          b = Math.floor((v & 0x1f) * 255 / 31);
        }
        p += 2;
      } else if (bpp <= 8) {
        let idx;
        if (bpp === 8) { idx = buf[p]; p += 1; }
        else if (bpp === 4) { idx = (x % 2 === 0) ? (buf[p] >> 4) : (buf[p] & 0x0f); if (x % 2 === 1) p += 1; }
        else if (bpp === 1) { idx = (buf[p] >> (7 - (x % 8))) & 1; if (x % 8 === 7) p += 1; }
        else { idx = 0; p += 1; }
        r = palette[idx * 4]; g = palette[idx * 4 + 1]; b = palette[idx * 4 + 2];
      } else {
        throw new Error('不支持的 BMP 位深 ' + bpp);
      }
      out[q] = r; out[q + 1] = g; out[q + 2] = b; out[q + 3] = a;
      q += 4;
    }
  }
  return { width, height, data: out };
}

async function decodePNG(buf) {
  if (!isPNG(buf)) throw new Error('不是 PNG');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let p = 8;
  let width = 0, height = 0, depth = 0, colorType = 0, interlace = 0;
  const idat = [];
  let idatSize = 0;
  let palette = null, trns = null;
  while (p + 8 <= buf.length) {
    const len = dv.getUint32(p, false);
    const type = String.fromCharCode(buf[p + 4], buf[p + 5], buf[p + 6], buf[p + 7]);
    const body = buf.subarray(p + 8, p + 8 + len);
    p += 12 + len;
    if (type === 'IHDR') {
      const bodyDv = new DataView(buf.buffer, buf.byteOffset + (p - 12 - len) + 8, len);
      width = bodyDv.getUint32(0, false);
      height = bodyDv.getUint32(4, false);
      depth = body[8];
      colorType = body[9];
      interlace = body[12];
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') { idat.push(body); idatSize += body.length; }
    else if (type === 'IEND') break;
  }
  if (!width || !height) throw new Error('PNG 缺少 IHDR');
  if (depth !== 8) throw new Error('暂不支持 ' + depth + ' 位 PNG');
  if (interlace) throw new Error('暂不支持隔行 PNG');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error('不支持的 PNG 颜色类型 ' + colorType);

  const raw = await inflateBytes(concatBytes(idat, idatSize), 'deflate');
  const bpp = channels;
  const stride = width * bpp;
  const out = new Uint8ClampedArray(width * height * 4);
  let prev = new Uint8Array(stride);
  let offset = 0;

  for (let y = 0; y < height; y++) {
    const filter = raw[offset++];
    const line = raw.slice(offset, offset + stride);
    offset += stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? line[x - bpp] : 0;
      const b = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
      }
      line[x] = v & 0xff;
    }
    prev = line;
    for (let x = 0; x < width; x++) {
      const q = (y * width + x) * 4;
      if (colorType === 6) {
        out[q] = line[x * 4]; out[q + 1] = line[x * 4 + 1]; out[q + 2] = line[x * 4 + 2]; out[q + 3] = line[x * 4 + 3];
      } else if (colorType === 2) {
        out[q] = line[x * 3]; out[q + 1] = line[x * 3 + 1]; out[q + 2] = line[x * 3 + 2]; out[q + 3] = 255;
      } else if (colorType === 0) {
        const g = line[x]; out[q] = g; out[q + 1] = g; out[q + 2] = g; out[q + 3] = 255;
      } else if (colorType === 4) {
        const g = line[x * 2]; out[q] = g; out[q + 1] = g; out[q + 2] = g; out[q + 3] = line[x * 2 + 1];
      } else if (colorType === 3) {
        const idx = line[x];
        if (palette && idx * 3 + 2 < palette.length) {
          out[q] = palette[idx * 3]; out[q + 1] = palette[idx * 3 + 1]; out[q + 2] = palette[idx * 3 + 2];
        }
        out[q + 3] = (trns && idx < trns.length) ? trns[idx] : 255;
      }
    }
  }
  return { width, height, data: out };
}

// 超出内置解码器范围（隔行/16 位 PNG 等）时退回浏览器原生解码。
async function decodeNative(bytes, mime) {
  const blob = new Blob([bytes], { type: mime });
  const source = await createImageBitmap(blob);
  const w = source.width;
  const h = source.height;
  let canvas, ctx;
  if (typeof OffscreenCanvas !== 'undefined') {
    canvas = new OffscreenCanvas(w, h);
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  } else {
    canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  }
  ctx.drawImage(source, 0, 0);
  if (source.close) source.close();
  const im = ctx.getImageData(0, 0, w, h);
  return { width: w, height: h, data: im.data };
}

async function decodePNGSmart(bytes) {
  try {
    return await decodePNG(bytes);
  } catch {
    return decodeNative(bytes, 'image/png');
  }
}

function decodeDIB(buf, offset, width, height, bitCount) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const headerSize = dv.getUint32(offset, true);
  const compression = dv.getUint32(offset + 16, true);
  if (compression !== 0) throw new Error('ICO 不支持压缩位图');
  const xorStride = Math.floor((bitCount * width + 31) / 32) * 4;
  const xorSize = xorStride * height;
  const paletteOffset = offset + headerSize;
  let paletteCount = 0;
  if (bitCount <= 8) {
    const clrUsed = dv.getUint32(offset + 32, true);
    paletteCount = clrUsed || (1 << bitCount);
  }
  const xorOffset = offset + headerSize + paletteCount * 4;
  const andOffset = xorOffset + xorSize;
  const andStride = Math.floor((width + 31) / 32) * 4;

  // 32 位图标有些工具导出的 alpha 全是 0，这时退回 AND 掩码，规则与 server/lib/ico.js 一致。
  let anyAlpha = false;
  if (bitCount === 32) {
    for (let i = xorOffset + 3; i < Math.min(buf.length, xorOffset + xorSize); i += 4) {
      if (buf[i]) { anyAlpha = true; break; }
    }
  }
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const srcRow = xorOffset + (height - 1 - y) * xorStride;
    const andRow = andOffset + (height - 1 - y) * andStride;
    for (let x = 0; x < width; x++) {
      const q = (y * width + x) * 4;
      let r = 0, g = 0, b = 0, a = 255;
      if (bitCount === 32) {
        const p = srcRow + x * 4;
        if (p + 3 >= buf.length) continue;
        b = buf[p]; g = buf[p + 1]; r = buf[p + 2]; a = buf[p + 3];
        if (anyAlpha) {
          out[q] = r; out[q + 1] = g; out[q + 2] = b; out[q + 3] = a;
          continue;
        }
      } else if (bitCount === 24) {
        const p = srcRow + x * 3;
        if (p + 2 >= buf.length) continue;
        b = buf[p]; g = buf[p + 1]; r = buf[p + 2];
      } else {
        let index = 0;
        if (bitCount === 8) index = buf[srcRow + x] || 0;
        else if (bitCount === 4) {
          const byte = buf[srcRow + (x >> 1)] || 0;
          index = (x & 1) ? (byte & 0x0f) : (byte >> 4);
        } else {
          const byte = buf[srcRow + (x >> 3)] || 0;
          index = (byte >> (7 - (x & 7))) & 1;
        }
        const p = paletteOffset + index * 4;
        b = buf[p] || 0; g = buf[p + 1] || 0; r = buf[p + 2] || 0;
      }
      if (bitCount !== 32 || !anyAlpha) {
        const maskByte = buf[andRow + (x >> 3)] || 0;
        if ((maskByte >> (7 - (x & 7))) & 1) a = 0;
      }
      out[q] = r; out[q + 1] = g; out[q + 2] = b; out[q + 3] = a;
    }
  }
  return { width, height, data: out };
}

async function decodeICO(buf) {
  if (!isICO(buf)) throw new Error('不是 ICO');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const count = dv.getUint16(4, true);
  const entries = [];
  for (let i = 0; i < count; i++) {
    const p = 6 + i * 16;
    if (p + 16 > buf.length) break;
    const w = buf[p] === 0 ? 256 : buf[p];
    const h = buf[p + 1] === 0 ? 256 : buf[p + 1];
    const bitCount = dv.getUint16(p + 6, true);
    const size = dv.getUint32(p + 8, true);
    const offset = dv.getUint32(p + 12, true);
    if (!size || offset + size > buf.length) continue;
    entries.push({ w, h, bitCount, size, offset });
  }
  if (!entries.length) throw new Error('ICO 没有可用图块');
  entries.sort((a, b) => {
    const score = (e) => (e.w <= 64 && e.h <= 64 ? 100000 : 0) + e.w * e.h + e.bitCount;
    return score(b) - score(a);
  });
  const pick = entries[0];
  const body = buf.subarray(pick.offset, pick.offset + pick.size);
  if (isPNG(body)) return decodePNGSmart(body);
  const headerHeight = dv.getInt32(pick.offset + 8, true);
  const width = dv.getInt32(pick.offset + 4, true) || pick.w;
  const height = Math.max(1, Math.abs(headerHeight) / 2 || pick.h);
  const bitCount = dv.getUint16(pick.offset + 14, true) || pick.bitCount || 32;
  return decodeDIB(buf, pick.offset, width, height, bitCount);
}

async function decodeImage(bytes, key) {
  let img;
  if (isICO(bytes)) img = await decodeICO(bytes);
  else if (isPNG(bytes)) img = await decodePNGSmart(bytes);
  else img = decodeBMP(bytes);
  return keyColor(img, key || [255, 0, 255]);
}

// ---------------------------------------------------------------- 清单解析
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
  desklrc: 'desklrc_bar',
};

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
  const face = (fields[fields.length - 1] || '').replace(/^[\s"]+|[\s"]+$/g, '');
  return { face, px };
}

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
  set('top2', parseHexColor(get('spectrumtopcolor0')));
  set('blurScope', parseHexColor(get('blurscopecolor')));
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
  const player = findDeep(doc, 'player');
  if (!player) return null;
  const rect = (key) => parseRect(player.attrs[String(key).toLowerCase()]);
  const visible = (key, fallback) => {
    const v = player.attrs[String(key).toLowerCase()];
    if (v == null || v === '') return fallback;
    return !(v === '0' || v === 'false');
  };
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

function parsePanel(node) {
  if (!node) return null;
  const layout = {
    background: attr(node, 'image'),
    declared: parseRect(attr(node, 'position', 'position0')),
    resize: parseRect(attr(node, 'resize_rect', 'resize_rect0')),
    tile: attr(node, 'resize_tile') === '1',
    eqInterval: parseInt(attr(node, 'eq_interval', 'eeq_interval'), 10) || 0,
    icon: attr(node, 'icon', 'image'),
    transparentColor: attr(node, 'transparent_color'),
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
  for (const [src, dst] of [['close0', 'close'], ['ontop0', 'ontop'], ['title0', 'title'],
    ['open0', 'open'], ['lyric0', 'lyric']]) {
    if (layout.elements[src] && !layout.elements[dst]) layout.elements[dst] = layout.elements[src];
  }
  return layout;
}

// ---------------------------------------------------------------- 皮肤包
class SkinPackage {
  constructor(entry, zip, signal) {
    this.entry = entry;
    this.base = entry.file || entry.base || entry.id;
    this.zip = zip;
    this.signal = signal;
    this.imageCache = new Map();
    this.bitmapCache = new Map();
    this.panelKeys = new Map();
    this.keyColor = [255, 0, 255];
    this.manifest = null;
  }

  async _readXml(name) {
    const buf = await this.zip.read(name);
    return buf ? decodeText(buf) : null;
  }

  async _imageInfo(name) {
    if (!name) return null;
    const cacheKey = 'info:' + normalize(name);
    if (this.imageCache.has(cacheKey)) return this.imageCache.get(cacheKey);
    let info = null;
    try {
      const img = await this._decodeNamed(name);
      if (img) info = { width: img.width, height: img.height };
    } catch { info = null; }
    this.imageCache.set(cacheKey, info);
    return info;
  }

  async _decodeNamed(name) {
    if (!name) return null;
    const key = 'img:' + normalize(name);
    if (this.imageCache.has(key)) return this.imageCache.get(key);
    let img = null;
    try {
      const bytes = await this.zip.read(name);
      if (bytes) {
        const panelKey = this.panelKeys.get(String(name).replace(/\\/g, '/').toLowerCase());
        img = await decodeImage(bytes, panelKey || this.keyColor);
      }
    } catch { img = null; }
    this.imageCache.set(key, img);
    return img;
  }

  async _readColors(sections) {
    const out = {
      list: { text: null, highlight: null, select: null, bg: null, bg2: null, hasSelect: false, face: '', px: 0 },
      lyric: { text: null, highlight: null, bg: null, face: '', px: 0, lineGap: 0 },
      visual: { top: null, mid: null, bottom: null, peak: null },
    };
    const read = async (name, kinds) => {
      const text = await this._readXml(name);
      if (text == null) return null;
      const catalog = {};
      for (const kind of kinds) catalog[kind] = findDeep(parseXML(text), kind);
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
      await read('Playlist.xml', ['playlist']),
      await read('Lyric.xml', ['lyric']),
      await read('Visual.xml', ['visual']),
    ].filter(Boolean);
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

  async _buildAssetMap(panels) {
    const assets = {};
    const add = async (name) => {
      if (!name) return;
      const info = await this._imageInfo(name);
      if (!info) return;
      const key = name.replace(/\\/g, '/').toLowerCase();
      if (assets[key]) return;
      // 纯前端模式下资产由 SkinModel 的 loader 按 key 取位图，不再拼服务端 URL。
      assets[key] = key;
    };
    for (const layout of Object.values(panels)) {
      await add(layout.background);
      await add(layout.icon);
      for (const child of Object.values(layout.elements)) {
        await add(child.attrs.image);
        await add(child.attrs.icon);
        for (const [key, value] of Object.entries(child.attrs)) {
          if (/_image$/.test(key) || key === 'ckbox_image') await add(value);
        }
      }
    }
    for (const name of ['play.bmp', 'pause.bmp', 'prev.bmp', 'next.bmp', 'stop.bmp', 'mute.bmp',
      'playlist.bmp', 'equalizer.bmp', 'lyric.bmp', 'minimize.bmp', 'minimode.bmp', 'close.bmp',
      'number.bmp', 'eq_enabled.bmp', 'eq_reset.bmp', 'eq_profile.bmp', 'progress_fill.bmp',
      'progress_thumb.bmp', 'volume_fill.bmp', 'volume_thumb.bmp', 'scrollbar_bar.bmp',
      'scrollbar_button.bmp', 'scrollbar_thumb.bmp']) {
      await add(name);
    }
    return assets;
  }

  async _readExternalManifest() {
    const candidates = [encodeURIComponent(this.base) + '.skn.xml', 'manifest.xml'];
    for (const name of candidates) {
      try {
        const res = await fetch('skins/' + name, { signal: this.signal });
        if (!res.ok) continue;
        const buf = new Uint8Array(await res.arrayBuffer());
        const manifest = parseManifest(decodeText(buf));
        if (manifest) return manifest;
      } catch (err) {
        if (err && err.name === 'AbortError') throw err;
      }
    }
    return null;
  }

  async ensureLoaded() {
    if (this.manifest) return this.manifest;
    let xmlBuf = await this.zip.read('Skin.xml');
    if (!xmlBuf) xmlBuf = await this.zip.read('skin.xml');
    if (!xmlBuf) throw new Error('包里没有 Skin.xml');
    const doc = parseXML(decodeText(xmlBuf));
    const root = doc.children.find((c) => c.name === 'skin') || doc.children[0] || { attrs: {} };

    const name = attr(root, 'name') || this.base;
    const declaredKey = parseHexColor(attr(root, 'transparent_color'));
    this.keyColor = declaredKey ? [declaredKey[1], declaredKey[2], declaredKey[3]] : [255, 0, 255];
    const panels = {};

    const registerKey = (layout) => {
      const key = parseHexColor(layout.transparentColor);
      if (!key) return;
      const rgb = [key[1], key[2], key[3]];
      const names = [layout.background, layout.icon];
      for (const element of Object.values(layout.elements)) {
        names.push(element.attrs.image, element.attrs.icon);
        for (const [attrName, value] of Object.entries(element.attrs)) {
          if (/_image$/.test(attrName) || attrName === 'ckbox_image') names.push(value);
        }
      }
      for (const n of names) {
        if (!n) continue;
        this.panelKeys.set(n.replace(/\\/g, '/').toLowerCase(), rgb);
      }
    };

    for (const [key, section] of Object.entries(PANEL_SECTIONS)) {
      const node = root.children.find((c) => c.name === section) || findChild(doc, section);
      const layout = parsePanel(node);
      if (layout) {
        registerKey(layout);
        const bg = await this._imageInfo(layout.background);
        if (bg) { layout.width = bg.width; layout.height = bg.height; }
        else if (layout.declared) { layout.width = layout.declared.width; layout.height = layout.declared.height; }
        panels[key] = layout;
      }
    }
    if (!panels.player) throw new Error('皮肤缺少 player_window');
    if (!panels.player.background) {
      const fallback = await this._imageInfo('player_skin.bmp');
      if (fallback) {
        panels.player.background = 'player_skin.bmp';
        panels.player.width = fallback.width;
        panels.player.height = fallback.height;
      }
    }
    const fallbacks = { playlist: ['playlist_skin.bmp'], lyric: ['lyric_skin.bmp'], eq: ['eq_skin.bmp'], mini: ['mini-player.bmp', 'mini_skin.bmp'] };
    for (const [key, list] of Object.entries(fallbacks)) {
      if (!panels[key]) continue;
      if (panels[key].background) continue;
      for (const candidate of list) {
        const info = await this._imageInfo(candidate);
        if (info) { panels[key].background = candidate; panels[key].width = info.width; panels[key].height = info.height; break; }
      }
    }
    if (!panels.visualWindow) {
      const node = root.children.find((c) => c.name === 'browser_window');
      if (node) panels.browser = parsePanel(node);
    }
    if (panels.browser && !panels.browser.background) {
      for (const candidate of ['browser_skin.bmp', 'skn_bro.bmp']) {
        const info = await this._imageInfo(candidate);
        if (info) { panels.browser.background = candidate; panels.browser.width = info.width; panels.browser.height = info.height; break; }
      }
    }

    const windowRects = await this._readExternalManifest();
    const colors = await this._readColors(windowRects && windowRects.sections);
    const playerBg = await this._decodeNamed(panels.player.background);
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
      id: this.entry.id,
      file: this.base + '.skn',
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
      windowRects,
      assets: await this._buildAssetMap(panels),
      loadNote: 'static',
    };
    // 清单建好之后释放原始像素缓存：后续按需从 RGBA 转 ImageBitmap。
    return this.manifest;
  }

  // 给 SkinModel 用：按资产 key 返回可绘制的 ImageBitmap（或 canvas 兜底）。
  loadBitmap(key) {
    const norm = normalize(key);
    if (this.bitmapCache.has(norm)) return this.bitmapCache.get(norm);
    const task = (async () => {
      const img = await this._decodeNamed(norm);
      if (!img || !img.width || !img.height) return null;
      const data = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
      try {
        const bmp = await createImageBitmap(data);
        return { img: bmp, w: img.width, h: img.height };
      } catch {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.putImageData(data, 0, 0);
        return { img: canvas, w: img.width, h: img.height };
      }
    })();
    this.bitmapCache.set(norm, task);
    return task;
  }
}

// ---------------------------------------------------------------- 静态入口
let indexPromise = null;

export function fetchSkinIndex() {
  if (!indexPromise) {
    indexPromise = fetch('skins/index.json', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('皮肤索引读取失败：' + res.status);
        const data = await res.json();
        return Array.isArray(data.skins) ? data.skins : [];
      })
      .catch((err) => {
        indexPromise = null;
        throw err;
      });
  }
  return indexPromise;
}

const metaCache = new Map();

// 皮肤菜单按需读取名称/作者：只解压 Skin.xml，不解码任何位图，一页 12 套开销很小。
export function loadSkinMeta(entry) {
  const key = entry && entry.id;
  if (!key) return Promise.reject(new Error('缺少皮肤条目'));
  if (metaCache.has(key)) return metaCache.get(key);
  const task = (async () => {
    const res = await fetch(entry.skn);
    if (!res.ok) throw new Error('皮肤包读取失败：' + res.status);
    const zip = new ZipArchive(await res.arrayBuffer());
    let buf = await zip.read('Skin.xml');
    if (!buf) buf = await zip.read('skin.xml');
    if (!buf) throw new Error('包里没有 Skin.xml');
    const doc = parseXML(decodeText(buf));
    const root = doc.children.find((c) => c.name === 'skin') || doc.children[0] || { attrs: {} };
    const base = String(entry.file || entry.id || '').replace(/\.skn$/i, '');
    return { name: attr(root, 'name') || base, author: attr(root, 'author') || '' };
  })();
  metaCache.set(key, task);
  task.catch(() => metaCache.delete(key));
  return task;
}

export async function loadSkinPackage(id, { signal } = {}) {
  const skins = await fetchSkinIndex();
  const entry = skins.find((s) => s.id === id);
  if (!entry) throw new Error('皮肤不存在：' + id);
  const res = await fetch(entry.skn, { signal });
  if (!res.ok) throw new Error('皮肤包读取失败：' + res.status);
  const zip = new ZipArchive(await res.arrayBuffer());
  const pkg = new SkinPackage(entry, zip, signal);
  const manifest = await pkg.ensureLoaded();
  return { manifest, loadBitmap: (key) => pkg.loadBitmap(key) };
}