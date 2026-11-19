# AGENTS.md — BLU3 / app-bike

Instrucciones compactas para sesiones de OpenCode en este repo. Si un punto no es obvio desde los nombres de archivo o los scripts, está aquí.

## Qué es este proyecto

- **Next.js 16** (App Router, React 19, TypeScript 5, Tailwind 4) empaquetado también como app móvil con **Capacitor 8** (Android/iOS).
- **PWA** via Serwist (`src/app/sw.ts`); service worker precachea la app y cachea tiles de mapa para offline.
- **Backend/Auth/DB** en Supabase (SSR con `@supabase/ssr`).
- Deploy web en **Netlify** (`netlify.toml`).
- Hay un microservicio Python aparte en `replay-service/` para procesamiento 3D de replays.

## Comandos esenciales

```bash
# Dev web
npm run dev              # next dev --webpack

# Build web (normal, con Serwist)
npm run build

# Tests (Jest + jsdom, alias @/* → src/*)
npm test                 # 36 suites / ~148 tests al momento de escribir esto
npm test -- CreateRouteUseCase
npm run test:coverage    # threshold global: 80% lines

# Lint
npm run lint             # eslint-config-next/core-web-vitals + typescript
```

> El lint puede ralentizarse o agotarse si escanea artefactos de build de Capacitor. `eslint.config.mjs` ignora `.next/`, `out/` y `build/` pero **no `android/` ni `ios/`**. Si el comando se cuelga, verifica que no esté leyendo `android/app/build/`.

## Arquitectura clave

| Directorio | Propósito |
|------------|-----------|
| `src/app` | App Router de Next.js. Entrada: `src/app/page.tsx`. Dashboard bajo `src/app/dashboard/`. |
| `src/app/api` | Route Handlers de Next.js. **No compatibles con build estático de Capacitor** (ver sección mobile). |
| `src/middleware.ts` | Refresca sesión de Supabase en cada request. También se retira en build estático de Capacitor. |
| `src/core/domain` | Entidades (`Route.ts`, `GPSTrack.ts`, `Record.ts`, `User.ts`). |
| `src/core/application` | Casos de uso (`CreateRouteUseCase.ts`, `SyncOfflineRecordsUseCase.ts`, etc.). |
| `src/core/infrastructure` | Repositorios y clientes Supabase (`supabase/client.ts`, `supabase/server.ts`). |
| `src/services` | Lógica deGPS, sync, IndexedDB, GoPro, etc. |
| `src/lib` | Utilidades puras y helpers de dominio (muchos con tests). |
| `src/hooks` | Hooks de React, especialmente `useGPSRecorder/` y `useRouteCreator.ts`. |
| `src/components` | Componentes React; los de mapa se cargan con `ssr: false` para evitar `window is not defined`. |

### Cliente Supabase

- Navegador: `src/core/infrastructure/supabase/client.ts` — usa `createBrowserClient` con lock no-op para evitar AbortError por Strict Mode.
- Servidor: `src/core/infrastructure/supabase/server.ts` — usa `createServerClient` con cookies de Next.js.

## Mobile / Capacitor — gotchas importantes

Hay dos modos de build. Lee `capacitor.config.ts` y `next.config.ts` antes de tocar algo.

### Modo offline empaquetado (estático, recomendado para APK)

```bash
npm run cap:sync         # CAPACITOR_STATIC=1 + next build --webpack (export estático) + cap sync android
npm run cap:open         # abre Android Studio
npm run android:apk      # cap:sync + assemble debug
```

- `scripts/cap-sync-android.mjs` hace un `next build` con `CAPACITOR_STATIC=1`.
- Durante el build **mueve de lugar** `src/app/api/` y `src/middleware.ts` porque Next.js `output: 'export'` no admite API routes ni middleware.
- Si el script se interrumpe, revisa restos:
  - `src/middleware.cap-bak.ts`
  - `src/_cap_tmp_api_bak/`
  - `src/app/api.cap-bak/` (nombre legacy)
- `capacitor.config.ts` usa `webDir: 'out'` cuando `CAPACITOR_STATIC=1`.

### Modo remoto

```bash
# Asegúrate de tener CAPACITOR_SERVER_URL o CAPACITOR_DEV_URL en .env.local
npm run cap:sync:remote
```

