import { createClient } from '@/core/infrastructure/supabase/client'
import type { LocalRideClip } from './localRideVideoStore'
import { uploadVideoGalleryAssets } from '@/lib/uploadVideoGalleryAssets'

function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'clip.mp4'
}

export async function uploadGoProClipToAttempt(params: {
  userId: string
  attemptId: string
  clip: LocalRideClip
  videoGpsOffsetMs: number
  sortOrder?: number
  setAsPrimary?: boolean
}): Promise<string> {
  const res = await fetch(params.clip.webSrc)
  if (!res.ok) throw new Error('No se pudo leer el clip local de la GoPro.')
  const blob = await res.blob()
  const contentType = blob.type || 'video/mp4'
  const uploadFile = new File([blob], params.clip.name || 'gopro.mp4', { type: contentType })

  const supabase = createClient()
  const path = `${params.userId}/${params.attemptId}/${Date.now()}-gopro-${safeFileName(uploadFile.name)}`
  const { error: upErr } = await supabase.storage.from('attempt-media').upload(path, uploadFile, {
    upsert: false,
    contentType,
  })
  if (upErr) throw upErr

  const {
    data: { publicUrl },
  } = supabase.storage.from('attempt-media').getPublicUrl(path)

  const { posterUrl, previewUrl } = await uploadVideoGalleryAssets({
    supabase,
    userId: params.userId,
    attemptId: params.attemptId,
    videoSrc: blob,
    nameStem: `gopro-${safeFileName(uploadFile.name)}`,
  })

  const sortOrder = params.sortOrder ?? 0
  const { error: insErr } = await supabase.from('route_attempt_media').insert({
    attempt_id: params.attemptId,
    user_id: params.userId,
    public_url: publicUrl,
    kind: 'video',
    sort_order: sortOrder,
    poster_url: posterUrl,
    preview_url: previewUrl,
  })
  if (insErr) throw insErr

  if (params.setAsPrimary !== false && sortOrder === 0) {
    const { error: attErr } = await supabase
      .from('route_attempts')
      .update({
        video_url: publicUrl,
        video_gps_offset_ms: params.videoGpsOffsetMs,
      })
      .eq('id', params.attemptId)
      .eq('user_id', params.userId)
    if (attErr) throw attErr
  }

  return publicUrl
}
