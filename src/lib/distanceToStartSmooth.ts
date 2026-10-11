/**
 * Suavizado de distancia al partidor / meta para UI y armado.
 * Combina mediana de ventana corta + EMA, y resta peso a fixes con accuracy mala.
 * Evita saltos típicos 15↔40 m por ruido GPS.
 */

export type DistanceSmoother = {
  reset: () => void
  push: (rawMeters: number, accuracyM?: number | null) => number
  value: () => number | null
  sampleCount: () => number
}

export function createDistanceSmoother(opts?: {
  windowSize?: number
  /** 0–1; mayor = reacciona más rápido al fix nuevo. */
  alpha?: number
}): DistanceSmoother {
  const windowSize = Math.max(3, opts?.windowSize ?? 6)
  const baseAlpha = opts?.alpha ?? 0.38
  let ema: number | null = null
  const buf: number[] = []

  const medianOf = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b)
    return s[Math.floor(s.length / 2)]!
  }

  return {
    reset() {
      ema = null
      buf.length = 0
    },
    push(rawMeters, accuracyM) {
      if (!Number.isFinite(rawMeters) || rawMeters < 0) {
        return ema ?? rawMeters
      }

      buf.push(rawMeters)
      while (buf.length > windowSize) buf.shift()

      const med = medianOf(buf)
      const acc =
        accuracyM != null && Number.isFinite(accuracyM) && accuracyM > 0 ? accuracyM : null
      // Fixes peores que ~22 m aportan menos al EMA.
      const weight =
        acc == null ? 1 : acc <= 18 ? 1 : acc >= 45 ? 0.28 : Math.max(0.28, 18 / acc)
      const a = Math.min(0.72, Math.max(0.12, baseAlpha * weight))

      if (ema == null) {
        ema = med
      } else {
        ema = a * med + (1 - a) * ema
        // Anti-spike: un salto brutal no arrastra todo el promedio.
        if (Math.abs(rawMeters - ema) > 48 && buf.length >= 3) {
          ema = 0.18 * rawMeters + 0.82 * ema
        }
      }
      return ema
    },
    value() {
      return ema
    },
    sampleCount() {
      return buf.length
    },
  }
}

/** Varias lecturas rápidas → un valor suavizado (botón «Actualizar distancia»). */
export async function burstSmoothDistanceM(options: {
  sampleCount?: number
  gapMs?: number
  read: () => Promise<{ meters: number; accuracyM: number | null }>
  smoother?: DistanceSmoother
}): Promise<{ meters: number; accuracyM: number | null; samples: number }> {
  const n = Math.max(2, options.sampleCount ?? 4)
  const gap = options.gapMs ?? 280
  const smoother = options.smoother ?? createDistanceSmoother({ windowSize: n, alpha: 0.45 })
  if (!options.smoother) smoother.reset()

  let lastAcc: number | null = null
  let last = 0
  for (let i = 0; i < n; i++) {
    const s = await options.read()
    lastAcc = s.accuracyM
    last = smoother.push(s.meters, s.accuracyM)
    if (i < n - 1) {
      await new Promise((r) => setTimeout(r, gap))
    }
  }
  return {
    meters: smoother.value() ?? last,
    accuracyM: lastAcc,
    samples: smoother.sampleCount(),
  }
}
