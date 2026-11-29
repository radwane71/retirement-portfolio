-- مصدر واحد لخطة السهم: مهمة نشطة واحدة لكل مالك+رمز.
-- قبل فرض القيد نحتفظ بالأحدث، ونغلق النسخ الأقدم دون حذفها لتبقى في سجل التدقيق.
BEGIN;

WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY user_id, upper(trim(ticker))
           ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
         ) AS rn
  FROM public.portfolio_tasks
  WHERE status = 'active' AND ticker IS NOT NULL AND trim(ticker) <> ''
)
UPDATE public.portfolio_tasks AS t
SET status = 'cancelled',
    closed_at = COALESCE(t.closed_at, now()),
    updated_at = now(),
    notes = concat_ws(E'\n', nullif(t.notes, ''), 'أُغلقت تلقائياً: مهمة نشطة أحدث للرمز نفسه (2026-11-29).')
FROM ranked r
WHERE t.id = r.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS portfolio_tasks_one_active_per_ticker
  ON public.portfolio_tasks (user_id, upper(trim(ticker)))
  WHERE status = 'active' AND ticker IS NOT NULL AND trim(ticker) <> '';

COMMIT;
