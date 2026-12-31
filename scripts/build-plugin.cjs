const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const root = path.resolve(__dirname, '..');
const pluginDir = path.join(root, 'assets', 'plugin');

const zipEntries = [
  { name: 'LICENSE', src: path.join(root, 'LICENSE') },
  { name: 'assets/fonts/noto-serif-ofl.txt', src: path.join(root,'assets','fonts','noto-serif-ofl.txt') },
  ...['en','zh_CN','zh_TW'].map(locale=>({name:'_locales/'+locale+'/messages.json',src:path.join(pluginDir,'_locales',locale,'messages.json')})),
  { name: 'content-gpaway.js', src: path.join(pluginDir, 'content-gpaway.js') },
  { name: 'content-keanwise.js', src: path.join(pluginDir, 'content-keanwise.js') },
  { name: 'manifest.json', src: path.join(pluginDir, 'manifest.json') },
  { name: 'popup.html', src: path.join(pluginDir, 'popup.html') },
  { name: 'popup.js', src: path.join(pluginDir, 'popup.js') },
  // The popup, translations and styles are versioned with the reader; no remote UI receives scan data.
  ...['plugin-ui/popup.html', 'plugin-ui/popup.js', 'i18n-zh-hant.js', 'gpaway-logo.svg',
      'fonts/noto-serif-sc-Regular.woff2', 'fonts/noto-serif-sc-Bold.woff2']
    .map(file => ({name:'assets/' + file, src:path.join(root, 'assets', file)})),
  { name: 'icon-32.png', src: path.join(root, 'favicon.png') },
  { name: 'icon-128.png', src: path.join(root, 'apple-touch-icon.png') }
];

JSON.parse(fs.readFileSync(path.join(pluginDir, 'manifest.json'), 'utf8'));

const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[i] = c >>> 0;
}
// 计算ZIP条目的校验值。
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// 打包浏览器插件。
function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const { name, src } of entries) {
    const raw = fs.readFileSync(src);
    const comp = zlib.deflateRawSync(raw, { level: 9 });
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(raw);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0x588e, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    localParts.push(lh, nameBuf, comp);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(0, 12);
    ch.writeUInt16LE(0x588e, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt16LE(0, 38);
    ch.writeUInt32LE(offset, 42);
    centralParts.push(ch, nameBuf);

    offset += lh.length + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, cd, eocd]);
}

const zipBuf = buildZip(zipEntries);
const zipOutPath = path.join(root, 'assets', 'GPAway-course-sync-plugin.zip');
fs.writeFileSync(zipOutPath, zipBuf);
