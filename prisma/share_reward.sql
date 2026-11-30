-- Apply once to CourseNotes before deploying the share reward.
BEGIN;

CREATE TABLE IF NOT EXISTS public.status_share_rewards (
  browser_key text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
ALTER TABLE public.status_share_rewards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.status_share_rewards FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.status_share_rewards TO service_role;

CREATE OR REPLACE FUNCTION public.download_access(
  p_session_id text, p_browser_key text, p_claim boolean DEFAULT false
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  downloads integer;
  reward_end timestamptz;
BEGIN
  SELECT count(*) INTO downloads FROM (
    SELECT 1 FROM public.verified_downloads WHERE session_id = p_session_id LIMIT 5
  ) AS qualifying;

  IF downloads < 5 AND p_browser_key IS NOT NULL THEN
    IF p_claim THEN
      -- The primary key serializes concurrent inserts and renewals for this browser.
      INSERT INTO public.status_share_rewards AS existing (browser_key, expires_at)
      VALUES (p_browser_key, now() + interval '24 hours')
      ON CONFLICT (browser_key) DO UPDATE
      SET expires_at = CASE WHEN existing.expires_at > now() THEN existing.expires_at
                            ELSE excluded.expires_at END
      RETURNING expires_at INTO reward_end;
    ELSE
      SELECT expires_at INTO reward_end FROM public.status_share_rewards
      WHERE browser_key = p_browser_key AND expires_at > now();
    END IF;
  END IF;

  RETURN jsonb_build_object('permanent', downloads >= 5, 'expiresAt', reward_end, 'checkedAt', now());
END;
$$;

REVOKE ALL ON FUNCTION public.download_access(text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.download_access(text, text, boolean) TO service_role;
COMMIT;
