'use strict';
// 抽一套皮肤把 Skin.xml 打出来，人工核对 lyric_window / mini_window / desklrc 的真实写法。
const fs = require('fs');
const path = require('path');
const { ZipArchive } = require('../server/lib/zip');

const dir = path.join(__dirname, '..', 'server', 'skins');
const want = process.argv[2] || "Let's Seven.skn";
const z = ZipArchive.open(path.join(dir, want));
const buf = z.read('Skin.xml') || z.read('skin.xml');
const txt = buf.toString('utf8');
console.log('===', want, '===', txt.length, 'chars');
console.log(txt);
