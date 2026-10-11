-- Pausas manuales y tiempo pausado en intentos (ciclocomputador).

ALTER TABLE public.route_attempts
  ADD COLUMN IF NOT EXISTS recording_pauses_json JSONB,
  ADD COLUMN IF NOT EXISTS paused_time_seconds DECIMAL;

COMMENT ON COLUMN public.route_attempts.recording_pauses_json IS
  'Intervalos {startedAtMs, endedAtMs} de pausas manuales durante la grabación.';
COMMENT ON COLUMN public.route_attempts.paused_time_seconds IS
  'Segundos totales en pausa manual (excluidos del tiempo oficial de carrera).';
