import type { GuideContext } from '@/lib/guide-ai/types'

const CACHE_TTL_MS = 90_000
const inflight = new Map<string, Promise<GuideContext>>()
const cache = new Map<string, { ctx: GuideContext; at: number }>()

export function guideContextSessionKey(input: {
  pathname: string
  userId: string
  routeId?: string | null
  attemptId?: string | null
}): string {
  return `${input.userId}|${input.pathname}|${input.routeId ?? ''}|${input.attemptId ?? ''}`
}

export function invalidateGuideContextCache(prefix?: string): void {
  if (!prefix) {
    inflight.clear()
    cache.clear()
    return
  }
  for (const k of [...inflight.keys(), ...cache.keys()]) {
    if (k.startsWith(prefix)) {
      inflight.delete(k)
      cache.delete(k)
    }
  }
}

/** Una petición guide-context por sesión de pantalla; evita tormenta de GET si un effect se re-dispara. */
export async function fetchGuideContextCached(
  key: string,
  fetcher: () => Promise<GuideContext>
): Promise<GuideContext> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return hit.ctx
  }
  const pending = inflight.get(key)
  if (pending) return pending

  const promise = fetcher()
    .then((ctx) => {
      cache.set(key, { ctx, at: Date.now() })
      inflight.delete(key)
      return ctx
    })
    .catch((err) => {
      inflight.delete(key)
      throw err
    })
  inflight.set(key, promise)
  return promise
}
