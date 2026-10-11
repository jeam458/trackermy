-- Coach RAG: chunks vectorizados (conocimiento + técnicas + glosario MTB/DH).

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.coach_rag_chunks (
  id TEXT PRIMARY KEY,
  source_kind TEXT NOT NULL CHECK (
    source_kind IN ('knowledge_node', 'technique', 'glossary')
  ),
  source_id TEXT NOT NULL,
  title_es TEXT NOT NULL,
  body_es TEXT NOT NULL,
  tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  coaching_lens TEXT[] NULL,
  embedding vector(1536),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT coach_rag_chunks_source_unique UNIQUE (source_kind, source_id)
);

CREATE INDEX IF NOT EXISTS idx_coach_rag_chunks_active ON public.coach_rag_chunks (is_active)
WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_coach_rag_chunks_tags ON public.coach_rag_chunks USING gin (tags);

CREATE INDEX IF NOT EXISTS idx_coach_rag_chunks_lens ON public.coach_rag_chunks USING gin (coaching_lens);

-- HNSW for cosine similarity (requires non-null embeddings at query time)
CREATE INDEX IF NOT EXISTS idx_coach_rag_chunks_embedding_hnsw
  ON public.coach_rag_chunks
  USING hnsw (embedding vector_cosine_ops)
  WHERE embedding IS NOT NULL AND is_active = true;

ALTER TABLE public.coach_rag_chunks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "coach_rag_chunks_select_auth" ON public.coach_rag_chunks;
CREATE POLICY "coach_rag_chunks_select_auth" ON public.coach_rag_chunks FOR
SELECT TO authenticated USING (is_active = true);

-- Escritura: solo service_role (bypass RLS).

