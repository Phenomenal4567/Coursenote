BEGIN;

CREATE TABLE IF NOT EXISTS public.homepage_alert (
  id smallint PRIMARY KEY CHECK (id = 1),
  enabled boolean NOT NULL,
  message text NOT NULL CHECK (char_length(message) <= 500 AND (NOT enabled OR btrim(message) <> ''))
);

ALTER TABLE public.homepage_alert ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.homepage_alert FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.homepage_alert TO anon, authenticated;
GRANT SELECT, UPDATE ON public.homepage_alert TO service_role;

DROP POLICY IF EXISTS "Read enabled homepage alert" ON public.homepage_alert;
CREATE POLICY "Read enabled homepage alert" ON public.homepage_alert
  FOR SELECT TO anon, authenticated USING (enabled);

-- Preserve the existing homepage message on rollout and any admin edits on rerun.
INSERT INTO public.homepage_alert (id, enabled, message)
VALUES (1, true, 'Big thanks to STELLA for letting us use her notes!')
ON CONFLICT (id) DO NOTHING;

COMMIT;
