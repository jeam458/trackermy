'use client'

import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import Link from 'next/link'
import { ArrowLeft, Film, Share2, BarChart3, RotateCw } from 'lucide-react'
import {
  DashboardAppTopBar,
  DashboardAppTopBarHeading,
  DASHBOARD_APP_TOP_BAR_ICON_BUTTON_CLASS,
} from '@/app/dashboard/components/DashboardAppTopBar'
import { DashboardScreen } from '@/app/dashboard/components/DashboardScreen'
import {
  listLocalRideClips,
  saveLocalRideClips,
  updateLocalRideClipRotation,
  type LocalRideClip,
} from '@/services/gopro/localRideVideoStore'
import { OpenGoPro } from '@/plugins/openGoPro'
import { VideoGalleryThumb } from '@/components/routes/VideoGalleryThumb'
import { toast } from '@/lib/toast'
import { getAuthUserOrNull } from '@/lib/authSession'
import { cn } from '@/lib/utils'

async function shareLocalClip(clip: LocalRideClip) {
  try {
    if (!navigator.share) {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(clip.webSrc)
        toast.info('Enlace copiado', 'Pega el enlace donde quieras compartir el clip.')
      }
      return
    }
    const res = await fetch(clip.webSrc)
    if (!res.ok) throw new Error('No se pudo leer el archivo local.')
    const blob = await res.blob()
    const file = new File([blob], clip.name || 'bajada.mp4', {
      type: blob.type || 'video/mp4',
    })
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: clip.name })
      return
    }
    await navigator.share({ title: clip.name, text: `Bajada: ${clip.name}` })
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') return
    toast.error('No se pudo compartir', e instanceof Error ? e.message : undefined)
  }
}

