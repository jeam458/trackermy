'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { GuardDhSplashScreen } from '@/components/brand/GuardDhSplashScreen'
import { getAuthUserOrNull } from '@/lib/authSession'

const SPLASH_MS = 1600

/**
 * Entrada `/`: splash de marca y luego dashboard si hay sesión, si no login.
 */
export function HomeEntryClient() {
  const router = useRouter()
  const [phase, setPhase] = useState<'splash' | 'routing'>('splash')

  useEffect(() => {
    const t = window.setTimeout(() => setPhase('routing'), SPLASH_MS)
    return () => window.clearTimeout(t)
  }, [])

  useEffect(() => {
    if (phase !== 'routing') return
    let cancelled = false
    void (async () => {
      try {
        const user = await getAuthUserOrNull()
        if (cancelled) return
        if (user) router.replace('/dashboard')
        else router.replace('/login')
      } catch {
        if (!cancelled) router.replace('/login')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [phase, router])

  return <GuardDhSplashScreen />
}
