'use client'

import Link from 'next/link'
import { useState } from 'react'
import {
  ArrowLeft,
  Camera,
  Download,
  Film,
  Loader2,
  Pause,
  Play,
  Radio,
  Square,
  Unplug,
  Wifi,
} from 'lucide-react'
import {
  DashboardAppTopBar,
  DashboardAppTopBarHeading,
  DASHBOARD_APP_TOP_BAR_ICON_BUTTON_CLASS,
} from '@/app/dashboard/components/DashboardAppTopBar'
import { DashboardScreen } from '@/app/dashboard/components/DashboardScreen'
import { BrandSpinner } from '@/components/ui/BrandLogoLoader'
import { useGoProLab } from '@/hooks/useGoProLab'
import { OpenGoPro } from '@/plugins/openGoPro'
import { cn } from '@/lib/utils'

function LogLevelDot({ level }: { level: 'info' | 'ok' | 'error' }) {
  return (
    <span
      className={cn(
        'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
        level === 'ok' && 'bg-emerald-400',
        level === 'error' && 'bg-red-400',
        level === 'info' && 'bg-slate-500'
      )}
    />
  )
}

export default function GoProLabPage() {
  const lab = useGoProLab()
  const [repairingWifi, setRepairingWifi] = useState(false)
  const [repairWifiError, setRepairWifiError] = useState<string | null>(null)

  const repairWifi = async () => {
    setRepairingWifi(true)
    setRepairWifiError(null)
    try {
      await OpenGoPro.repairLegacyWifi()
    } catch (error) {
      setRepairWifiError(error instanceof Error ? error.message : 'No se pudo abrir los ajustes WiFi.')
    } finally {
      setRepairingWifi(false)
    }
  }

  return (
    <DashboardScreen
      className="gdh-immersive-page"
      contentClassName="space-y-4 pb-8"
      header={
        <DashboardAppTopBar
          leading={
            <Link
              href="/dashboard/routes/record"
              className={cn(DASHBOARD_APP_TOP_BAR_ICON_BUTTON_CLASS)}
              aria-label="Volver a grabar"
            >
              <ArrowLeft size={20} aria-hidden />
            </Link>
          }
          center={
            <DashboardAppTopBarHeading
              title="Laboratorio GoPro"
              subtitle="Conectar y probar antes de la bajada"
            />
          }
        />
      }
    >
      <p className="text-xs leading-relaxed text-slate-400">
        Empareja la cámara aquí (HERO9+). El nombre BLE suele ser <strong className="font-medium text-slate-200">GoPro XXXX</strong>{' '}
        (últimos 4 del serial; p. ej. …4544 → «GoPro 4544»), no el nombre bonito de la cámara
        («HERO13 Black de Wally»). Cuando funcione connect → shutter → descarga, ya puedes ir a Grabar
        bajada.
      </p>

      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-100">
        <p className="font-semibold text-amber-50">«App Quik» en la GoPro = limitación del firmware</p>
        <p className="mt-1 text-amber-100/90">
          GoPro <strong>no permite</strong> mostrar «BLU3 app» en la cámara. Cualquier app de
          terceros (Open GoPro) aparece como Quik. Eso no afecta el control desde BLU3.
        </p>
      </div>

      {lab.isNative ? (
        <section className="rounded-2xl border border-white/10 bg-gdh-card p-4 space-y-3">
          <h2 className="text-sm font-bold text-white">0 · Permisos Android</h2>
          <div className="flex flex-wrap gap-2 text-[11px]">
            <span
              className={cn(
                'rounded-full border px-2.5 py-1',
                lab.permStatus?.bluetoothConnect
                  ? 'border-emerald-400/40 text-emerald-200'
                  : 'border-red-400/40 text-red-200'
              )}
            >
              Bluetooth {lab.permStatus?.bluetoothConnect ? 'OK' : 'NO'}
            </span>
            <span
              className={cn(
                'rounded-full border px-2.5 py-1',
                lab.permStatus?.fineLocation
                  ? 'border-emerald-400/40 text-emerald-200'
                  : 'border-red-400/40 text-red-200'
              )}
            >
              Ubicación {lab.permStatus?.fineLocation ? 'OK' : 'NO'}
            </span>
            <span
              className={cn(
                'rounded-full border px-2.5 py-1',
                lab.permStatus?.nearbyWifi
                  ? 'border-emerald-400/40 text-emerald-200'
                  : 'border-red-400/40 text-red-200'
              )}
            >
              Wi‑Fi cercano {lab.permStatus?.nearbyWifi ? 'OK' : 'NO'}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={lab.busy}
              onClick={() => void lab.requestPerms()}
              className="rounded-lg border border-gdh-brand/40 bg-gdh-brand/15 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              Pedir permisos
            </button>
            <button
              type="button"
              disabled={lab.busy}
              onClick={() => void lab.openPermSettings()}
              className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 disabled:opacity-50"
            >
              Abrir Ajustes app
            </button>
            <button
              type="button"
              disabled={lab.busy}
              onClick={() => void lab.refreshPerms()}
              className="rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 disabled:opacity-50"
            >
              Actualizar estado
            </button>
          </div>
        </section>
      ) : null}

      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-100">
        <p className="font-semibold text-amber-50">Tras conectar</p>
        <p className="mt-1 text-amber-100/90">
          Acepta <strong>Agregar redes Wi‑Fi</strong> si aparece. La notificación muestra REC /
          batería / nombre. Inserta microSD (v30+). Al salir del lab la sesión nativa se mantiene.
        </p>
      </div>

      {!lab.isNative ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          Estás en web: usa «Probar sin cámara» o instala el APK para BLE/Wi‑Fi reales.
        </div>
      ) : null}

      {lab.error ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-100">
          {lab.error}
        </div>
      ) : null}

      {/* Estado */}
      <section className="rounded-2xl border border-white/10 bg-gdh-card p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Estado</p>
            <p className="mt-0.5 text-sm font-semibold text-white">
              {lab.isConnected
                ? lab.encoding
                  ? `Grabando · ${lab.device?.name}`
                  : `Lista · ${lab.device?.name}`
                : lab.state === 'scanning'
                  ? 'Buscando…'
                  : lab.state === 'connecting'
                    ? 'Conectando…'
                    : 'Sin cámara'}
            </p>
            {lab.isConnected && lab.camStatus ? (
              <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                <span
                  className={cn(
                    'rounded-full border px-2 py-0.5',
                    lab.camStatus.paired
                      ? 'border-emerald-400/40 text-emerald-200'
                      : 'border-white/15 text-slate-400'
                  )}
                >
                  BLE {lab.camStatus.paired ? 'OK' : '—'}
                </span>
                <span
                  className={cn(
                    'rounded-full border px-2 py-0.5',
                    lab.camStatus.wifiBound
                      ? 'border-emerald-400/40 text-emerald-200'
                      : 'border-white/15 text-slate-400'
                  )}
                >
                  Wi‑Fi {lab.camStatus.wifiBound ? 'OK' : '—'}
                </span>
                <span
                  className={cn(
                    'rounded-full border px-2 py-0.5',
                    lab.encoding
                      ? 'border-red-400/50 text-red-200'
                      : 'border-white/15 text-slate-300'
                  )}
                >
                  {lab.encoding ? 'REC' : 'Idle'}
                </span>
                <span className="rounded-full border border-white/15 px-2 py-0.5 text-slate-300">
                  Bat{' '}
                  {lab.camStatus.batteryPercent >= 0
                    ? `${lab.camStatus.batteryPercent}%`
                    : '—'}
                </span>
                {lab.camStatus.wifiSsid ? (
                  <span className="max-w-[12rem] truncate rounded-full border border-white/15 px-2 py-0.5 text-slate-400">
                    {lab.camStatus.wifiSsid}
                  </span>
                ) : null}
              </div>
            ) : null}
            {lab.preferred && !lab.isConnected ? (
              <p className="mt-1 text-[11px] text-slate-500">
                Preferida: {lab.preferred.name}
              </p>
            ) : null}
          </div>
          <Camera
            size={22}
            className={cn(
              lab.isConnected ? 'text-emerald-400' : 'text-slate-500'
            )}
            aria-hidden
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {!lab.isConnected ? (
            <>
              <button
                type="button"
                disabled={lab.busy}
                onClick={() => void lab.scan()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gdh-brand/40 bg-gdh-brand/15 px-3 py-2 text-xs font-semibold text-white hover:bg-gdh-brand/20 disabled:opacity-50"
              >
                {lab.state === 'scanning' ? (
                  <Loader2 size={14} className="animate-spin" aria-hidden />
                ) : (
                  <Radio size={14} aria-hidden />
                )}
                Buscar
              </button>
              {lab.preferred ? (
                <button
                  type="button"
                  disabled={lab.busy}
                  onClick={() => void lab.reconnectPreferred()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/15 disabled:opacity-50"
                >
                  <Wifi size={14} aria-hidden />
                  Reconectar preferida
                </button>
              ) : null}
              <button
                type="button"
                disabled={lab.busy}
                onClick={() => void lab.connect('wifi-gopro:active')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/15 disabled:opacity-50"
              >
                <Camera size={14} aria-hidden />
                Session por WiFi
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={lab.busy}
                onClick={() => void lab.pollCamStatus()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50"
              >
                Actualizar estado
              </button>
              <button
                type="button"
                disabled={lab.busy}
                onClick={() => void lab.disconnect()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50"
              >
                <Unplug size={14} aria-hidden />
                Desconectar
              </button>
            </>
          )}
          {lab.busy ? <BrandSpinner size={18} /> : null}
        </div>

        {!lab.isConnected && lab.devices.length > 0 ? (
          <ul className="space-y-2 pt-1">
            {lab.devices.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  disabled={lab.busy}
                  onClick={() => void lab.connect(d.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-left hover:bg-white/10 disabled:opacity-50"
                >
                  <span>
                    <span className="block text-sm font-semibold text-white">{d.name}</span>
                    {d.rssi != null ? (
                      <span className="block text-[11px] text-slate-500">Señal {d.rssi} dBm</span>
                    ) : null}
                  </span>
                  <span className="text-xs font-medium text-gdh-brand-highlight">Conectar</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
          <button
            type="button"
            disabled={repairingWifi}
            onClick={() => void repairWifi()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-500/15 disabled:opacity-50"
          >
            <Wifi size={14} aria-hidden />
            {repairingWifi ? 'Abriendo ajustes…' : 'Reparar WiFi Session'}
          </button>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
            Si Android muestra dos redes con el mismo nombre, elimina la que dice «Revisa contraseña» y vuelve a emparejar la Session una vez.
          </p>
          {repairWifiError ? (
            <p className="mt-1 text-[11px] text-red-300">{repairWifiError}</p>
          ) : null}
        </div>

        {!lab.mockEnabled ? (
          <button
            type="button"
            disabled={lab.busy}
            onClick={() => void lab.enableMock()}
            className="w-full text-left text-[11px] text-slate-500 underline-offset-2 hover:text-slate-300 hover:underline disabled:opacity-50"
          >
            Probar sin cámara (mock)
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void lab.disableMock()}
            className="w-full text-left text-[11px] text-cyan-300/80 underline-offset-2 hover:underline"
          >
            Desactivar mock
          </button>
        )}
        {lab.preferred ? (
          <button
            type="button"
            onClick={() => lab.clearPreferred()}
            className="w-full text-left text-[11px] text-slate-600 underline-offset-2 hover:text-slate-400 hover:underline"
          >
            Olvidar cámara preferida
          </button>
        ) : null}
      </section>

      {/* Comandos obturador */}
      <section className="rounded-2xl border border-white/10 bg-gdh-card p-4 space-y-3">
        <h2 className="text-sm font-bold text-white">1 · Obturador</h2>
        <p className="text-[11px] text-slate-500">
          Prueba REC / STOP manual. En la bajada esto lo hace la app sola.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={lab.busy || !lab.isConnected || lab.encoding}
            onClick={() => void lab.startShutter()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/35 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-100 hover:bg-red-500/20 disabled:opacity-40"
          >
            <Play size={14} aria-hidden />
            Start shutter
          </button>
          <button
            type="button"
            disabled={lab.busy || !lab.isConnected || !lab.encoding}
            onClick={() => void lab.stopShutter()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-40"
          >
            <Square size={14} aria-hidden />
            Stop shutter
          </button>
        </div>
      </section>

      {/* Fase nativa */}
      {lab.isNative ? (
        <section className="rounded-2xl border border-white/10 bg-gdh-card p-4 space-y-3">
          <h2 className="text-sm font-bold text-white">2 · Fase nativa (como en bajada)</h2>
          <p className="text-[11px] text-slate-500">
            Envía la misma política que usa el GPS con pantalla apagada.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!lab.isConnected || lab.busy}
              onClick={() => void lab.testNativePhase('free_recording')}
              className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 disabled:opacity-40"
            >
              Ruta libre → REC
            </button>
            <button
              type="button"
              disabled={!lab.isConnected || lab.busy}
              onClick={() => void lab.testNativePhase('published_pre_gate')}
              className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 disabled:opacity-40"
            >
              Publicada · antes partida
            </button>
            <button
              type="button"
              disabled={!lab.isConnected || lab.busy}
              onClick={() => void lab.testNativePhase('published_live')}
              className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 disabled:opacity-40"
            >
              Publicada · cruzó partida
            </button>
            <button
              type="button"
              disabled={!lab.isConnected || lab.busy}
              onClick={() => void lab.testNativePhase('paused')}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 disabled:opacity-40"
            >
              <Pause size={12} aria-hidden />
              Pausa
            </button>
            <button
              type="button"
              disabled={!lab.isConnected || lab.busy}
              onClick={() => void lab.testNativePhase('idle')}
              className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 disabled:opacity-40"
            >
              Idle / stop
            </button>
          </div>
        </section>
      ) : null}

      {/* Descarga */}
      <section className="rounded-2xl border border-white/10 bg-gdh-card p-4 space-y-3">
        <h2 className="text-sm font-bold text-white">3 · Galería de la GoPro</h2>
        <p className="text-[11px] text-slate-500">
          Lista los MP4 de la microSD, elige cuáles bajar y cópialos a la galería local de BLU3.
          Detén el obturador antes si sigue grabando.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={lab.busy || !lab.isConnected}
            onClick={() => void lab.refreshCameraMedia()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-40"
          >
            <Film size={14} aria-hidden />
            Ver vídeos en cámara
          </button>
          <button
            type="button"
            disabled={lab.busy || !lab.isConnected}
            onClick={() => void lab.downloadClips()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gdh-brand/40 bg-gdh-brand/15 px-3 py-2 text-xs font-semibold text-white hover:bg-gdh-brand/20 disabled:opacity-40"
          >
            <Download size={14} aria-hidden />
            Solo el último
          </button>
        </div>

        {lab.downloadProgress && (
          <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2">
            <p className="text-xs text-slate-300">
              Descargando vídeo…
              {lab.downloadProgress.total > 0 && (
                <span className="ml-2 font-mono tabular-nums text-gdh-brand-highlight">
                  {Math.round((lab.downloadProgress.current / lab.downloadProgress.total) * 100)}%
                </span>
              )}
            </p>
            {lab.downloadProgress.total > 0 && (
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gdh-brand-highlight transition-all duration-300"
                  style={{
                    width: `${Math.min(100, (lab.downloadProgress.current / lab.downloadProgress.total) * 100)}%`,
                  }}
                />
              </div>
            )}
          </div>
        )}

        {lab.cameraMedia.length > 0 ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="text-slate-400">
                {lab.selectedMediaPaths.length} de {lab.cameraMedia.length} seleccionados
              </span>
              <button
                type="button"
                disabled={lab.busy}
                onClick={() => lab.selectAllMedia()}
                className="text-gdh-brand-highlight underline-offset-2 hover:underline disabled:opacity-40"
              >
                Todos
              </button>
              <button
                type="button"
                disabled={lab.busy || lab.selectedMediaPaths.length === 0}
                onClick={() => lab.clearMediaSelection()}
                className="text-slate-500 underline-offset-2 hover:underline disabled:opacity-40"
              >
                Ninguno
              </button>
            </div>
            <ul className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {lab.cameraMedia.map((m) => {
                const selected = lab.selectedMediaPaths.includes(m.path)
                const when =
                  m.modifiedAtMs > 0
                    ? new Date(m.modifiedAtMs).toLocaleString(undefined, {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : ''
                const mb =
                  m.size > 0 ? `${(m.size / (1024 * 1024)).toFixed(1)} MB` : ''
                return (
                  <li key={m.path}>
                    <button
                      type="button"
                      disabled={lab.busy}
                      onClick={() => lab.toggleMediaPath(m.path)}
                      className={cn(
                        'flex w-full items-start gap-2 rounded-xl border px-3 py-2 text-left disabled:opacity-50',
                        selected
                          ? 'border-gdh-brand/50 bg-gdh-brand/15'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/5'
                      )}
                    >
                      <span
                        className={cn(
                          'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px]',
                          selected
                            ? 'border-gdh-brand bg-gdh-brand text-black'
                            : 'border-white/25 text-transparent'
                        )}
                        aria-hidden
                      >
                        ✓
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-white">
                          {m.name}
                        </span>
                        <span className="block text-[10px] text-slate-500">
                          {m.folder}
                          {when ? ` · ${when}` : ''}
                          {mb ? ` · ${mb}` : ''}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
            <button
              type="button"
              disabled={lab.busy || !lab.isConnected || lab.selectedMediaPaths.length === 0}
              onClick={() => void lab.downloadSelectedMedia()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-gdh-brand/40 bg-gdh-brand/15 px-3 py-2.5 text-xs font-semibold text-white hover:bg-gdh-brand/20 disabled:opacity-40"
            >
              <Download size={14} aria-hidden />
              Descargar seleccionados ({lab.selectedMediaPaths.length})
            </button>
          </div>
        ) : (
          <p className="text-[11px] text-slate-500">
            Pulsa «Ver vídeos en cámara» para navegar la SD de la GoPro.
          </p>
        )}

        {lab.lastClips.length > 0 ? (
          <ul className="space-y-1 text-[11px] text-slate-400">
            <li className="font-semibold text-slate-300">Última descarga local:</li>
            {lab.lastClips.map((c) => (
              <li key={c.id} className="truncate">
                · {c.name}
                {c.size > 0 ? ` (${(c.size / (1024 * 1024)).toFixed(1)} MB)` : ''}
              </li>
            ))}
          </ul>
        ) : null}
        <Link
          href="/dashboard/gallery/rides"
          className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-gdh-brand-highlight hover:underline"
        >
          <Film size={13} aria-hidden />
          Abrir galería de bajadas
        </Link>
      </section>

      {/* Log */}
      <section className="rounded-2xl border border-white/10 bg-gdh-card p-4 space-y-2">
        <h2 className="text-sm font-bold text-white">Registro de comandos</h2>
        {lab.log.length === 0 ? (
          <p className="text-[11px] text-slate-500">Aún no hay eventos.</p>
        ) : (
          <ul className="max-h-56 space-y-1.5 overflow-y-auto font-mono text-[10px] leading-snug">
            {lab.log.map((entry) => (
              <li key={entry.id} className="flex gap-2 text-slate-400">
                <LogLevelDot level={entry.level} />
                <span className="min-w-0 flex-1">
                  <span className="text-slate-600">
                    {new Date(entry.at).toLocaleTimeString('es', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}{' '}
                  </span>
                  <span
                    className={cn(
                      entry.level === 'error' && 'text-red-300',
                      entry.level === 'ok' && 'text-emerald-300',
                      entry.level === 'info' && 'text-slate-300'
                    )}
                  >
                    {entry.message}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Link
        href="/dashboard/routes/record"
        className="flex w-full items-center justify-center rounded-xl border border-gdh-brand/40 bg-gdh-brand/15 px-4 py-3 text-sm font-semibold text-white hover:bg-gdh-brand/20"
      >
        Ir a Grabar bajada
      </Link>
    </DashboardScreen>
  )
}
