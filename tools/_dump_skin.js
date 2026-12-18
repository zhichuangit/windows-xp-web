'use strict';
const path = require('path');
const { ZipArchive } = require('../server/lib/zip');
const ROOT = path.join(__dirname, '..', 'server', 'skins');
const name = process.argv[2];
const which = process.argv[3] || 'Skin.xml';
const zip = ZipArchive.open(path.join(ROOT, name));
let buf = zip.read(which);
if (!buf) buf = zip.read(which.toLowerCase());
if (!buf) { console.log('缺少', which); process.exit(0); }
let s = buf.toString('utf8');
if ((s.match(/\uFFFD/g) || []).length) { try { s = new TextDecoder('gbk').decode(buf); } catch {} }
console.log(s.replace(/^\uFEFF/, ''));