export default function RideGalleryPage() {
  const [clips, setClips] = useState<LocalRideClip[]>([])
  const [user, setUser] = useState<{ id: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const canEditClip = (clip: LocalRideClip) =>
    !clip.ownerId || clip.ownerId === user?.id
  const [sharingId, setSharingId] = useState<string | null>(null)
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [rotations, setRotations] = useState<Record<string, number>>({})
  const [savingRotationId, setSavingRotationId] = useState<string | null>(null)
  const [savingEnhancedId, setSavingEnhancedId] = useState<string | null>(null)
  const [compressingId, setCompressingId] = useState<string | null>(null)

  const compressClip = async (clip: LocalRideClip) => {
    setCompressingId(clip.id)
    try {
      const { path } = await OpenGoPro.compressVideo({ inputPath: clip.path, maxDimension: 720 })
      const webSrc = Capacitor.convertFileSrc(path.startsWith('file:') ? path : `file://${path}`)
      const updated: LocalRideClip = { ...clip, path, webSrc, rotationDeg: 0 }
      await saveLocalRideClips([updated])
      setClips((prev) => prev.map((c) => (c.id === clip.id ? updated : c)))
      setRotations((prev) => ({ ...prev, [clip.id]: 0 }))
      toast.success('Vídeo comprimido', 'Copia ligera lista para compartir.')
    } catch (error) {
      toast.error('No se pudo comprimir', error instanceof Error ? error.message : undefined)
    } finally {
      setCompressingId(null)
    }
  }

  const saveEnhancedClip = async (clip: LocalRideClip) => {
    const degrees = rotations[clip.id] ?? clip.rotationDeg ?? 0
    setSavingEnhancedId(clip.id)
    try {
      const { path } = await OpenGoPro.editVideo({
        inputPath: clip.path,
        degrees,
        brightness: 0.08,
        contrast: 1.08,
        saturation: 1.12,
      })
      const webSrc = Capacitor.convertFileSrc(path.startsWith('file:') ? path : `file://${path}`)
      const updated: LocalRideClip = { ...clip, path, webSrc, rotationDeg: 0 }
      await saveLocalRideClips([updated])
      setClips((prev) => prev.map((c) => (c.id === clip.id ? updated : c)))
      setRotations((prev) => ({ ...prev, [clip.id]: 0 }))
      toast.success('Vídeo mejorado', 'Se aplicaron rotación y filtros.')
    } catch (error) {
      toast.error('No se pudo mejorar', error instanceof Error ? error.message : undefined)
    } finally {
      setSavingEnhancedId(null)
    }
  }


  const saveRotatedClip = async (clip: LocalRideClip) => {
    const degrees = rotations[clip.id] ?? clip.rotationDeg ?? 0
    if (degrees === 0) {
      toast.info('Sin rotación', 'Gira el vídeo antes de guardar la copia.')
      return
    }
    setSavingRotationId(clip.id)
    try {
      const { path } = await OpenGoPro.rotateVideo({ inputPath: clip.path, degrees })
      const webSrc = Capacitor.convertFileSrc(path.startsWith('file:') ? path : `file://${path}`)
      const updated: LocalRideClip = { ...clip, path, webSrc, rotationDeg: 0 }
      await saveLocalRideClips([updated])
      setClips((prev) => prev.map((c) => (c.id === clip.id ? updated : c)))
      setRotations((prev) => ({ ...prev, [clip.id]: 0 }))
      toast.success('Vídeo guardado', 'La rotación se aplicó al archivo.')
    } catch (error) {
      toast.error('No se pudo rotar', error instanceof Error ? error.message : undefined)
    } finally {
      setSavingRotationId(null)
    }
  }

  const rotateClip = async (clip: LocalRideClip) => {
    const next = ((rotations[clip.id] ?? clip.rotationDeg ?? 0) + 90) % 360
    setRotations((prev) => ({ ...prev, [clip.id]: next }))
    try {
      await updateLocalRideClipRotation(clip.id, next)
    } catch {
      toast.error('No se pudo guardar la rotación')
    }
  }

  useEffect(() => {
    void getAuthUserOrNull().then((u) => setUser(u ? { id: u.id } : null))
    let cancelled = false
    void listLocalRideClips()
      .then((rows) => {
        if (!cancelled) {
          setClips(rows)
          setRotations(Object.fromEntries(rows.map((c) => [c.id, c.rotationDeg ?? 0])))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <DashboardScreen
      className="gdh-immersive-page"
      header={
        <DashboardAppTopBar
          leading={
            <Link href="/dashboard/activity" className={cn(DASHBOARD_APP_TOP_BAR_ICON_BUTTON_CLASS)} aria-label="Volver">
              <ArrowLeft size={20} aria-hidden />
            </Link>
          }
          center={<DashboardAppTopBarHeading title="Galería de bajadas" subtitle="Clips locales de la GoPro" />}
        />
      }
    >
      {loading ? (
        <p className="text-sm text-slate-400">Cargando vídeos…</p>
      ) : clips.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-10 text-center">
          <Film className="mx-auto mb-3 text-slate-500" size={28} aria-hidden />
          <p className="text-sm text-slate-300">Aún no hay clips de GoPro en este teléfono.</p>
          <p className="mt-1 text-xs text-slate-500">
            Conecta una HERO9+ en Grabar bajada (APK Android). Tras detener, se copian aquí.
          </p>
        </div>
      ) : (
        <ul className="space-y-4">
          {clips.map((c) => (
            <li key={c.id} className="overflow-hidden rounded-2xl border border-white/10 bg-gdh-card">
              {playingId === c.id ? (
                // eslint-disable-next-line jsx-a11y/media-has-caption
                <video
                  src={c.webSrc}
                  controls
                  autoPlay
                  playsInline
                  className="aspect-video w-full bg-black object-contain"
                  style={{ transform: `rotate(${rotations[c.id] ?? 0}deg)` }}
                  preload="auto"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setPlayingId(c.id)}
                  className="relative block aspect-video w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-gdh-brand/80"
                  style={{ transform: `rotate(${rotations[c.id] ?? 0}deg)` }}
                  aria-label={`Reproducir ${c.name}`}
                >
                  <VideoGalleryThumb
                    videoUrl={c.webSrc}
                    showPlayBadge
                    pointerEventsNone
                    className="absolute inset-0"
                  />
                </button>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-white">{c.name}</p>
                  <p className="text-[11px] text-slate-500">
                    Parte {c.partIndex}
                    {c.size > 0 ? ` · ${(c.size / (1024 * 1024)).toFixed(1)} MB` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {c.attemptId ? (
                    <Link
                      href={`/dashboard/routes/attempt-stats?attemptId=${encodeURIComponent(c.attemptId)}&from=gallery`}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
                    >
                      <BarChart3 size={13} aria-hidden />
                      Intento
                    </Link>
                  ) : null}
                  {canEditClip(c) ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void rotateClip(c)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-white/10"
                      >
                        <RotateCw size={13} aria-hidden />
                        Girar
                      </button>
                      <button
                        type="button"
                        disabled={savingRotationId === c.id || (rotations[c.id] ?? 0) === 0}
                        onClick={() => void saveRotatedClip(c)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-500/15 disabled:opacity-50"
                      >
                        <RotateCw size={13} aria-hidden />
                        {savingRotationId === c.id ? 'Guardando…' : 'Guardar rotado'}
                      </button>
                      <button
                        type="button"
                        disabled={savingEnhancedId === c.id}
                        onClick={() => void saveEnhancedClip(c)}
                        className="inline-flex items-center gap-1 rounded-lg border border-violet-400/30 bg-violet-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-violet-100 hover:bg-violet-500/15 disabled:opacity-50"
                      >
                        <RotateCw size={13} aria-hidden />
                        {savingEnhancedId === c.id ? 'Mejorando…' : 'Mejorar vídeo'}
                      </button>
                      <button
                        type="button"
                        disabled={compressingId === c.id}
                        onClick={() => void compressClip(c)}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-sky-100 hover:bg-sky-500/15 disabled:opacity-50"
                      >
                        <RotateCw size={13} aria-hidden />
                        {compressingId === c.id ? 'Comprimiendo…' : 'Comprimir'}
                      </button>
                    </>
                  ) : (
                    <span className="text-[11px] text-slate-500">Solo lectura</span>
                  )}
                  <button
                    type="button"
                    disabled={sharingId === c.id}
                    onClick={() => {
                      setSharingId(c.id)
                      void shareLocalClip(c).finally(() => setSharingId(null))
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-gdh-brand/35 bg-gdh-brand/12 px-2.5 py-1.5 text-[11px] font-semibold text-gdh-brand-highlight hover:bg-gdh-brand/18 disabled:opacity-50"
                  >
                    <Share2 size={13} aria-hidden />
                    {sharingId === c.id ? '…' : 'Compartir'}
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </DashboardScreen>
  )
}
