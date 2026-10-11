import type { SupabaseClient } from '@supabase/supabase-js'
import {
  extractVideoMiniPreview,
  extractVideoPoster,
} from '@/lib/videoGalleryPoster'

/**
 * Genera y sube portada + mini-preview para un vídeo ya en Storage.
 * Devuelve URLs públicas (null si falló esa pieza).
 */
export async function uploadVideoGalleryAssets(params: {
  supabase: SupabaseClient
  userId: string
  attemptId: string
  /** Blob o URL del vídeo fuente (local o público). */
  videoSrc: Blob | string
  /** Prefijo de nombre para los archivos derivados. */
  nameStem?: string
}): Promise<{ posterUrl: string | null; previewUrl: string | null }> {
  const stem = (params.nameStem || 'clip').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80)
  const base = `${params.userId}/${params.attemptId}/${Date.now()}-${stem}`

  let posterUrl: string | null = null
  let previewUrl: string | null = null

  try {
    const poster = await extractVideoPoster(params.videoSrc)
    const posterPath = `${base}-poster.${poster.posterExt}`
    const posterType = poster.posterExt === 'webp' ? 'image/webp' : 'image/jpeg'
    const { error } = await params.supabase.storage.from('attempt-media').upload(
      posterPath,
      poster.posterBlob,
      { upsert: false, contentType: posterType }
    )
    if (!error) {
      const { data } = params.supabase.storage.from('attempt-media').getPublicUrl(posterPath)
      posterUrl = data.publicUrl
    }
  } catch (e) {
    console.warn('[gallery] poster no generado', e)
  }

  try {
    const mini = await extractVideoMiniPreview(params.videoSrc)
    if (mini) {
      const previewPath = `${base}-preview.webm`
      const { error } = await params.supabase.storage.from('attempt-media').upload(
        previewPath,
        mini.previewBlob,
        { upsert: false, contentType: mini.mimeType || 'video/webm' }
      )
      if (!error) {
        const { data } = params.supabase.storage.from('attempt-media').getPublicUrl(previewPath)
        previewUrl = data.publicUrl
      }
    }
  } catch (e) {
    console.warn('[gallery] mini-preview no generado', e)
  }

  return { posterUrl, previewUrl }
}