- Aquí NO se hace build estático; el WebView apunta a la URL remota.
- `capacitor.config.ts` usa `webDir: 'www'` y opcionalmente `server.url`.

### iOS

```bash
npm run cap:sync:ios
npm run cap:sync:ios:remote
npm run cap:open:ios
```

### Build Windows

`build-apk.bat` tiene rutas absolutas del equipo local (`C:\Users\jeam\...`). No lo uses en otro entorno sin editar.

## Base de datos / Supabase

- **Fuente canónica del esquema**: `supabase/migrations/*.sql` en orden numérico (`001_…`, `002_…`, etc.).
- `supabase/config.toml` configura CLI local: `project_id = "app_bike"`, puertos `54321` (API), `54322` (DB), `54323` (Studio).
- Aplicar schema:
  ```bash
  supabase db push
  ```
- **Cuidado**: `SUPABASE_SETUP_GUIDE.md` y `QUICK_START.md` mencionan `supabase/schema-routes.sql`, pero **ese archivo no existe**. Es documentación legacy. Usa las migraciones.

## Variables de entorno

Presentes en `.env.local` (no versionado):

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
CAPACITOR_SERVER_URL=            # modo remoto de Capacitor
YOUTUBE_DATA_API_KEY=
NEXT_PUBLIC_GUIDE_LLM_MODEL=
NEXT_PUBLIC_GUIDE_LLM_FALLBACK_MODEL=
NEXT_PUBLIC_GUIDE_DATA_SOURCE=   # ej. mcp
NEXT_PUBLIC_LOCAL_COACH_MODEL=
NEXT_PUBLIC_REPLAY_SERVICE_URL=
NEXT_PUBLIC_BOOTSTRAP_SKIP_LLM=  # 1 para saltar carga bloqueante de WebLLM en arranque
NEXT_PUBLIC_CSP_CONNECT_EXTRA=   # orígenes extra para CSP de producción, separados por espacio
```

## Seguridad / CSP

- En producción `next.config.ts` inyecta headers estrictos vía `buildProductionContentSecurityPolicy()`.
- Si agregas un nuevo origen de API/CDN, actualiza `src/lib/buildContentSecurityPolicy.ts` o usa `NEXT_PUBLIC_CSP_CONNECT_EXTRA`.

## Servicio de replay 3D

- Código en `replay-service/` (FastAPI + Python).
- Variables requeridas: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`.
- Endpoints de admin de la app bajo `src/app/api/admin/`, scripts de reindexado en `scripts/coach-rag-reindex.mjs` y `scripts/coach-knowledge-upsert.mjs`.

## Tests y verificación

- Configuración: `jest.config.ts` con `testEnvironment: 'jsdom'` y `@/` mapeado a `src/`.
- Setup: `jest.setup.ts` importa `@testing-library/jest-dom`.
- Ejecutar un test aislado: `npm test -- routeName`.
- La cobertura excluye `src/core/infrastructure/supabase/**`.

## Índice de archivos que suelen importar

| Qué buscas | Dónde mirar |
|------------|-------------|
| Bootstrap offline + IndexedDB | `src/lib/runtimeBootstrap.ts` |
| Service worker | `src/app/sw.ts` |
| Middleware de auth | `src/middleware.ts` |
| Creación/procesamiento de rutas | `src/core/application/CreateRouteUseCase.ts` |
| Grabación GPS | `src/hooks/useGPSRecorder/`, `src/services/GPSTrackingService.ts` |
| Config de mapas/estilos | `src/components/routes/hybridMapStyle.ts`, `public/map-styles/` |
| GoPro | `src/services/gopro/` |
| Squad offline/QR | `src/lib/squad/` |
| Mensajes i18n | `src/messages/` (es.ts / en.ts) |

## Notas para no romper nada

- No ejecutes `npx cap sync android` directamente si quieres el modo estático; usa `npm run cap:sync`.
- No asumas que `src/app/api` existe después de un `cap:sync` interrumpido; revisa backups.
- No commitees `.env.local` ni `*.tsbuildinfo`.
- Los comentarios y docs del repo están en español; el código mezcla español/inglés. Mantén la convención existente.
