import { createClient } from '@/core/infrastructure/supabase/client'
import type { LocalRideClip } from './localRideVideoStore'
import { uploadVideoGalleryAssets } from '@/lib/uploadVideoGalleryAssets'

function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'clip.mp4'
}

/**
 * Sube solo la miniatura (poster) del clip a Supabase Storage.
 * El vídeo completo se mantiene en el dispositivo (IndexedDB).
 * Esto evita llenar el almacenamiento de Supabase con vídeos grandes.
 */
export async function uploadGoProClipToAttempt(params: {
  userId: string
  attemptId: string
  clip: LocalRideClip
  videoGpsOffsetMs: number
  sortOrder?: number
  setAsPrimary?: boolean
}): Promise<string | null> {
  const supabase = createClient()

  // Generar y subir solo el poster (thumbnail) — no el vídeo completo.
  let posterUrl: string | null = null
  let previewUrl: string | null = null

  try {
    const { posterUrl: pUrl, previewUrl: prUrl } = await uploadVideoGalleryAssets({
      supabase,
      userId: params.userId,
      attemptId: params.attemptId,
      videoSrc: params.clip.webSrc,
      nameStem: `gopro-${safeFileName(params.clip.name)}`,
    })
    posterUrl = pUrl
    previewUrl = prUrl
  } catch (e) {
    console.warn('GoPro: no se pudo generar poster/preview', e)
  }

  // Guardar metadata en route_attempt_media (sin public_url del vídeo completo).
  const { error: insErr } = await supabase.from('route_attempt_media').insert({
    attempt_id: params.attemptId,
    user_id: params.userId,
    public_url: null, // Vídeo completo solo en dispositivo local.
    kind: 'video',
    sort_order: params.sortOrder ?? 0,
    poster_url: posterUrl,
    preview_url: previewUrl,
  })
  if (insErr) throw insErr

  // No actualizar video_url en route_attempts (el vídeo está solo en el dispositivo).
  // El replay/reel no funcionará para vídeos GoPro (trade-off aceptado).

  return posterUrl
}