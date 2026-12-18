'use strict';
// 只读 zip 解析。千音爱听的 .skn 就是一个普通 zip（deflate 或 store）。
// 皮肤包只在内存里解析，不落盘、不解压到临时目录。
const fs = require('fs');
const zlib = require('zlib');

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

class ZipArchive {
  constructor(buffer) {
    this.buf = buffer;
    this.entries = new Map(); // 小写路径 -> entry
    this.order = [];
    this._parse();
  }

  static open(file) {
    return new ZipArchive(fs.readFileSync(file));
  }

  _parse() {
    const buf = this.buf;
    let eocd = -1;
    const min = Math.max(0, buf.length - 0xffff - 22);
    for (let i = buf.length - 22; i >= min; i--) {
      if (buf.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('不是可读的 zip：找不到中央目录');
    const count = buf.readUInt16LE(eocd + 10);
    const cenSize = buf.readUInt32LE(eocd + 12);
    const cenOff = buf.readUInt32LE(eocd + 16);
    if (cenOff === 0xffffffff) throw new Error('zip64 暂不支持');
    let p = cenOff;
    const cenEnd = Math.min(buf.length, cenOff + cenSize);
    for (let i = 0; i < count && p + 46 <= cenEnd; i++) {
      if (buf.readUInt32LE(p) !== CEN_SIG) break;
      const flags = buf.readUInt16LE(p + 8);
      const method = buf.readUInt16LE(p + 10);
      const compSize = buf.readUInt32LE(p + 20);
      const rawSize = buf.readUInt32LE(p + 24);
      const nameLen = buf.readUInt16LE(p + 28);
      const extraLen = buf.readUInt16LE(p + 30);
      const commentLen = buf.readUInt16LE(p + 32);
      const localOff = buf.readUInt32LE(p + 42);
      const nameBuf = buf.subarray(p + 46, p + 46 + nameLen);
      // flag bit 11 = UTF-8；否则按 latin1 读，皮肤包里的名字基本都是 ASCII。
      const name = (flags & 0x800) ? nameBuf.toString('utf8') : nameBuf.toString('latin1');
      p += 46 + nameLen + extraLen + commentLen;
      if (name.endsWith('/')) continue;
      const entry = { name, method, compSize, rawSize, localOff, flags };
      const key = name.replace(/\\/g, '/').toLowerCase();
      this.entries.set(key, entry);
      this.order.push(entry);
    }
    if (!this.entries.size) throw new Error('zip 中央目录为空');
  }

  has(name) { return this.entries.has(normalize(name)); }

  raw(entry) {
    const buf = this.buf;
    const p = entry.localOff;
    if (buf.readUInt32LE(p) !== LOC_SIG) throw new Error('zip 本地头损坏：' + entry.name);
    const nameLen = buf.readUInt16LE(p + 26);
    const extraLen = buf.readUInt16LE(p + 28);
    const start = p + 30 + nameLen + extraLen;
    return buf.subarray(start, start + entry.compSize);
  }

  read(name) {
    const entry = this.entries.get(normalize(name));
    if (!entry) return null;
    const data = this.raw(entry);
    if (entry.method === 0) return Buffer.from(data);
    if (entry.method === 8) return zlib.inflateRawSync(data);
    throw new Error('不支持的压缩方式 ' + entry.method + '：' + entry.name);
  }

  entry(name) { return this.entries.get(normalize(name)) || null; }
}

function normalize(name) {
  return String(name).replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
}

module.exports = { ZipArchive, normalize };
