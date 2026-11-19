/**
 * Señal visual/sonora para sincronización de pausa en squad (modo offline).
 *
 * Cuando no hay conexión, el líder no puede propagar la pausa via Realtime.
 * Esta utilidad emite un beep y muestra un indicador visual grande para que
 * los riders cercanos (≤30m) puedan ver/oir y pausar manualmente.
 */

export type SquadPauseSignalType = 'pause' | 'resume'

/**
 * Reproduce un beep corto usando Web Audio API.
 * No requiere archivos de audio externos.
 */
export function playSquadBeep(type: SquadPauseSignalType): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()

    osc.connect(gain)
    gain.connect(ctx.destination)

    if (type === 'pause') {
      // Dos beeps cortos (pausa)
      osc.frequency.value = 880
      gain.gain.value = 0.3
      osc.start(ctx.currentTime)
      osc.stop(ctx.currentTime + 0.15)
      const osc2 = ctx.createOscillator()
      const gain2 = ctx.createGain()
      osc2.connect(gain2)
      gain2.connect(ctx.destination)
      osc2.frequency.value = 660
      gain2.gain.value = 0.3
      osc2.start(ctx.currentTime + 0.2)
      osc2.stop(ctx.currentTime + 0.35)
    } else {
      // Un beep largo (reanudación)
      osc.frequency.value = 660
      gain.gain.value = 0.3
      osc.start(ctx.currentTime)
      osc.stop(ctx.currentTime + 0.4)
    }

    // Limpiar después.
    setTimeout(() => {
      try { ctx.close() } catch { /* noop */ }
    }, 1000)
  } catch {
    // Web Audio no disponible (ej. en Capacitor sin permisos).
  }
}

/**
 * Preferencia de sonido (localStorage).
 */
const SOUND_PREF_KEY = 'patt:squad-sound-enabled'

export function isSquadSoundEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true
  try {
    const v = localStorage.getItem(SOUND_PREF_KEY)
    if (v === null) return true // default: enabled
    return v === '1'
  } catch {
    return true
  }
}

export function setSquadSoundEnabled(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? '1' : '0')
  } catch {
    /* noop */
  }
}