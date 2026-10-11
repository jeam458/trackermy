import { Capacitor } from '@capacitor/core'
import { GOPRO_MOCK_STORAGE_KEY, type GoProBridge } from './goproTypes'
import { createMockGoProBridge } from './mockGoProBridge'
import { createNativeGoProBridge } from './nativeGoProBridge'
import { createStubGoProBridge } from './stubGoProBridge'

let cached: GoProBridge | null = null

export function isGoProMockEnabled(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(GOPRO_MOCK_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function setGoProMockEnabled(enabled: boolean) {
  if (typeof window === 'undefined') return
  try {
    if (enabled) window.localStorage.setItem(GOPRO_MOCK_STORAGE_KEY, '1')
    else window.localStorage.removeItem(GOPRO_MOCK_STORAGE_KEY)
  } catch {
    /* noop */
  }
  resetGoProBridge()
}

export function resolveGoProBridge(): GoProBridge {
  if (isGoProMockEnabled()) return createMockGoProBridge()
  if (Capacitor.isNativePlatform()) return createNativeGoProBridge()
  return createStubGoProBridge('web')
}

export function getGoProBridge(): GoProBridge {
  if (!cached) cached = resolveGoProBridge()
  return cached
}

export function resetGoProBridge() {
  cached = null
}
