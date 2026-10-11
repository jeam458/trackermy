'use client'

import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export function SquadQrCode({
  value,
  size = 168,
  className,
}: {
  value: string
  size?: number
  className?: string
}) {
  const [dataUrl, setDataUrl] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void QRCode.toDataURL(value, {
      width: size,
      margin: 1,
      color: { dark: '#ffffff', light: '#0f172a' },
    }).then((url) => {
      if (!cancelled) setDataUrl(url)
    })
    return () => {
      cancelled = true
    }
  }, [value, size])

  if (!dataUrl) {
    return (
      <div
        className={className}
        style={{ width: size, height: size }}
        aria-hidden
      />
    )
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={dataUrl}
      alt="Código QR para unirse al squad"
      width={size}
      height={size}
      className={className ?? 'rounded-xl border border-white/10 bg-slate-900'}
    />
  )
}
