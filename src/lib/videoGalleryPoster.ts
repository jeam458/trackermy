/**
 * Portada y mini-preview de vídeos de galería (estilo YouTube).
 * Extrae un frame JPEG/WebP y, opcionalmente, un clip corto muted.
 */

export type VideoPosterResult = {
  posterBlob: Blob
  posterExt: 'webp' | 'jpg'
  /** Segundo del vídeo del que se tomó el frame. */
  captureAtSec: number
}

export type VideoMiniPreviewResult = {
  previewBlob: Blob
  mimeType: string
  durationSec: number
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality)
  })
}

function loadVideoFromSrc(src: string | Blob): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.crossOrigin = 'anonymous'

    const objectUrl = typeof src === 'string' ? null : URL.createObjectURL(src)
    const url = typeof src === 'string' ? src : objectUrl!

    let settled = false
    let timer = 0

    function cleanup() {
      window.clearTimeout(timer)
      video.onloadedmetadata = null
      video.onerror = null
      video.onseeked = null
    }

    timer = window.setTimeout(() => {
      if (settled) return
      settled = true
      cleanup()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      reject(new Error('Timeout cargando vídeo para portada'))
    }, 12_000)

    video.onerror = () => {
      if (settled) return
      settled = true
      cleanup()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      reject(new Error('No se pudo cargar el vídeo para portada'))
    }

    video.onloadedmetadata = () => {
      if (settled) return
      settled = true
      cleanup()
      ;(video as HTMLVideoElement & { __objectUrl?: string }).__objectUrl = objectUrl ?? undefined
      resolve(video)
    }

    video.src = url
  })
}

function revokeVideoObjectUrl(video: HTMLVideoElement) {
  const extra = video as HTMLVideoElement & { __objectUrl?: string }
  if (extra.__objectUrl) {
    URL.revokeObjectURL(extra.__objectUrl)
    extra.__objectUrl = undefined
  }
}

function pickCaptureTimeSec(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0.4
  // Evitar frame negro del inicio; ~12 % o 1.2 s, lo que sea menor y viable.
  return Math.min(1.2, Math.max(0.35, duration * 0.12))
}

async function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  if (!Number.isFinite(video.duration) || video.duration <= 0) return
  const t = Math.min(Math.max(0, timeSec), Math.max(0, video.duration - 0.05))
  if (Math.abs(video.currentTime - t) < 0.02) return
  await new Promise<void>((resolve, reject) => {
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onErr)
      resolve()
    }
    const onErr = () => {
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onErr)
      reject(new Error('Seek de vídeo falló'))
    }
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('error', onErr)
    try {
      video.currentTime = t
    } catch (e) {
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('error', onErr)
      reject(e)
    }
  })
}

/**
 * Captura un frame de portada (WebP preferido, JPEG fallback).
 * maxSide ~640 px: ligero para celdas de galería.
 */
export async function extractVideoPoster(
  src: string | Blob,
  opts?: { maxSidePx?: number; quality?: number }
): Promise<VideoPosterResult> {
  const maxSide = opts?.maxSidePx ?? 640
  const quality = opts?.quality ?? 0.78
  const video = await loadVideoFromSrc(src)
  try {
    const captureAtSec = pickCaptureTimeSec(video.duration)
    await seekVideo(video, captureAtSec)

    const vw = video.videoWidth || 1280
    const vh = video.videoHeight || 720
    const scale = Math.min(1, maxSide / Math.max(vw, vh))
    const w = Math.max(1, Math.round(vw * scale))
    const h = Math.max(1, Math.round(vh * scale))

    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas no disponible')
    ctx.drawImage(video, 0, 0, w, h)

    let blob = await canvasToBlob(canvas, 'image/webp', quality)
    let posterExt: 'webp' | 'jpg' = 'webp'
    if (!blob || blob.size < 32) {
      blob = await canvasToBlob(canvas, 'image/jpeg', quality)
      posterExt = 'jpg'
    }
    if (!blob) throw new Error('No se pudo exportar la portada')

    return { posterBlob: blob, posterExt, captureAtSec }
  } finally {
    video.removeAttribute('src')
    video.load()
    revokeVideoObjectUrl(video)
  }
}

/**
 * Mini-clip ~2 s (WebM) desde el inicio útil del vídeo, para preview en galería.
 * Si MediaRecorder no está disponible o falla, retorna null (la UI usará el vídeo completo muted).
 */
export async function extractVideoMiniPreview(
  src: string | Blob,
  opts?: { durationSec?: number; maxSidePx?: number; videoBitsPerSecond?: number }
): Promise<VideoMiniPreviewResult | null> {
  if (typeof MediaRecorder === 'undefined') return null

  const wantSec = opts?.durationSec ?? 2.2
  const maxSide = opts?.maxSidePx ?? 480
  const video = await loadVideoFromSrc(src)

  try {
    const startSec = pickCaptureTimeSec(video.duration)
    const endSec = Math.min(
      video.duration || startSec + wantSec,
      startSec + wantSec
    )
    if (!(endSec > startSec + 0.4)) return null

    await seekVideo(video, startSec)

    const vw = video.videoWidth || 1280
    const vh = video.videoHeight || 720
    const scale = Math.min(1, maxSide / Math.max(vw, vh))
    const w = Math.max(2, Math.round((vw * scale) / 2) * 2)
    const h = Math.max(2, Math.round((vh * scale) / 2) * 2)

    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return null

    const stream = canvas.captureStream(24)
    const mimeCandidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ]
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
    if (!mimeType) return null

    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: opts?.videoBitsPerSecond ?? 900_000,
    })
    const chunks: BlobPart[] = []
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data)
    }

    const stopped = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        resolve(new Blob(chunks, { type: mimeType }))
      }
      recorder.onerror = () => reject(new Error('MediaRecorder error'))
    })

    recorder.start(200)
    await video.play().catch(() => undefined)

    const draw = () => {
      if (video.paused || video.ended) return
      ctx.drawImage(video, 0, 0, w, h)
      if (video.currentTime < endSec) {
        requestAnimationFrame(draw)
      } else {
        video.pause()
        if (recorder.state !== 'inactive') recorder.stop()
      }
    }
    requestAnimationFrame(draw)

    // Safety timeout
    window.setTimeout(() => {
      if (recorder.state !== 'inactive') {
        try {
          video.pause()
          recorder.stop()
        } catch {
          /* ignore */
        }
      }
    }, Math.ceil((endSec - startSec) * 1000) + 1500)

    const previewBlob = await stopped
    if (previewBlob.size < 256) return null

    return {
      previewBlob,
      mimeType,
      durationSec: endSec - startSec,
    }
  } catch {
    return null
  } finally {
    try {
      video.pause()
    } catch {
      /* ignore */
    }
    video.removeAttribute('src')
    video.load()
    revokeVideoObjectUrl(video)
  }
}
