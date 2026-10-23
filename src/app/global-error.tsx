'use client'

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <html lang="es">
      <body className="m-0 bg-[#121a22] text-white">
        <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 px-6 text-center">
          <p className="text-lg font-semibold">La pantalla se cerró</p>
          <p className="max-w-sm text-sm text-slate-300">
            Si estabas en una bajada, los puntos siguen en el teléfono.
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
      </body>
    </html>
  )
}
