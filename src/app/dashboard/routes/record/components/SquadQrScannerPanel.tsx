'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Html5Qrcode } from 'html5-qrcode'
import { ScanLine, X } from 'lucide-react'
import { parseSquadQr } from '@/lib/squad/offlineSquad'
import { parseSquadCodeFromScan } from '@/lib/squad/parseSquadCodeFromScan'

type Props = {
  open: boolean
  onClose: () => void
  onCode: (code: string) => void
  overlayZIndex?: number
}

export function SquadQrScannerPanel({ open, onClose, onCode, overlayZIndex }: Props) {
  const regionId = useId().replace(/:/g, '')
  const scannerRef = useRef<Html5Qrcode | null>(null)
  const handledRef = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)

  const stopScanner = useCallback(async () => {
    const scanner = scannerRef.current
    scannerRef.current = null
    if (!scanner) return
    try {
      await scanner.stop()
    } catch {
      // ignore stop races
    }
    try {
      scanner.clear()
    } catch {
      // ignore clear races
    }
  }, [])

  useEffect(() => {
    if (!open) {
      handledRef.current = false
      setError(null)
      setStarting(false)
      void stopScanner()
      return
    }

    let cancelled = false
    handledRef.current = false
    setError(null)
    setStarting(true)

    const start = async () => {
      await stopScanner()
      if (cancelled) return

      const scanner = new Html5Qrcode(regionId, { verbose: false })
      scannerRef.current = scanner

      try {
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 240, height: 240 }, aspectRatio: 1 },
          (decodedText) => {
            if (handledRef.current) return
            const accepted = parseSquadQr(decodedText) || parseSquadCodeFromScan(decodedText)
            if (!accepted) return
            handledRef.current = true
            onCode(decodedText)
          },
          () => {},
        )
        if (!cancelled) setStarting(false)
      } catch (e) {
        if (cancelled) return
        const msg =
          e instanceof Error
            ? e.message
            : 'No se pudo acceder a la cámara. Revisa los permisos del navegador.'
        setError(msg)
        setStarting(false)
      }
    }

    void start()

    return () => {
      cancelled = true
      void stopScanner()
    }
  }, [open, onCode, regionId, stopScanner])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 flex items-start justify-center bg-black/80 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-sm"
      style={{ zIndex: (overlayZIndex ?? 10050) + 2 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="squad-qr-scanner-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-white/15 bg-[#161a20] shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <ScanLine size={18} className="text-gdh-brand-highlight" aria-hidden />
            <h4 id="squad-qr-scanner-title" className="text-sm font-semibold text-white">
              Escanear QR del squad
            </h4>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white"
            aria-label="Cerrar escáner"
          >
            <X size={18} aria-hidden />
          </button>
        </div>

        <div className="p-4">
          <p className="mb-3 text-xs text-slate-400">
            Apunta la cámara al QR que compartió el anfitrión del squad.
          </p>

          <div className="overflow-hidden rounded-xl border border-white/10 bg-black">
            <div id={regionId} className="min-h-[240px] w-full [&_video]:!rounded-none" />
          </div>

          {starting ? (
            <p className="mt-3 text-center text-xs text-slate-500">Iniciando cámara…</p>
          ) : null}

          {error ? (
            <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              {error}
            </p>
          ) : null}

          <button
            type="button"
            onClick={onClose}
            className="mt-4 w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-slate-300 hover:bg-white/10"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  )
}
