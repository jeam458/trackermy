import { Capacitor } from '@capacitor/core'
import { INSTA360_MOCK_STORAGE_KEY, type Insta360Bridge } from './insta360Types'
import { createMockInsta360Bridge } from './mockInsta360Bridge'
import { createNativeInsta360Bridge } from './nativeInsta360Bridge'
import { createStubInsta360Bridge } from './stubInsta360Bridge'

let cached: Insta360Bridge | null = null

export function isInsta360MockEnabled(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(INSTA360_MOCK_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function setInsta360MockEnabled(enabled: boolean) {
  if (typeof window === 'undefined') return
  try {
    if (enabled) window.localStorage.setItem(INSTA360_MOCK_STORAGE_KEY, '1')
    else window.localStorage.removeItem(INSTA360_MOCK_STORAGE_KEY)
  } catch {
    /* noop */
  }
  resetInsta360Bridge()
}

export function resolveInsta360Bridge(): Insta360Bridge {
  if (isInsta360MockEnabled()) return createMockInsta360Bridge()
  if (Capacitor.isNativePlatform()) return createNativeInsta360Bridge()
  return createStubInsta360Bridge('web')
}

export function getInsta360Bridge(): Insta360Bridge {
  if (!cached) cached = resolveInsta360Bridge()
  return cached
}

export function resetInsta360Bridge() {
  cached = null
}
