import {
  clipFileName,
  layoutClipPoints,
  pointAtProgress,
  routeClipDrawAmount,
  type ClipLatLng,
  type ClipPoint,
} from '@/lib/routeClip/routeClipMotion'

const CLIP_W = 720
const CLIP_H = 1280
/** Unos 12 s: da tiempo a seguir el trazado y un instante con la línea completa. */
const CLIP_MS = 12_000
/** Cambia al retocar la duración para no reenviar un clip viejo guardado en memoria. */
export const ROUTE_CLIP_TAKE = 4

const CLIP_WALLPAPER_URL = '/brand/clip-wallpaper.png'

let wallpaperTask: Promise<HTMLImageElement> | null = null

function loadClipWallpaper(): Promise<HTMLImageElement> {
  if (!wallpaperTask) {
    wallpaperTask = new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => {
        wallpaperTask = null
        reject(new Error('No se pudo cargar el fondo del clip.'))
      }
      image.src = CLIP_WALLPAPER_URL
    })
  }
  return wallpaperTask
}

export type RouteClipInput = {
  name: string
  distanceKm?: number
  elevationGainM?: number | null
  trackPoints: ClipLatLng[]
}

function pickClipMime(): { mime: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') return { mime: '', ext: 'webm' }
  const candidates: Array<[string, string]> = [
    ['video/mp4;codecs=avc1.42E01E', 'mp4'],
    ['video/mp4', 'mp4'],
    ['video/webm;codecs=vp9', 'webm'],
    ['video/webm;codecs=vp8', 'webm'],
    ['video/webm', 'webm'],
  ]
  for (const [mime, ext] of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return { mime, ext }
  }
  return { mime: '', ext: 'webm' }
}

function statsLine(input: RouteClipInput): string {
  const bits: string[] = []
  if (input.distanceKm != null && input.distanceKm > 0) bits.push(`${input.distanceKm.toFixed(2)} km`)
  if (input.elevationGainM != null && input.elevationGainM > 0) bits.push(`+${Math.round(input.elevationGainM)} m`)
  return bits.join('  ·  ')
}

function wrapTitle(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const next = current ? `${current} ${word}` : word
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current)
      current = word
    } else {
      current = next
    }
  }
  if (current) lines.push(current)
  return lines.slice(0, 2)
}

function strokePartial(ctx: CanvasRenderingContext2D, points: ClipPoint[], cut: number) {
  if (points.length < 2 || cut <= 0) return
  const last = Math.min(points.length - 1, cut)
  const i = Math.floor(last)
  const frac = last - i
  ctx.beginPath()
  ctx.moveTo(points[0]!.x, points[0]!.y)
  for (let n = 1; n <= i; n++) ctx.lineTo(points[n]!.x, points[n]!.y)
  if (frac > 0 && i < points.length - 1) {
    const a = points[i]!
    const b = points[i + 1]!
    ctx.lineTo(a.x + (b.x - a.x) * frac, a.y + (b.y - a.y) * frac)
  }
  ctx.stroke()
}

