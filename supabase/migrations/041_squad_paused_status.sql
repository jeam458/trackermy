-- Añadir estado 'paused' a squad_sessions para sincronización grupal de pausa.
ALTER TABLE public.squad_sessions
    DROP CONSTRAINT IF EXISTS squad_sessions_status_check;

ALTER TABLE public.squad_sessions
    ADD CONSTRAINT squad_sessions_status_check
    CHECK (status IN ('lobby', 'armed', 'recording', 'paused', 'finished', 'expired'));

-- Columna para timestamp de pausa (para auto-pause de resagados).
ALTER TABLE public.squad_sessions
    ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ;

-- Actualizar set_squad_session_status para aceptar 'paused'.
CREATE OR REPLACE FUNCTION public.set_squad_session_status(
    p_session_id UUID,
    p_status TEXT,
    p_t0_epoch_ms BIGINT DEFAULT NULL
)
RETURNS public.squad_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    uid UUID := auth.uid();
    row public.squad_sessions;
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    SELECT * INTO row FROM public.squad_sessions WHERE id = p_session_id;
    IF row IS NULL THEN
        RAISE EXCEPTION 'Sesión no encontrada';
    END IF;
    IF row.host_user_id <> uid THEN
        RAISE EXCEPTION 'Solo el anfitrión puede cambiar el estado';
    END IF;
    IF p_status NOT IN ('lobby', 'armed', 'recording', 'paused', 'finished', 'expired') THEN
        RAISE EXCEPTION 'Estado inválido';
    END IF;

    UPDATE public.squad_sessions
    SET
        status = p_status,
        t0_epoch_ms = COALESCE(p_t0_epoch_ms, t0_epoch_ms),
        armed_at = CASE WHEN p_status = 'armed' AND armed_at IS NULL THEN NOW() ELSE armed_at END,
        recording_started_at = CASE
            WHEN p_status = 'recording' AND recording_started_at IS NULL THEN NOW()
            ELSE recording_started_at
        END,
        paused_at = CASE
            WHEN p_status = 'paused' THEN NOW()
            WHEN p_status = 'recording' THEN NULL
            ELSE paused_at
        END,
        finished_at = CASE
            WHEN p_status IN ('finished', 'expired') AND finished_at IS NULL THEN NOW()
            ELSE finished_at
        END
    WHERE id = p_session_id
    RETURNING * INTO row;

    RETURN row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_squad_session_status(UUID, TEXT, BIGINT) TO authenticated;