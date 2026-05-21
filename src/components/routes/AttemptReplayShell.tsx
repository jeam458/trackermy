'use client'

import { useCallback, useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import type { ReplayGpsPoint } from '@/lib/attemptReplayGps'
import type { TerrainGridPack } from '@/lib/terrain/types'
import { terrainGridPackFromRow, type RouteTerrainGridRow } from '@/lib/terrain/terrainGridService'
import { AttemptReplayViewer } from '@/components/routes/AttemptReplayViewer'
import { AttemptReplayViewerLoading } from '@/components/routes/AttemptReplayViewerLoading'
import { ReplayViewModeToggle, type ReplayViewMode } from '@/components/routes/ReplayViewModeToggle'
import { BrandLogoLoader } from '@/components/ui/BrandLogoLoader'

const AttemptReplayTerrain3D = dynamic(
  () =>
    import('@/components/routes/AttemptReplayTerrain3D').then((m) => ({
      default: m.AttemptReplayTerrain3D,
    })),
  { ssr: false, loading: () => <AttemptReplayViewerLoading /> }
)

export type AttemptReplayShellProps = {
  routeId: string
  points: ReplayGpsPoint[]
  videoUrl: string | null
  videoGpsOffsetMs: number
  riderAvatarUrl?: string | null
  riderDisplayName?: string | null
  onReady?: () => void
}

export function AttemptReplayShell({
  routeId,
  points,
  videoUrl,
  videoGpsOffsetMs,
  riderAvatarUrl,
  riderDisplayName,
  onReady,
}: AttemptReplayShellProps) {
  const [viewMode, setViewMode] = useState<ReplayViewMode>('3d')
  const [terrainLoading, setTerrainLoading] = useState(true)
  const [terrainPack, setTerrainPack] = useState<TerrainGridPack | null>(null)
  const [terrainError, setTerrainError] = useState<string | null>(null)

  const loadTerrain = useCallback(async () => {
    if (!routeId || points.length < 2) {
      setTerrainLoading(false)
      return
    }
    setTerrainLoading(true)
    setTerrainError(null)
    try {
      let res = await fetch(`/api/dashboard/routes/terrain-grid?routeId=${encodeURIComponent(routeId)}`)
      let json = (await res.json()) as { grid?: RouteTerrainGridRow | null; ready?: boolean }
      if (!json.ready) {
        res = await fetch('/api/dashboard/routes/terrain-grid', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ routeId, gpsPoints: points }),
        })
        json = (await res.json()) as { grid?: RouteTerrainGridRow | null; error?: string; ready?: boolean }
        if (!res.ok) {
          setTerrainError((json as { error?: string }).error || 'No se pudo generar el terreno')
          setTerrainPack(null)
          return
        }
      }
      const pack = terrainGridPackFromRow(json.grid ?? null)
      setTerrainPack(pack)
    } catch {
      setTerrainError('Error de red al cargar terreno')
      setTerrainPack(null)
    } finally {
      setTerrainLoading(false)
    }
  }, [routeId, points])

  useEffect(() => {
    void loadTerrain()
  }, [loadTerrain])

  useEffect(() => {
    if (!terrainLoading && !terrainPack && viewMode === '3d') {
      setViewMode('2d')
    }
  }, [terrainLoading, terrainPack, viewMode])

  const terrainReady = Boolean(terrainPack)

  return (
    <div className="space-y-3">
      <ReplayViewModeToggle
        mode={viewMode}
        onChange={setViewMode}
        terrainReady={terrainReady}
        terrainLoading={terrainLoading}
      />

      {terrainError && viewMode === '3d' ? (
        <p className="text-xs text-amber-300/90 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2">
          {terrainError}. Mostrando vista 2D.
        </p>
      ) : null}

      {viewMode === '2d' ? (
        <AttemptReplayViewer
          points={points}
          videoUrl={videoUrl}
          videoGpsOffsetMs={videoGpsOffsetMs}
          riderAvatarUrl={riderAvatarUrl}
          riderDisplayName={riderDisplayName}
          onReady={onReady}
        />
      ) : terrainLoading ? (
        <div className="flex min-h-[min(52vh,420px)] items-center justify-center rounded-xl border border-white/10 bg-gdh-card">
          <BrandLogoLoader label="Preparando cuadrícula 3D…" compact />
        </div>
      ) : terrainPack ? (
        <AttemptReplayTerrain3D
          points={points}
          gridPack={terrainPack}
          videoUrl={videoUrl}
          videoGpsOffsetMs={videoGpsOffsetMs}
          riderAvatarUrl={riderAvatarUrl}
          riderDisplayName={riderDisplayName}
          onReady={onReady}
        />
      ) : (
        <AttemptReplayViewer
          points={points}
          videoUrl={videoUrl}
          videoGpsOffsetMs={videoGpsOffsetMs}
          riderAvatarUrl={riderAvatarUrl}
          riderDisplayName={riderDisplayName}
          onReady={onReady}
        />
      )}
    </div>
  )
}

