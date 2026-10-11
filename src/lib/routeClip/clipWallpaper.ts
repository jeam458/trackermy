export type WallpaperMark = {
  kind: WallpaperIcon
  x: number
  y: number
  rot: number
  size: number
}

export type WallpaperIcon =
  | 'bike'
  | 'wheel'
  | 'helmet'
  | 'mountain'
  | 'sun'
  | 'chakana'
  | 'wrench'
  | 'dog'
  | 'bottle'
  | 'circle'
  | 'triangle'
  | 'diamond'

const ICONS: WallpaperIcon[] = [
  'bike',
  'wheel',
  'helmet',
  'mountain',
  'sun',
  'chakana',
  'wrench',
  'dog',
  'bottle',
  'circle',
  'triangle',
  'diamond',
]

function hashSeed(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Rejilla desfasada, como el fondo de WhatsApp: mismo trazo, giro leve, hueco entre iconos. */
export function wallpaperMarks(seed: string, width: number, height: number): WallpaperMark[] {
  const rand = mulberry32(hashSeed(seed || 'blu3'))
  const gap = Math.max(92, Math.round(Math.min(width, height) * 0.16))
  const marks: WallpaperMark[] = []
  let row = 0
  for (let y = gap * 0.45; y < height + gap * 0.2; y += gap) {
    const stagger = row % 2 === 0 ? gap * 0.18 : gap * 0.62
    for (let x = stagger; x < width + gap * 0.2; x += gap) {
      marks.push({
        kind: ICONS[Math.floor(rand() * ICONS.length)]!,
        x: x + (rand() - 0.5) * gap * 0.28,
        y: y + (rand() - 0.5) * gap * 0.22,
        rot: (rand() - 0.5) * 0.8,
        size: gap * (0.34 + rand() * 0.12),
      })
    }
    row += 1
  }
  return marks
}

function strokeIcon(ctx: CanvasRenderingContext2D, kind: WallpaperIcon) {
  ctx.beginPath()
  switch (kind) {
    case 'circle':
      ctx.arc(0, 0, 8, 0, Math.PI * 2)
      break
    case 'triangle':
      ctx.moveTo(0, -9)
      ctx.lineTo(8, 7)
      ctx.lineTo(-8, 7)
      ctx.closePath()
      break
    case 'diamond':
      ctx.moveTo(0, -9)
      ctx.lineTo(8, 0)
      ctx.lineTo(0, 9)
      ctx.lineTo(-8, 0)
      ctx.closePath()
      break
    case 'wheel':
      ctx.arc(0, 0, 8, 0, Math.PI * 2)
      ctx.moveTo(-8, 0)
      ctx.lineTo(8, 0)
      ctx.moveTo(0, -8)
      ctx.lineTo(0, 8)
      ctx.moveTo(-5.6, -5.6)
      ctx.lineTo(5.6, 5.6)
      break
    case 'bike':
      ctx.arc(-7, 4, 4, 0, Math.PI * 2)
      ctx.moveTo(11, 4)
      ctx.arc(7, 4, 4, 0, Math.PI * 2)
      ctx.moveTo(-7, 4)
      ctx.lineTo(-1, -2)
      ctx.lineTo(7, 4)
      ctx.moveTo(-1, -2)
      ctx.lineTo(-1, -7)
      ctx.moveTo(-3, -7)
      ctx.lineTo(1, -7)
      ctx.moveTo(3, 0)
      ctx.lineTo(8, -6)
      ctx.moveTo(6, -7)
      ctx.lineTo(11, -5)
      break
    case 'helmet':
      ctx.arc(0, 1, 7, Math.PI, 0)
      ctx.lineTo(8, 5)
      ctx.lineTo(-8, 5)
      ctx.moveTo(-9, 5)
      ctx.lineTo(-11, 8)
      ctx.lineTo(11, 8)
      ctx.lineTo(9, 5)
      break
    case 'mountain':
      ctx.moveTo(-12, 8)
      ctx.lineTo(-4, -6)
      ctx.lineTo(1, 2)
      ctx.lineTo(6, -8)
      ctx.lineTo(12, 8)
      break
    case 'sun':
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2)
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8
        ctx.moveTo(Math.cos(a) * 7, Math.sin(a) * 7)
        ctx.lineTo(Math.cos(a) * 11, Math.sin(a) * 11)
      }
      break
    case 'chakana':
      ctx.moveTo(-10, 0)
      ctx.lineTo(10, 0)
      ctx.moveTo(0, -10)
      ctx.lineTo(0, 10)
      ctx.rect(-3.2, -3.2, 6.4, 6.4)
      break
    case 'wrench':
      ctx.arc(-6, -5, 3.4, 0.5, Math.PI * 1.75)
      ctx.moveTo(-3.4, -3)
      ctx.lineTo(7, 8)
      ctx.moveTo(4.5, 5.5)
      ctx.lineTo(9.5, 8.5)
      break
    case 'dog':
      ctx.arc(0, 2, 6.5, 0, Math.PI * 2)
      ctx.moveTo(-5, -2)
      ctx.lineTo(-8, -10)
      ctx.lineTo(-1, -4)
      ctx.moveTo(5, -2)
      ctx.lineTo(8, -10)
      ctx.lineTo(1, -4)
      ctx.moveTo(-2.2, 1.2)
      ctx.arc(-2.2, 1.2, 0.9, 0, Math.PI * 2)
      ctx.moveTo(2.2, 1.2)
      ctx.arc(2.2, 1.2, 0.9, 0, Math.PI * 2)
      break
    case 'bottle':
      ctx.roundRect(-4.5, -1, 9, 10, 2)
      ctx.moveTo(-2, -1)
      ctx.lineTo(-1.6, -8)
      ctx.lineTo(1.6, -8)
      ctx.lineTo(2, -1)
      break
    default:
      break
  }
  ctx.stroke()
}

/** Fondo plano con garabatos de un solo trazo. El mismo seed no se mueve entre fotogramas. */
export function drawClipWallpaper(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  seed: string
) {
  const marks = wallpaperMarks(seed, width, height)
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = 'rgba(155, 184, 204, 0.42)'
  for (const mark of marks) {
    ctx.save()
    ctx.translate(mark.x, mark.y)
    ctx.rotate(mark.rot)
    const scale = mark.size / 24
    ctx.scale(scale, scale)
    ctx.lineWidth = 1.7 / scale
    strokeIcon(ctx, mark.kind)
    ctx.restore()
  }
  ctx.restore()
}
