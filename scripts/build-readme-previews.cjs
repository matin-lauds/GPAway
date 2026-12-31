'use strict'

// Optional documentation task. Run with FFmpeg and libwebp after replacing a
// screenshot. GitHub requests even the images inside collapsed details.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const page = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
let count = 0
let bytes = 0

for (const line of page.split('\n')) {
  for (const [, original] of line.matchAll(/\]\((docs\/screenshots\/[a-z0-9/-]+\.(?:png|webp))\)/g)) {
    const source = path.join(root, original)
    const preview = path.join(root, original.replace('docs/screenshots/', 'docs/previews/').replace(/\.png$/, '.webp'))
    const primary = original.endsWith('.png')
    const paired = line.startsWith('|')
    const maxWidth = primary ? (paired ? 1080 : 1800) : (paired ? 816 : 1060)
    const quality = primary ? 93 : 86
    if (!fs.existsSync(preview) || fs.statSync(preview).mtimeMs < fs.statSync(source).mtimeMs || process.argv.includes('--force')) {
      fs.mkdirSync(path.dirname(preview), { recursive: true })
      const encoded = execFileSync('ffmpeg', [
        '-hide_banner', '-loglevel', 'error', '-nostdin', '-i', source,
        '-vf', "scale='min(iw," + maxWidth + ")':-1:flags=lanczos,format=yuv420p",
        '-map_metadata', '-1', '-frames:v', '1', '-c:v', 'libwebp', '-quality', String(quality),
        '-compression_level', '5', '-f', 'webp', 'pipe:1'
      ], { windowsHide: true, timeout: 30000 })
      if (encoded.toString('ascii', 8, 16) !== 'WEBPVP8 ') throw Error('Invalid WebP preview for ' + original)
      fs.writeFileSync(preview, encoded)
    }
    bytes += fs.statSync(preview).size
    count++
  }
}

if (!count) throw Error('No screenshot links found')
console.log('README previews', count, 'files,', bytes, 'bytes')