function drawFrame(
  ctx: CanvasRenderingContext2D,
  input: RouteClipInput,
  points: ClipPoint[],
  t: number,
  wallpaper: HTMLImageElement
) {
  ctx.fillStyle = '#121a22'
  ctx.fillRect(0, 0, CLIP_W, CLIP_H)
  ctx.drawImage(wallpaper, 0, 0, CLIP_W, CLIP_H)

  const vignette = ctx.createRadialGradient(CLIP_W / 2, CLIP_H * 0.48, 80, CLIP_W / 2, CLIP_H * 0.48, CLIP_H * 0.62)
  vignette.addColorStop(0, 'rgba(47, 127, 190, 0.16)')
  vignette.addColorStop(1, 'rgba(16, 24, 32, 0)')
  ctx.fillStyle = vignette
  ctx.fillRect(0, 0, CLIP_W, CLIP_H)

  ctx.textAlign = 'center'
  ctx.fillStyle = '#f8fafc'
  ctx.font = '700 54px system-ui, Segoe UI, sans-serif'
  const title = wrapTitle(ctx, input.name || 'Ruta', CLIP_W - 96)
  title.forEach((line, index) => {
    ctx.fillText(line, CLIP_W / 2, 120 + index * 64)
  })

  const stats = statsLine(input)
  if (stats) {
    ctx.fillStyle = '#94a3b8'
    ctx.font = '500 28px system-ui, Segoe UI, sans-serif'
    ctx.fillText(stats, CLIP_W / 2, title.length > 1 ? 268 : 196)
  }

  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#243044'
  ctx.lineWidth = 18
  ctx.beginPath()
  ctx.moveTo(points[0]!.x, points[0]!.y)
  for (let n = 1; n < points.length; n++) ctx.lineTo(points[n]!.x, points[n]!.y)
  ctx.stroke()

  const amount = routeClipDrawAmount(t)
  const head = pointAtProgress(points, amount)
  const gradient = ctx.createLinearGradient(points[0]!.x, points[0]!.y, points[points.length - 1]!.x, points[points.length - 1]!.y)
  gradient.addColorStop(0, '#1e6296')
  gradient.addColorStop(0.55, '#8eb0c8')
  gradient.addColorStop(1, '#d98544')
  ctx.strokeStyle = gradient
  ctx.lineWidth = 10
  strokePartial(ctx, points, head.cut)

  if (amount > 0.01) {
    ctx.fillStyle = '#d98544'
    ctx.beginPath()
    ctx.arc(head.x, head.y, 16, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fff7ed'
    ctx.beginPath()
    ctx.arc(head.x, head.y, 6, 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.fillStyle = '#64748b'
  ctx.font = '700 26px system-ui, Segoe UI, sans-serif'
  ctx.fillText('BLU3', CLIP_W / 2, CLIP_H - 72)
}

export async function recordRouteShareClip(input: RouteClipInput): Promise<File> {
  const points = layoutClipPoints(input.trackPoints, CLIP_W, CLIP_H, {
    left: 88,
    top: 320,
    right: 88,
    bottom: 180,
  })
  if (!points) throw new Error('Esta ruta no tiene trazado suficiente.')
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('Este dispositivo no puede grabar el clip.')
  }

  const canvas = document.createElement('canvas')
  canvas.width = CLIP_W
  canvas.height = CLIP_H
  const ctx = canvas.getContext('2d')
  if (!ctx || typeof canvas.captureStream !== 'function') {
    throw new Error('Este dispositivo no puede grabar el clip.')
  }

  const wallpaper = await loadClipWallpaper()
  drawFrame(ctx, input, points, 0, wallpaper)
  const { mime, ext } = pickClipMime()
  const stream = canvas.captureStream(30)
  const recorder = mime
    ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_000_000 })
    : new MediaRecorder(stream, { videoBitsPerSecond: 2_000_000 })
  const chunks: Blob[] = []
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }
  const stopped = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve()
    recorder.onerror = () => reject(new Error('No se pudo grabar el clip.'))
  })

  recorder.start(200)
  await new Promise<void>((resolve) => {
    const started = performance.now()
    const frame = (now: number) => {
      const t = Math.min(1, (now - started) / CLIP_MS)
      drawFrame(ctx, input, points, t, wallpaper)
      if (t < 1) requestAnimationFrame(frame)
      else resolve()
    }
    requestAnimationFrame(frame)
  })
  if (recorder.state !== 'inactive') recorder.stop()
  stream.getTracks().forEach((track) => track.stop())
  await stopped

  const type = recorder.mimeType || mime || 'video/webm'
  const blob = new Blob(chunks, { type })
  if (blob.size < 800) throw new Error('El clip salió vacío.')
  const fileExt = type.includes('mp4') ? 'mp4' : ext || 'webm'
  return new File([blob], clipFileName(input.name, fileExt), { type })
}

/** Abre el menú del sistema para subir el archivo, o lo descarga si ese menú no existe. */
export async function presentRouteClip(file: File, title: string): Promise<'shared' | 'saved'> {
  if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title, text: title })
    return 'shared'
  }
  const url = URL.createObjectURL(file)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = file.name
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
  return 'saved'
}
