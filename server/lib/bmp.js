'use strict';
// BMP 解码（BI_RGB 的 1/4/8/16/24/32 位 + BI_BITFIELDS 16/32 位）。
// 皮肤里的位图基本都是 24 位或 32 位未压缩位图，少量 8 位调色板图。
// 输出统一为 { width, height, data: RGBA Buffer }。

function decodeBMP(buf) {
  if (buf.length < 26 || buf[0] !== 0x42 || buf[1] !== 0x4d) throw new Error('不是 BMP');
  const pixelOffset = buf.readUInt32LE(10);
  const headerSize = buf.readUInt32LE(14);
  let width, height, bpp, compression = 0, colorsUsed = 0;
  let rMask = 0, gMask = 0, bMask = 0, aMask = 0;

  if (headerSize === 12) {
    width = buf.readUInt16LE(18);
    height = buf.readInt16LE(20);
    bpp = buf.readUInt16LE(24);
  } else {
    width = buf.readInt32LE(18);
    height = buf.readInt32LE(22);
    bpp = buf.readUInt16LE(28);
    compression = buf.readUInt32LE(30);
    colorsUsed = buf.readUInt32LE(46);
  }

  const topDown = height < 0;
  height = Math.abs(height);
  if (width <= 0 || height <= 0 || width > 8192 || height > 8192) throw new Error('BMP 尺寸异常');

  if (compression === 3 || compression === 6) {
    if (headerSize >= 52) {
      rMask = buf.readUInt32LE(54);
      gMask = buf.readUInt32LE(58);
      bMask = buf.readUInt32LE(62);
      if (headerSize >= 56) aMask = buf.readUInt32LE(66);
    } else {
      rMask = buf.readUInt32LE(14 + headerSize);
      gMask = buf.readUInt32LE(18 + headerSize);
      bMask = buf.readUInt32LE(22 + headerSize);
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

  const out = Buffer.alloc(width * height * 4);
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
        const v = buf.readUInt32LE(p);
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
        const v = buf.readUInt16LE(p);
        if (compression === 3) {
          r = toByte(v, rMask || 0x7c00);
          g = toByte(v, gMask || 0x03e0);
          b = toByte(v, bMask || 0x001f);
        } else {
          r = ((v >> 10) & 0x1f) * 255 / 31;
          g = ((v >> 5) & 0x1f) * 255 / 31;
          b = (v & 0x1f) * 255 / 31;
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

module.exports = { decodeBMP };
