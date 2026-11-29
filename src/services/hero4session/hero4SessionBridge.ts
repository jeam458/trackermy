import { Capacitor } from '@capacitor/core'
import { HERO4_SESSION_MOCK_STORAGE_KEY, type Hero4SessionBridge } from './hero4SessionTypes'
import { createMockHero4SessionBridge } from './mockHero4SessionBridge'
import { createNativeHero4SessionBridge } from './nativeHero4SessionBridge'
import { createStubHero4SessionBridge } from './stubHero4SessionBridge'

let cached: Hero4SessionBridge | null = null

export function isHero4SessionMockEnabled(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(HERO4_SESSION_MOCK_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function setHero4SessionMockEnabled(enabled: boolean) {
  if (typeof window === 'undefined') return
  try {
    if (enabled) window.localStorage.setItem(HERO4_SESSION_MOCK_STORAGE_KEY, '1')
    else window.localStorage.removeItem(HERO4_SESSION_MOCK_STORAGE_KEY)
  } catch {
    /* noop */
  }
  resetHero4SessionBridge()
}

export function resolveHero4SessionBridge(): Hero4SessionBridge {
  if (isHero4SessionMockEnabled()) return createMockHero4SessionBridge()
  if (Capacitor.isNativePlatform()) return createNativeHero4SessionBridge()
  return createStubHero4SessionBridge('web')
}

export function getHero4SessionBridge(): Hero4SessionBridge {
  if (!cached) cached = resolveHero4SessionBridge()
  return cached
}

export function resetHero4SessionBridge() {
  cached = null
}
