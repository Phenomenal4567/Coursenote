-- Apply before deploying CourseNotes. Re-running preserves rewards from this flow.
BEGIN;
CREATE TABLE IF NOT EXISTS public.status_share_rewards (
  browser_key text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
ALTER TABLE public.status_share_rewards
  ADD COLUMN IF NOT EXISTS copied_at timestamptz,
  ADD COLUMN IF NOT EXISTS returned_at timestamptz;
ALTER TABLE public.status_share_rewards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.status_share_rewards FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.status_share_rewards TO service_role;

DROP FUNCTION IF EXISTS public.download_access(text, text, boolean);
CREATE OR REPLACE FUNCTION public.status_share_access(p_browser_key text, p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  reward public.status_share_rewards%ROWTYPE;
  step text := 'copy';
  reward_end timestamptz;
BEGIN
  IF p_action = 'copied' THEN
    -- Legacy grants have no copy timestamp. Start them from the same state as a new browser.
    INSERT INTO public.status_share_rewards AS r (browser_key, expires_at, copied_at)
    VALUES (p_browser_key, '-infinity', now())
    ON CONFLICT (browser_key) DO UPDATE
      SET expires_at = '-infinity', copied_at = now(), returned_at = NULL
      WHERE r.copied_at IS NULL OR r.expires_at <= now();
  ELSIF p_action = 'returned' THEN
    UPDATE public.status_share_rewards SET returned_at = now()
    WHERE browser_key = p_browser_key AND copied_at >= expires_at
      AND copied_at > now() - interval '24 hours';
  ELSIF p_action = 'claim' THEN
    -- Updating the same row serializes repeated and concurrent claims.
    UPDATE public.status_share_rewards SET expires_at = now() + interval '24 hours'
    WHERE browser_key = p_browser_key AND copied_at >= expires_at
      AND returned_at >= copied_at AND copied_at > now() - interval '24 hours';
  ELSIF p_action IS DISTINCT FROM 'status' THEN
    RAISE EXCEPTION 'Unknown share action';
  END IF;

  SELECT * INTO reward FROM public.status_share_rewards WHERE browser_key = p_browser_key;
  IF reward.copied_at IS NOT NULL THEN
    IF reward.expires_at > now() THEN
      reward_end := reward.expires_at;
    ELSIF reward.copied_at >= reward.expires_at AND reward.copied_at > now() - interval '24 hours' THEN
      step := CASE WHEN reward.returned_at >= reward.copied_at THEN 'confirm' ELSE 'leave' END;
    END IF;
  END IF;
  RETURN jsonb_build_object('expiresAt', reward_end, 'checkedAt', now(), 'step', step);
END;
$$;

REVOKE ALL ON FUNCTION public.status_share_access(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.status_share_access(text, text) TO service_role;
COMMIT;
