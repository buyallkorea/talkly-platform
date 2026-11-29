-- TALKLY: overdue lesson monitoring. Does NOT close classes or change attendance.
-- Notifications are one per class per admin; the existing notifications RLS
-- policy restricts reading to the addressed admin.
CREATE UNIQUE INDEX IF NOT EXISTS notifications_overdue_class_once_idx
ON public.notifications(user_id, type, related_url)
WHERE type = 'class' AND title = '수업 종료 확인 필요';

CREATE OR REPLACE FUNCTION public.notify_overdue_class_sessions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE new_alerts integer := 0;
BEGIN
  INSERT INTO public.notifications(user_id,type,title,message,related_url)
  SELECT
    p.id,
    'class',
    '수업 종료 확인 필요',
    pg_catalog.format(
      '%s 수업 #%s: 예정 종료시간(%s) 이후 30분이 지났지만 아직 진행 중입니다. 실제 수업 진행 여부를 확인하세요.',
      CASE WHEN s.is_test THEN '테스트' ELSE '정규' END,
      s.id,
      pg_catalog.to_char(s.scheduled_end AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD HH24:MI')
    ),
    '/admin/overdue-classes?sessionId=' || s.id::text
  FROM public.class_sessions AS s
  CROSS JOIN public.profiles AS p
  WHERE p.role = 'admin'
    AND s.status = 'in_progress'
    AND s.started_at IS NOT NULL
    AND s.ended_at IS NULL
    AND s.scheduled_end <= pg_catalog.now() - interval '30 minutes'
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS new_alerts = ROW_COUNT;

  -- When an administrator resolves the session, keep the audit notification
  -- but stop counting it as an unread active incident.
  UPDATE public.notifications AS n
  SET is_read = true, read_at = COALESCE(n.read_at,pg_catalog.now())
  WHERE n.type='class'
    AND n.title='수업 종료 확인 필요'
    AND n.is_read = false
    AND NOT EXISTS (
      SELECT 1 FROM public.class_sessions AS s
      WHERE n.related_url='/admin/overdue-classes?sessionId=' || s.id::text
        AND s.status='in_progress'
        AND s.started_at IS NOT NULL
        AND s.ended_at IS NULL
        AND s.scheduled_end <= pg_catalog.now() - interval '30 minutes'
    );

  RETURN new_alerts;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_overdue_class_sessions() FROM PUBLIC, anon, authenticated;

-- Supabase pg_cron runs this even when no administrator has the website open.
-- Keep its schedule separate from the existing expired-*scheduled* session job.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job
                 WHERE jobname='talkly-notify-overdue-class-sessions') THEN
    PERFORM cron.schedule(
      'talkly-notify-overdue-class-sessions',
      '*/5 * * * *',
      'SELECT public.notify_overdue_class_sessions();'
    );
  END IF;
END;
$$;
