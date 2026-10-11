'use client'

import { useRef, useState } from 'react'
import { Loader2, Share2 } from 'lucide-react'
import { toast } from '@/lib/toast'
import { presentRouteClip, recordRouteShareClip, ROUTE_CLIP_TAKE } from '@/lib/routeClip/recordRouteShareClip'
import type { ClipLatLng } from '@/lib/routeClip/routeClipMotion'

type Props = {
  name: string
  distanceKm?: number
  elevationGainM?: number | null
  trackPoints: ClipLatLng[]
}

export function ShareRouteClipButton({ name, distanceKm, elevationGainM, trackPoints }: Props) {
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<{ take: number; file: File } | null>(null)

  const onShare = async () => {
    if (busy) return
    setBusy(true)
    try {
      const cached = fileRef.current?.take === ROUTE_CLIP_TAKE ? fileRef.current.file : null
      const file =
        cached ??
        (await recordRouteShareClip({
          name,
          distanceKm,
          elevationGainM,
          trackPoints,
        }))
      fileRef.current = { take: ROUTE_CLIP_TAKE, file }
      const mode = await presentRouteClip(file, name)
      if (mode === 'shared') {
        toast.success('Clip listo', 'Elige la app y súbelo como un vídeo.')
      } else {
        toast.info('Clip descargado', 'Súbelo como un vídeo a la red que quieras.')
      }
    } catch (error) {
      if (error instanceof DOMException && (error.name === 'AbortError' || error.name === 'NotAllowedError')) {
        if (error.name === 'NotAllowedError' && fileRef.current) {
          toast.info('Clip listo', 'Toca de nuevo para elegir la app.')
        }
        return
      }
      toast.error('No se pudo crear el clip', error instanceof Error ? error.message : undefined)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => void onShare()}
        disabled={busy || trackPoints.length < 2}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1e6296] px-4 py-3 text-sm font-semibold text-white hover:bg-[#2674ae] disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Share2 size={16} aria-hidden />}
        {busy ? 'Creando clip…' : 'Compartir clip'}
      </button>
      <p className="text-xs text-slate-500">
        El trazado se dibuja durante unos 12 segundos. Luego se abre el menú para subirlo como un vídeo.
      </p>
    </div>
  )
}
