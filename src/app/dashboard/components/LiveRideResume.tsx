'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { peekLiveRide } from '@/lib/liveRide/liveRideJournal'

/** Si la bajada sigue abierta, al volver a la app regresamos a grabar. */
export function LiveRideResume() {
  const pathname = usePathname()
  const router = useRouter()

  useEffect(() => {
    const go = () => {
      if (!peekLiveRide()) return
      if (pathname.startsWith('/dashboard/routes/record')) return
      router.replace('/dashboard/routes/record')
    }
    go()
    if (!Capacitor.isNativePlatform()) return
    let remove: (() => void) | undefined
    void App.addListener('resume', go).then((handle) => {
      remove = () => {
        void handle.remove()
      }
    })
    return () => remove?.()
  }, [pathname, router])

  return null
}
