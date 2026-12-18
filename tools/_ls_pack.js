'use strict';
const path = require('path');
const { ZipArchive } = require('../server/lib/zip');
const ROOT = path.join(__dirname, '..', 'server', 'skins');
for (const pack of process.argv.slice(2)) {
  const zip = ZipArchive.open(path.join(ROOT, pack));
  const names = zip.names ? zip.names() : [];
  console.log('--- ' + pack + '  (' + names.length + ' files)');
  console.log(names.filter((n) => /open|bmp|png/i.test(n)).slice(0, 40).join('\n'));
}
