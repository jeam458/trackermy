-- Portada (poster) y mini-preview de vídeo en galería de intentos.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'route_attempt_media'
      AND column_name = 'poster_url'
  ) THEN
    ALTER TABLE public.route_attempt_media ADD COLUMN poster_url TEXT;
    COMMENT ON COLUMN public.route_attempt_media.poster_url IS
      'Imagen de portada del vídeo (WebP/JPEG) para celdas de galería.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'route_attempt_media'
      AND column_name = 'preview_url'
  ) THEN
    ALTER TABLE public.route_attempt_media ADD COLUMN preview_url TEXT;
    COMMENT ON COLUMN public.route_attempt_media.preview_url IS
      'Mini-clip corto (~2 s) muted para preview tipo YouTube; opcional.';
  END IF;
END $$;