CREATE OR REPLACE FUNCTION public.match_coach_chunks (
  query_embedding vector(1536),
  match_count INT DEFAULT 5,
  filter_tags TEXT[] DEFAULT NULL,
  filter_lens TEXT[] DEFAULT NULL
)
RETURNS TABLE (
  id TEXT,
  source_kind TEXT,
  source_id TEXT,
  title_es TEXT,
  body_es TEXT,
  tags TEXT[],
  coaching_lens TEXT[],
  similarity FLOAT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    c.id,
    c.source_kind,
    c.source_id,
    c.title_es,
    c.body_es,
    c.tags,
    c.coaching_lens,
    (1 - (c.embedding <=> query_embedding))::FLOAT AS similarity
  FROM public.coach_rag_chunks c
  WHERE c.is_active = true
    AND c.embedding IS NOT NULL
    AND (
      filter_tags IS NULL
      OR cardinality(filter_tags) = 0
      OR c.tags && filter_tags
    )
    AND (
      filter_lens IS NULL
      OR cardinality(filter_lens) = 0
      OR c.coaching_lens && filter_lens
    )
  ORDER BY c.embedding <=> query_embedding
  LIMIT GREATEST(1, LEAST(COALESCE(match_count, 5), 12));
$$;

REVOKE ALL ON FUNCTION public.match_coach_chunks (vector, INT, TEXT[], TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.match_coach_chunks (vector, INT, TEXT[], TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.match_coach_chunks (vector, INT, TEXT[], TEXT[]) TO service_role;

-- Seed glosario MTB/DH (embeddings se rellenan vía reindex admin).
INSERT INTO public.coach_rag_chunks (id, source_kind, source_id, title_es, body_es, tags, coaching_lens, is_active)
VALUES
  ('glossary:apex', 'glossary', 'apex', 'Ápice',
   'Punto más interno de la curva. Frená antes; en el ápice soltá y mirá la salida.',
   ARRAY['glossary', 'linea_freno', 'replay_coach', 'attempt_stats'], ARRAY['linea_freno'], true),
  ('glossary:linea', 'glossary', 'linea', 'Línea',
   'Camino que elegís por la curva o tramo. Una buena línea reduce microfrenos y mantiene ritmo.',
   ARRAY['glossary', 'linea_freno', 'replay_coach', 'attempt_stats'], ARRAY['linea_freno'], true),
  ('glossary:trail_braking', 'glossary', 'trail_braking', 'Trail braking',
   'Freno suave a la entrada que se suelta hacia el ápice. Evitá bloquear la rueda delantera.',
   ARRAY['glossary', 'linea_freno', 'replay_coach'], ARRAY['linea_freno'], true),
  ('glossary:mirada', 'glossary', 'mirada', 'Mirada lejos',
   'Donde mirás, ahí va la bici. Levantá la vista al siguiente obstáculo o a la salida de la curva.',
   ARRAY['glossary', 'postura_manos', 'replay_coach', 'attempt_stats'], ARRAY['postura_manos', 'linea_freno'], true),
  ('glossary:ataque', 'glossary', 'ataque', 'Posición de ataque',
   'Cadera atrás, codos afuera, peso activo. Prepará el cuerpo antes del tramo técnico.',
   ARRAY['glossary', 'postura_manos', 'replay_coach'], ARRAY['postura_manos'], true),
  ('glossary:caja', 'glossary', 'caja', 'Caja / cadencia',
   'En subida o plano pedaleable, elegí una cadencia cómoda; no fuerces un plato muerto.',
   ARRAY['glossary', 'ritmo_desnivel', 'replay_coach'], ARRAY['ritmo_desnivel'], true),
  ('glossary:desnivel', 'glossary', 'desnivel', 'Desnivel',
   'La pendiente hace el trabajo en bajada. Vos elegís dónde frenar, no pelear cada metro.',
   ARRAY['glossary', 'ritmo_desnivel', 'attempt_stats', 'replay_coach'], ARRAY['ritmo_desnivel'], true),
  ('glossary:pump', 'glossary', 'pump', 'Pump',
   'Empujar y tirar el cuerpo para generar velocidad sin pedalear en ondulaciones.',
   ARRAY['glossary', 'ritmo_desnivel', 'replay_coach'], ARRAY['ritmo_desnivel'], true),
  ('glossary:berma', 'glossary', 'berma', 'Berma',
   'Curva peraltada. Entrada con mirada alta; usá el apoyo, no cortes el interior seco.',
   ARRAY['glossary', 'linea_freno', 'replay_coach'], ARRAY['linea_freno'], true),
  ('glossary:raizal', 'glossary', 'raizal', 'Raizal / rock garden',
   'Mantén ritmo y línea; no frenes encima de las raíces. Peso atrás, mirada al final del tramo.',
   ARRAY['glossary', 'postura_manos', 'replay_coach'], ARRAY['postura_manos', 'linea_freno'], true),
  ('glossary:hard_brake', 'glossary', 'hard_brake', 'Frenada dura',
   'Pico de freno brusco. Suele indicar duda o mirada corta; preferí un bloque limpio antes.',
   ARRAY['glossary', 'linea_freno', 'attempt_stats', 'replay_coach'], ARRAY['linea_freno'], true),
  ('glossary:off_camber', 'glossary', 'off_camber', 'Off-camber',
   'Terreno inclinado hacia fuera. Línea alta, peso interior, freno suave y temprano.',
   ARRAY['glossary', 'linea_freno', 'postura_manos'], ARRAY['linea_freno', 'postura_manos'], true),
  ('glossary:flat_corner', 'glossary', 'flat_corner', 'Curva plana',
   'Sin peralte: más freno de entrada, mirada a la salida, menos velocidad en el ápice.',
   ARRAY['glossary', 'linea_freno', 'replay_coach'], ARRAY['linea_freno'], true),
  ('glossary:drop', 'glossary', 'drop', 'Drop',
   'Salto o caída. Compromiso temprano, peso centrado, no frenes en el aire.',
   ARRAY['glossary', 'postura_manos', 'replay_coach'], ARRAY['postura_manos'], true),
  ('glossary:gap', 'glossary', 'gap', 'Gap',
   'Salto con hueco. Velocidad comprometida y línea limpia; si dudás, rodá alrededor.',
   ARRAY['glossary', 'ritmo_desnivel', 'postura_manos'], ARRAY['ritmo_desnivel', 'postura_manos'], true),
  ('glossary:switchback', 'glossary', 'switchback', 'Switchback',
   'Cambio de dirección cerrado. Entrada ancha, freno antes, mirada al brazo de salida.',
   ARRAY['glossary', 'linea_freno', 'replay_coach'], ARRAY['linea_freno'], true),
  ('glossary:loose', 'glossary', 'loose', 'Suelto / loose',
   'Superficie inestable. Suavizá inputs; más peso atrás y menos freno delantero.',
   ARRAY['glossary', 'postura_manos', 'linea_freno'], ARRAY['postura_manos', 'linea_freno'], true),
  ('glossary:compress', 'glossary', 'compress', 'Compresión',
   'Fondo de undulación. Absorbé con piernas; no frenes en el punto más bajo.',
   ARRAY['glossary', 'ritmo_desnivel', 'postura_manos'], ARRAY['ritmo_desnivel', 'postura_manos'], true),
  ('glossary:session', 'glossary', 'session', 'Sesión / foco',
   'Un foco técnico por salida. Repetí el mismo tramo y compará en stats o replay.',
   ARRAY['glossary', 'habitos_constancia', 'activity_coach', 'attempt_stats'], ARRAY['habitos_constancia'], true),
  ('glossary:margen', 'glossary', 'margen', 'Margen',
   'Velocidad o línea con reserva. Mejor repetible que un pico aislado.',
   ARRAY['glossary', 'habitos_constancia', 'attempt_stats', 'replay_coach'], ARRAY['habitos_constancia', 'ritmo_desnivel'], true),
  ('glossary:microfreno', 'glossary', 'microfreno', 'Microfreno',
   'Toques cortos de freno por duda. Suele costar ritmo; mirá más lejos y bloqueá freno una vez.',
   ARRAY['glossary', 'linea_freno', 'attempt_stats'], ARRAY['linea_freno'], true),
  ('glossary:weight_shift', 'glossary', 'weight_shift', 'Transferencia de peso',
   'Mover el cuerpo adelante/atrás según pendiente y freno. En bajada, cadera atrás.',
   ARRAY['glossary', 'postura_manos', 'ritmo_desnivel'], ARRAY['postura_manos', 'ritmo_desnivel'], true),
  ('glossary:outside_foot', 'glossary', 'outside_foot', 'Pie exterior',
   'En curva, el pie de afuera carga el pedal y ayuda a agarre y equilibrio.',
   ARRAY['glossary', 'postura_manos', 'linea_freno'], ARRAY['postura_manos'], true),
  ('glossary:commitment', 'glossary', 'commitment', 'Compromiso',
   'Decidir la línea y sostenerla. La duda a mitad de tramo suele generar hard brakes.',
   ARRAY['glossary', 'habitos_constancia', 'linea_freno', 'replay_coach'], ARRAY['habitos_constancia', 'linea_freno'], true),
  ('glossary:dh_flow', 'glossary', 'dh_flow', 'Flow downhill',
   'Encadenar tramos sin pelear el terreno: un freno, una línea, mirada al siguiente.',
   ARRAY['glossary', 'ritmo_desnivel', 'replay_coach', 'attempt_stats'], ARRAY['ritmo_desnivel', 'linea_freno'], true)
ON CONFLICT (id) DO NOTHING;;
