'use client'

import { cn } from '@/lib/utils'

export type ReplayViewMode = '2d' | '3d'

type Props = {
  mode: ReplayViewMode
  onChange: (mode: ReplayViewMode) => void
  terrainReady: boolean
  terrainLoading?: boolean
}

export function ReplayViewModeToggle({ mode, onChange, terrainReady, terrainLoading }: Props) {
  return (
    <div className="flex rounded-xl border border-white/10 bg-slate-900/80 p-1 text-xs font-semibold">
      <button
        type="button"
        onClick={() => onChange('2d')}
        className={cn(
          'flex-1 rounded-lg px-4 py-2 transition-colors',
          mode === '2d' ? 'bg-white text-slate-900 shadow' : 'text-slate-400 hover:text-slate-200'
        )}
      >
        2D Map
      </button>
      <button
        type="button"
        onClick={() => onChange('3d')}
        disabled={!terrainReady && !terrainLoading}
        className={cn(
          'flex-1 rounded-lg px-4 py-2 transition-colors',
          mode === '3d' ? 'bg-white text-slate-900 shadow' : 'text-slate-400 hover:text-slate-200',
          !terrainReady && !terrainLoading && 'opacity-40 cursor-not-allowed'
        )}
      >
        {terrainLoading ? '3D…' : '3D Terreno'}
      </button>
    </div>
  )
}

