/**
 * Genera iconos PWA desde `public/brand/blu3-logo.png` (recortado, sin fondo).
 * Preferible: `python scripts/rebuild_blu3_icons.py` (también regenera Android).
 *
 * Requiere sharp. Ejecutar: node scripts/generate-pwa-icons.mjs
 */
import { existsSync } from 'fs'
import sharp from 'sharp'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const publicDir = join(__dirname, '..', 'public')
const logoPath = join(publicDir, 'brand', 'blu3-logo.png')

const W = 512
const bg = '#1A1D22'

if (!existsSync(logoPath)) {
  console.error(`No se encuentra el logo: ${logoPath}`)
  process.exit(1)
}

/**
 * Logo centrado ocupando casi todo el canvas (sin letterboxing exagerado).
 * @param {number} fill - fracción del lado del canvas (0–1).
 */
async function composeIcon(fill) {
  const innerMax = Math.round(W * fill)
  const logoBuf = await sharp(logoPath)
    .resize(innerMax, innerMax, { fit: 'inside', withoutEnlargement: false })
    .toBuffer()

  return sharp({
    create: { width: W, height: W, channels: 4, background: bg },
  }).composite([{ input: logoBuf, gravity: 'center' }])
}

const anyImg = await composeIcon(0.94)
await anyImg.png().toFile(join(publicDir, 'icon-512.png'))
await anyImg.png().toFile(join(publicDir, 'icon512_rounded.png'))

const small = await composeIcon(0.94)
await sharp(await small.png().toBuffer())
  .resize(192, 192)
  .png()
  .toFile(join(publicDir, 'icon-192.png'))

const maskableImg = await composeIcon(0.78)
await maskableImg.png().toFile(join(publicDir, 'icon512_maskable.png'))

console.log('OK: icon-192/512 + icon512_rounded/maskable (desde brand/blu3-logo.png)')