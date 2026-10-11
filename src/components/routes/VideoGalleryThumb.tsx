'use client'

import { useEffect, useRef, useState } from 'react'
import { Play } from 'lucide-react'
import { cn } from '@/lib/utils'

type VideoGalleryThumbProps = {
  videoUrl: string
  /** Portada persistida; si falta se usa el propio vídeo + seek. */
  posterUrl?: string | null
  /** Mini-clip ~2 s; si falta se usa videoUrl muted en bucle corto. */
  previewUrl?: string | null
  className?: string
  /** Icono play superpuesto (galería de ruta). */
  showPlayBadge?: boolean
  /** Si true, el vídeo no captura clics (el padre es el botón). */
  pointerEventsNone?: boolean
  /** Duración del vídeo principal (no del preview corto). */
  onDurationSec?: (sec: number) => void
}

/**
 * Celda de galería tipo YouTube: portada fija + mini-clip muted al entrar en viewport.
 */
export function VideoGalleryThumb({
  videoUrl,
  posterUrl,
  previewUrl,
  className,
  showPlayBadge = true,
  pointerEventsNone = true,
  onDurationSec,
}: VideoGalleryThumbProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [inView, setInView] = useState(false)
  const [showVideo, setShowVideo] = useState(false)
  const loopStartRef = useRef(0.35)

  const previewSrc = previewUrl?.trim() || videoUrl

  useEffect(() => {
    if (!onDurationSec) return
    const probe = document.createElement('video')
    probe.preload = 'metadata'
    probe.muted = true
    probe.src = videoUrl
    const onMeta = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 0) {
        onDurationSec(probe.duration)
      }
      probe.removeAttribute('src')
      probe.load()
    }
    probe.addEventListener('loadedmetadata', onMeta)
    return () => {
      probe.removeEventListener('loadedmetadata', onMeta)
      probe.removeAttribute('src')
      probe.load()
    }
  }, [videoUrl, onDurationSec])

  useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.35)
        setInView(hit)
      },
      { threshold: [0, 0.35, 0.6], rootMargin: '40px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    const v = videoRef.current
    if (!v) return

    if (!inView) {
      v.pause()
      setShowVideo(false)
      return
    }

    let cancelled = false
    const run = async () => {
      try {
        // Con preview corto dedicado: loop completo. Con vídeo largo: solo ~2.2 s.
        if (!previewUrl) {
          const onMeta = () => {
            const d = v.duration
            if (Number.isFinite(d) && d > 0) {
              loopStartRef.current = Math.min(1.2, Math.max(0.35, d * 0.12))
              try {
                v.currentTime = loopStartRef.current
              } catch {
                /* ignore */
              }
            }
          }
          if (v.readyState >= 1) onMeta()
          else v.addEventListener('loadedmetadata', onMeta, { once: true })
        }

        await v.play()
        if (!cancelled) setShowVideo(true)
      } catch {
        if (!cancelled) setShowVideo(false)
      }
    }
    void run()
    return () => {
      cancelled = true
      v.pause()
    }
  }, [inView, previewSrc, previewUrl])

  useEffect(() => {
    const v = videoRef.current
    if (!v || previewUrl) return

    const onTimeUpdate = () => {
      const start = loopStartRef.current
      if (v.currentTime >= start + 2.2) {
        try {
          v.currentTime = start
        } catch {
          /* ignore */
        }
      }
    }
    v.addEventListener('timeupdate', onTimeUpdate)
    return () => v.removeEventListener('timeupdate', onTimeUpdate)
  }, [previewUrl, previewSrc])

  return (
    <div ref={wrapRef} className={cn('relative h-full w-full overflow-hidden bg-slate-900', className)}>
      {posterUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={posterUrl}
          alt=""
          className={cn(
            'absolute inset-0 h-full w-full object-cover transition-opacity duration-300',
            showVideo ? 'opacity-0' : 'opacity-100',
            pointerEventsNone && 'pointer-events-none'
          )}
        />
      ) : null}

      <video
        ref={videoRef}
        src={previewSrc}
        poster={posterUrl || undefined}
        className={cn(
          'absolute inset-0 h-full w-full object-cover transition-opacity duration-300',
          showVideo || !posterUrl ? 'opacity-100' : 'opacity-0',
          pointerEventsNone && 'pointer-events-none'
        )}
        muted
        playsInline
        loop={Boolean(previewUrl)}
        preload={inView ? 'auto' : 'metadata'}
      />

      {showPlayBadge ? (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none bg-black/15">
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-white/80 bg-black/40 text-white">
            <Play size={14} className="ml-0.5" aria-hidden />
          </span>
        </div>
      ) : null}

      {/* Accesibilidad: anunciar que hay vídeo */}
      <span className="sr-only">Vídeo de bajada</span>
    </div>
  )
}
