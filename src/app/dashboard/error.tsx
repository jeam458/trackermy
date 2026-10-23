'use client'

export default function DashboardError({
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-lg font-semibold text-white">La pantalla se cerró</p>
      <p className="max-w-sm text-sm text-slate-300">
        Si estabas en una bajada, los puntos siguen en el teléfono. Vuelve a grabar para
        confirmarla.
      </p>
      <button
        type="button"
        className="rounded-full bg-[#1E6296] px-5 py-3 text-sm font-semibold text-white"
        onClick={() => {
          window.location.assign('/dashboard/routes/record')
        }}
      >
        Volver a la bajada
      </button>
      <button type="button" className="text-sm text-slate-400" onClick={() => reset()}>
        Reintentar
      </button>
    </div>
  )
}
