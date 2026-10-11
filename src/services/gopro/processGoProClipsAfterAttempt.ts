import { markLocalRideClipUploaded, type LocalRideClip } from './localRideVideoStore'
import { uploadGoProClipToAttempt } from './uploadGoProClipToAttempt'

export async function processGoProClipsAfterAttempt(options: {
  importClips: (rideSessionId: string, attemptId?: string | null) => Promise<LocalRideClip[]>
  rideSessionId: string
  attemptId: string
  userId: string
  videoGpsOffsetMs: number
}): Promise<LocalRideClip[]> {
  const clips = await options.importClips(options.rideSessionId, options.attemptId)
  if (clips.length === 0) return []

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i]!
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
    } catch (e) {
      console.warn(`GoPro: subida clip ${i + 1}/${clips.length} falló (queda en galería local)`, e)
    }
  }

  return clips
}
