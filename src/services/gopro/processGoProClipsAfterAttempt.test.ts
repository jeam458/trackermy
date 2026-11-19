import { processGoProClipsAfterAttempt } from './processGoProClipsAfterAttempt'
import { uploadGoProClipToAttempt } from './uploadGoProClipToAttempt'
import { markLocalRideClipUploaded } from './localRideVideoStore'
import type { LocalRideClip } from './localRideVideoStore'

jest.mock('./uploadGoProClipToAttempt', () => ({
  uploadGoProClipToAttempt: jest.fn(),
}))

jest.mock('./localRideVideoStore', () => ({
  markLocalRideClipUploaded: jest.fn(),
  listLocalRideClips: jest.fn(),
}))

const upload = uploadGoProClipToAttempt as jest.Mock
const markUploaded = markLocalRideClipUploaded as jest.Mock
const { listLocalRideClips } = jest.requireMock('./localRideVideoStore')

function clip(id: string): LocalRideClip {
  return {
    id,
    rideSessionId: 'ride-1',
    attemptId: 'attempt-1',
    name: `${id}.mp4`,
    path: `/clips/${id}.mp4`,
    webSrc: `https://local/${id}.mp4`,
    size: 1200,
    partIndex: 1,
    createdAt: 1,
  }
}

beforeEach(() => {
  upload.mockReset()
  markUploaded.mockReset()
})

describe('vídeo GoPro después de guardar la bajada', () => {
  it('vincula el clip cuando la cámara responde', async () => {
    upload.mockResolvedValue(undefined)
    markUploaded.mockResolvedValue(undefined)

    const clips = await processGoProClipsAfterAttempt({
      importClips: async () => [clip('a')],
      rideSessionId: 'ride-1',
      attemptId: 'attempt-1',
      userId: 'user-1',
      videoGpsOffsetMs: 200,
    })

    expect(clips).toHaveLength(1)
    expect(upload).toHaveBeenCalledWith(
      expect.objectContaining({
        attemptId: 'attempt-1',
        setAsPrimary: true,
        videoGpsOffsetMs: 200,
      })
    )
    expect(markUploaded).toHaveBeenCalledWith('a')
  })

  it('si la descarga o la subida fallan, la bajada no se pierde', async () => {
    upload.mockRejectedValue(new Error('sin red con la cámara'))

    const clips = await processGoProClipsAfterAttempt({
      importClips: async () => [clip('a'), clip('b')],
      rideSessionId: 'ride-1',
      attemptId: 'attempt-1',
      userId: 'user-1',
      videoGpsOffsetMs: 0,
    })

    expect(clips).toHaveLength(2)
    expect(markUploaded).not.toHaveBeenCalled()
  })

  it('no hace nada si la cámara no tiene clips de esta bajada', async () => {
    const clips = await processGoProClipsAfterAttempt({
      importClips: async () => [],
      rideSessionId: 'ride-1',
      attemptId: 'attempt-1',
      userId: 'user-1',
      videoGpsOffsetMs: 0,
    })

    expect(clips).toEqual([])
    expect(upload).not.toHaveBeenCalled()
  })

  it('sin attemptId solo descarga a la galería local', async () => {
    const clips = await processGoProClipsAfterAttempt({
      importClips: async () => [clip('local')],
      rideSessionId: 'ride-1',
      attemptId: null,
      userId: 'user-1',
      videoGpsOffsetMs: 0,
    })

    expect(clips).toHaveLength(1)
    expect(upload).not.toHaveBeenCalled()
    expect(markUploaded).not.toHaveBeenCalled()
  })
})

describe('reintento de clips fallidos', () => {
  it('reintenta clips no subidos', async () => {
    const { retryFailedGoProUploads } = await import('./processGoProClipsAfterAttempt')
    const { listLocalRideClips } = await import('./localRideVideoStore')
    const listMock = listLocalRideClips as jest.Mock
    listMock.mockResolvedValue([
      { ...clip('a'), uploadedAt: undefined },
      { ...clip('b'), uploadedAt: Date.now() },
    ])
    upload.mockResolvedValue(undefined)
    markUploaded.mockResolvedValue(undefined)

    const uploaded = await retryFailedGoProUploads({
      userId: 'user-1',
      attemptId: 'attempt-1',
      videoGpsOffsetMs: 100,
    })
    expect(uploaded).toBe(1)
    expect(upload).toHaveBeenCalledTimes(1)
    expect(markUploaded).toHaveBeenCalledWith('a')
  })

  it('no reintenta si no hay clips pendientes', async () => {
    const { retryFailedGoProUploads } = await import('./processGoProClipsAfterAttempt')
    const { listLocalRideClips } = await import('./localRideVideoStore')
    const listMock = listLocalRideClips as jest.Mock
    listMock.mockResolvedValue([{ ...clip('a'), uploadedAt: Date.now() }])
    upload.mockReset()

    const uploaded = await retryFailedGoProUploads({
      userId: 'user-1',
      attemptId: 'attempt-1',
      videoGpsOffsetMs: 100,
    })
    expect(uploaded).toBe(0)
    expect(upload).not.toHaveBeenCalled()
  })
})
