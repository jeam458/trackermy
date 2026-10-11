-- Sesiones de bajada en grupo (Squad Mode): evento temporal por rodada, no equipo permanente.
-- Los equipos/clubes recurrentes (squads permanentes) pueden enlazarse en una migración futura
-- con squad_sessions.squad_id → squads(id).

-- ============================================
-- 1. Tablas
-- ============================================
CREATE TABLE IF NOT EXISTS public.squad_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL,
    host_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    route_id UUID REFERENCES public.routes(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'lobby'
        CHECK (status IN ('lobby', 'armed', 'recording', 'finished', 'expired')),
    t0_epoch_ms BIGINT,
    armed_at TIMESTAMPTZ,
    recording_started_at TIMESTAMPTZ,
    finished_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT squad_sessions_code_format CHECK (code ~ '^[A-Z2-9]{6}$')
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_squad_sessions_code_active
    ON public.squad_sessions (code)
    WHERE status IN ('lobby', 'armed', 'recording');
CREATE INDEX IF NOT EXISTS idx_squad_sessions_host ON public.squad_sessions (host_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_squad_sessions_expires ON public.squad_sessions (expires_at)
    WHERE status NOT IN ('finished', 'expired');
CREATE TABLE IF NOT EXISTS public.squad_session_members (
    session_id UUID NOT NULL REFERENCES public.squad_sessions(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('host', 'member')),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    left_at TIMESTAMPTZ,
    attempt_id UUID REFERENCES public.route_attempts(id) ON DELETE SET NULL,
    PRIMARY KEY (session_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_squad_session_members_user
    ON public.squad_session_members (user_id, joined_at DESC);
ALTER TABLE public.route_attempts
    ADD COLUMN IF NOT EXISTS squad_session_id UUID REFERENCES public.squad_sessions(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_route_attempts_squad_session
    ON public.route_attempts (squad_session_id)
    WHERE squad_session_id IS NOT NULL;
-- ============================================
-- 2. Utilidades (código de sala)
-- ============================================
CREATE OR REPLACE FUNCTION public.generate_squad_session_code()
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
    chars TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    out TEXT := '';
    i INT;
    tries INT := 0;
BEGIN
    LOOP
        out := '';
        FOR i IN 1..6 LOOP
            out := out || substr(chars, 1 + floor(random() * length(chars))::int, 1);
        END LOOP;
        EXIT WHEN NOT EXISTS (
            SELECT 1 FROM public.squad_sessions s
            WHERE s.code = out AND s.status IN ('lobby', 'armed', 'recording')
        );
        tries := tries + 1;
        IF tries > 40 THEN
            RAISE EXCEPTION 'No se pudo generar código de sesión único';
        END IF;
    END LOOP;
    RETURN out;
END;
$$;
-- ============================================
-- 3. RPC: crear / unirse / estado / intento
-- ============================================
CREATE OR REPLACE FUNCTION public.create_squad_session(p_route_id UUID DEFAULT NULL)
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

    INSERT INTO public.squad_sessions (code, host_user_id, route_id)
    VALUES (public.generate_squad_session_code(), uid, p_route_id)
    RETURNING * INTO row;

    INSERT INTO public.squad_session_members (session_id, user_id, role)
    VALUES (row.id, uid, 'host')
    ON CONFLICT DO NOTHING;

    RETURN row;
END;
$$;
CREATE OR REPLACE FUNCTION public.join_squad_session(p_code TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    uid UUID := auth.uid();
    norm TEXT := upper(trim(p_code));
    sid UUID;
    st TEXT;
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;
    IF norm !~ '^[A-Z2-9]{6}$' THEN
        RAISE EXCEPTION 'Código inválido';
    END IF;

    SELECT id, status INTO sid, st
    FROM public.squad_sessions
    WHERE code = norm
      AND expires_at > NOW()
    ORDER BY created_at DESC
    LIMIT 1;

    IF sid IS NULL THEN
        RAISE EXCEPTION 'Sesión no encontrada o expirada';
    END IF;
    IF st NOT IN ('lobby', 'armed', 'recording') THEN
        RAISE EXCEPTION 'La sesión ya finalizó';
    END IF;

    INSERT INTO public.squad_session_members (session_id, user_id, role)
    VALUES (sid, uid, CASE WHEN EXISTS (
        SELECT 1 FROM public.squad_sessions s WHERE s.id = sid AND s.host_user_id = uid
    ) THEN 'host' ELSE 'member' END)
    ON CONFLICT (session_id, user_id) DO UPDATE SET left_at = NULL;

    RETURN sid;
END;
$$;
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
    IF p_status NOT IN ('lobby', 'armed', 'recording', 'finished', 'expired') THEN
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
        finished_at = CASE
            WHEN p_status IN ('finished', 'expired') AND finished_at IS NULL THEN NOW()
            ELSE finished_at
        END
    WHERE id = p_session_id
    RETURNING * INTO row;

    RETURN row;
END;
$$;
CREATE OR REPLACE FUNCTION public.link_squad_member_attempt(
    p_session_id UUID,
    p_attempt_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    uid UUID := auth.uid();
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.squad_session_members m
        WHERE m.session_id = p_session_id AND m.user_id = uid
    ) THEN
        RAISE EXCEPTION 'No perteneces a esta sesión';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.route_attempts a
        WHERE a.id = p_attempt_id AND a.user_id = uid
    ) THEN
        RAISE EXCEPTION 'Intento inválido';
    END IF;

    UPDATE public.squad_session_members
    SET attempt_id = p_attempt_id
    WHERE session_id = p_session_id AND user_id = uid;

    UPDATE public.route_attempts
    SET squad_session_id = p_session_id
    WHERE id = p_attempt_id AND user_id = uid;
END;
$$;
-- ============================================
-- 4. RLS
-- ============================================
ALTER TABLE public.squad_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squad_session_members ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "squad_sessions select members" ON public.squad_sessions;
CREATE POLICY "squad_sessions select members"
ON public.squad_sessions FOR SELECT
USING (
    EXISTS (
        SELECT 1 FROM public.squad_session_members m
        WHERE m.session_id = id AND m.user_id = auth.uid()
    )
);
DROP POLICY IF EXISTS "squad_session_members select same session" ON public.squad_session_members;
CREATE POLICY "squad_session_members select same session"
ON public.squad_session_members FOR SELECT
USING (
    EXISTS (
        SELECT 1 FROM public.squad_session_members m
        WHERE m.session_id = squad_session_members.session_id AND m.user_id = auth.uid()
    )
);
DROP POLICY IF EXISTS "squad_sessions update host" ON public.squad_sessions;
CREATE POLICY "squad_sessions update host"
ON public.squad_sessions FOR UPDATE
USING (host_user_id = auth.uid())
WITH CHECK (host_user_id = auth.uid());
GRANT EXECUTE ON FUNCTION public.create_squad_session(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_squad_session(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_squad_session_status(UUID, TEXT, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.link_squad_member_attempt(UUID, UUID) TO authenticated;
COMMENT ON TABLE public.squad_sessions IS
    'Evento temporal de bajada en grupo (una rodada). No confundir con equipos permanentes futuros.';
COMMENT ON COLUMN public.route_attempts.squad_session_id IS
    'Si el intento formó parte de una sesión grupal, enlace para replay y estadísticas agregadas.';
-- Realtime (lobby): habilitar si el proyecto usa supabase_realtime
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.squad_sessions;
        ALTER PUBLICATION supabase_realtime ADD TABLE public.squad_session_members;
    END IF;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
