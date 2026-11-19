import { markLocalRideClipUploaded, listLocalRideClips, type LocalRideClip } from './localRideVideoStore'
import { uploadGoProClipToAttempt } from './uploadGoProClipToAttempt'

export async function processGoProClipsAfterAttempt(options: {
  importClips: (rideSessionId: string, attemptId?: string | null, onProgress?: (phase: 'download' | 'save', current: number, total: number) => void) => Promise<LocalRideClip[]>
  rideSessionId: string
  /** Si aún no hay intento en el servidor, solo descarga a la galería local. */
  attemptId?: string | null
  userId: string
  videoGpsOffsetMs: number
  onProgress?: (phase: 'download' | 'save' | 'upload', current: number, total: number) => void
}): Promise<LocalRideClip[]> {
  const clips = await options.importClips(options.rideSessionId, options.attemptId, options.onProgress)
  if (clips.length === 0) return []

  if (!options.attemptId) {
    return clips
  }

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i]!
    options.onProgress?.('upload', i, clips.length)
    try {
      await uploadGoProClipToAttempt({
        userId: options.userId,
        attemptId: options.attemptId,
        clip,
        videoGpsOffsetMs: options.videoGpsOffsetMs,
        sortOrder: i,
        setAsPrimary: i === 0,
      })
      await markLocalRideClipUploaded(clip.id)
      options.onProgress?.('upload', i + 1, clips.length)
    } catch (e) {
      console.warn(`GoPro: subida clip ${i + 1}/${clips.length} falló (queda en galería local)`, e)
      options.onProgress?.('upload', i + 1, clips.length)
    }
  }

  return clips
}

/**
 * Reintenta subir clips que fallaron anteriormente.
 * Llamar cuando se recupera conexión o al abrir la app.
 */
export async function retryFailedGoProUploads(options: {
  userId: string
  attemptId: string
  videoGpsOffsetMs?: number
  onProgress?: (current: number, total: number) => void
}): Promise<number> {
  let uploaded = 0
  try {
    const clips = await listLocalRideClips()
    const pending = clips.filter((c) => !c.uploadedAt && c.attemptId === options.attemptId)
    if (pending.length === 0) return 0

    for (let i = 0; i < pending.length; i++) {
      const clip = pending[i]!
      options.onProgress?.(i, pending.length)
      try {
        await uploadGoProClipToAttempt({
          userId: options.userId,
          attemptId: options.attemptId,
          clip,
          videoGpsOffsetMs: clip.videoGpsOffsetMs ?? options.videoGpsOffsetMs ?? 0,
          sortOrder: i,
          setAsPrimary: i === 0,
        })
        await markLocalRideClipUploaded(clip.id)
        uploaded++
      } catch (e) {
        console.warn(`GoPro: reintento clip ${i + 1}/${pending.length} falló`, e)
      }
      options.onProgress?.(i + 1, pending.length)
    }
  } catch (e) {
    console.warn('GoPro: no se pudieron listar clips para reintento', e)
  }
  return uploaded
}
