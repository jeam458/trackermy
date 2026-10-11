'use client'

import { useEffect, useMemo, useState } from 'react'
import { RotateCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  detectNativeVideoRotation,
  getStoredClipRotation,
  nextRotation,
  normalizeDegrees,
  setStoredClipRotation,
} from '@/services/gopro/rideClipGallery'

type OrientableRideVideoProps = {
  src: string
  /** Ruta absoluta nativa para leer metadata de rotación. */
  filePath?: string | null
  clipId?: string | null
  className?: string
  autoPlay?: boolean
  controls?: boolean
}

/**
 * Reproductor que aplica rotación GoPro (metadata o ajuste manual 90°).
 * CSS transform: el archivo no se re-encoda.
 */
export function OrientableRideVideo({
  src,
  filePath,
  clipId,
  className,
  autoPlay = true,
  controls = true,
}: OrientableRideVideoProps) {
  const [rotation, setRotation] = useState(0)

  useEffect(() => {
    let cancelled = false
    const stored = clipId ? getStoredClipRotation(clipId) : null
    if (stored != null) {
      setRotation(stored)
      return
    }
    void detectNativeVideoRotation(filePath || '').then((deg) => {
      if (cancelled) return
      setRotation(deg)
      if (clipId && deg !== 0) setStoredClipRotation(clipId, deg)
    })
    return () => {
      cancelled = true
    }
  }, [clipId, filePath, src])

  const swapped = rotation === 90 || rotation === 270
  const videoStyle = useMemo(
    () =>
      ({
        transform: rotation ? `rotate(${rotation}deg)` : undefined,
        transformOrigin: 'center center',
        ...(swapped
          ? { width: '100%', height: 'auto', maxHeight: '100%', aspectRatio: '16 / 9' }
          : { width: '100%', height: '100%' }),
      }) as React.CSSProperties,
    [rotation, swapped],
  )

  return (
    <div className={cn('relative aspect-video w-full overflow-hidden bg-black', className)}>
      <div className="flex h-full w-full items-center justify-center">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video
          key={`${src}:${rotation}`}
          src={src}
          controls={controls}
          autoPlay={autoPlay}
          playsInline
          preload="auto"
          className="object-contain"
          style={videoStyle}
        />
      </div>
      <button
        type="button"
        onClick={() => {
          const next = nextRotation(rotation)
          setRotation(next)
          if (clipId) setStoredClipRotation(clipId, next)
        }}
        className="absolute bottom-3 right-3 z-10 inline-flex items-center gap-1 rounded-lg border border-white/25 bg-black/55 px-2.5 py-1.5 text-[11px] font-semibold text-white backdrop-blur-sm hover:bg-black/70"
        aria-label="Rotar vídeo 90 grados"
        title={`Rotar (${normalizeDegrees(rotation)}°)`}
      >
        <RotateCw size={13} aria-hidden />
        {rotation === 0 ? 'Rotar' : `${rotation}°`}
      </button>
    </div>
  )
}
