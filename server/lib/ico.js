'use strict';
// ICO 解码：皮肤里 68 处 icon 指向 TTPlayer.ico / icon.ico，客户端用 GDI+ 能直接画，
// 网页版原来只会解 BMP/PNG，这类图标一律 404 退化成内置音符。
// 输出与 decodeBMP/decodePNG 一致：{ width, height, data: RGBA Buffer }。
const { decodePNG, isPNG } = require('./png');

function isICO(buf) {
  return !!buf && buf.length > 6 && buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0;
}

function decodeDIB(buf, offset, width, height, bitCount) {
  const headerSize = buf.readUInt32LE(offset);
  const compression = buf.readUInt32LE(offset + 16);
  if (compression !== 0) throw new Error('ICO 不支持压缩位图');
  const xorStride = Math.floor((bitCount * width + 31) / 32) * 4;
  const xorSize = xorStride * height;
  let paletteOffset = offset + headerSize;
  let paletteCount = 0;
  if (bitCount <= 8) {
    const clrUsed = buf.readUInt32LE(offset + 32);
    paletteCount = clrUsed || (1 << bitCount);
  }
  const xorOffset = offset + headerSize + paletteCount * 4;
  const andOffset = xorOffset + xorSize;
  const andStride = Math.floor((width + 31) / 32) * 4;

  // 32 位图标应当是带 alpha 的；但有些工具导出的 ICO 整张 alpha 都是 0，
  // 这时只能退回 AND 掩码。先扫一遍再画，避免同一张图里前后两半用两套规则。
  let anyAlpha = false;
  if (bitCount === 32) {
    for (let i = xorOffset + 3; i < Math.min(buf.length, xorOffset + xorSize); i += 4) {
      if (buf[i]) { anyAlpha = true; break; }
    }
  }
  const out = Buffer.alloc(width * height * 4);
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
          // 有 alpha 就完全信它，不再看掩码
          out[q] = r; out[q + 1] = g; out[q + 2] = b; out[q + 3] = a;
          continue;
        }
      } else if (bitCount === 24) {
        const p = srcRow + x * 3;
        if (p + 2 >= buf.length) continue;
        b = buf[p]; g = buf[p + 1]; r = buf[p + 2];
      } else {
        // 1/4/8 位：取调色板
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
        // AND 掩码：1 表示透明
        const maskByte = buf[andRow + (x >> 3)] || 0;
        if ((maskByte >> (7 - (x & 7))) & 1) a = 0;
      }
      out[q] = r; out[q + 1] = g; out[q + 2] = b; out[q + 3] = a;
    }
  }
  return { width, height, data: out };
}

// 一个 .ico 里常有多档尺寸：取最接近 32×32 的那档，客户端图标位一般也就这么大。
function decodeICO(buf) {
  if (!isICO(buf)) throw new Error('不是 ICO');
  const count = buf.readUInt16LE(4);
  const entries = [];
  for (let i = 0; i < count; i++) {
    const p = 6 + i * 16;
    if (p + 16 > buf.length) break;
    const w = buf[p] === 0 ? 256 : buf[p];
    const h = buf[p + 1] === 0 ? 256 : buf[p + 1];
    const bitCount = buf.readUInt16LE(p + 6);
    const size = buf.readUInt32LE(p + 8);
    const offset = buf.readUInt32LE(p + 12);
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
  if (isPNG(body)) {
    const img = decodePNG(body);
    return img;
  }
  const headerHeight = buf.readInt32LE(pick.offset + 8);
  const width = buf.readInt32LE(pick.offset + 4) || pick.w;
  const height = Math.max(1, Math.abs(headerHeight) / 2 || pick.h);
  const bitCount = buf.readUInt16LE(pick.offset + 14) || pick.bitCount || 32;
  return decodeDIB(buf, pick.offset, width, height, bitCount);
}

module.exports = { decodeICO, isICO };
