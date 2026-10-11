'use client'

import { Capacitor } from '@capacitor/core'
import { ShieldCheck, Battery, MapPin, Bell } from 'lucide-react'
import { cn } from '@/lib/utils'

type Props = {
  className?: string
}

/** Recordatorio visible en APK antes de la primera bajada del día. */
export function BackgroundRideHint({ className }: Props) {
  if (!Capacitor.isNativePlatform()) return null

  return (
    <div
      className={cn(
        'rounded-xl border border-gdh-brand/25 bg-gdh-brand/8 px-3 py-2.5 text-[11px] leading-relaxed text-slate-300',
        className
      )}
    >
      <p className="mb-1.5 flex items-center gap-1.5 font-semibold text-gdh-brand-highlight">
        <ShieldCheck size={14} aria-hidden />
        Pantalla apagada durante la bajada
      </p>
      <ul className="space-y-1 text-slate-400">
        <li className="flex items-start gap-1.5">
          <MapPin size={12} className="mt-0.5 shrink-0" aria-hidden />
          Ubicación «Siempre» y notificación GPS persistente
        </li>
        <li className="flex items-start gap-1.5">
          <Battery size={12} className="mt-0.5 shrink-0" aria-hidden />
          Sin optimización de batería para BLU3
        </li>
        <li className="flex items-start gap-1.5">
          <Bell size={12} className="mt-0.5 shrink-0" aria-hidden />
          GoPro: segunda notificación mientras esté conectada
        </li>
      </ul>
    </div>
  )
}
