'use client'

import type { TerrainLayerRow } from '@/lib/terrain/types'

type Props = {
  layers: TerrainLayerRow[]
  source: string
}

export function TerrainLayersPanel({ layers, source }: Props) {
  return (
    <div className="rounded-xl border border-white/10 bg-slate-950/90 overflow-hidden text-xs">
      <div className="grid grid-cols-3 gap-2 px-3 py-2 border-b border-white/10 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
        <span>Layers</span>
        <span>Dataset</span>
        <span className="text-right">Year</span>
      </div>
      <ul className="divide-y divide-white/5">
        {layers.map((layer) => (
          <li key={layer.key} className="grid grid-cols-3 gap-2 px-3 py-2 items-center">
            <span className="text-slate-200 flex items-center gap-2">
              {layer.label}
              {layer.count != null ? (
                <span className="rounded-md bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-mono text-sky-200">
                  {layer.count}
                </span>
              ) : (
                <span className="rounded-md bg-red-500/15 px-1.5 py-0.5 text-[10px] text-red-300/90">
                  No item
                </span>
              )}
            </span>
            <span className="text-slate-500 truncate">{layer.dataset}</span>
            <span className="text-right text-slate-400 font-mono">{layer.year}</span>
          </li>
        ))}
      </ul>
      <p className="px-3 py-2 text-[10px] text-slate-500 border-t border-white/5">
        Fuente: {source === 'gps_derived' ? 'GPS de la ruta (cache en BD)' : source}
      </p>
    </div>
  )
}
