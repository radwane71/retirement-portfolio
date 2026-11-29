-- توحيد خطة السعر: portfolio_tasks هو المصدر الوحيد.
-- ننقل القيم القديمة من stock_targets قبل تصفيرها، من دون تحويلها إلى قرار بيع/شراء.
BEGIN;

-- إكمال المهمة النشطة القائمة فقط حين يكون حقلها فارغاً.
UPDATE public.portfolio_tasks AS pt
SET accumulate_at = COALESCE(pt.accumulate_at, st.entry_price),
    liquidate_above = COALESCE(pt.liquidate_above, st.exit_price),
    updated_at = now(),
    notes = concat_ws(E'\n', nullif(pt.notes, ''), 'رُحّلت خطة السعر القديمة من أهداف الأسهم (2026-11-29).')
FROM public.stock_targets AS st
WHERE pt.user_id = st.user_id
  AND upper(trim(pt.ticker)) = upper(trim(st.ticker))
  AND pt.status = 'active'
  AND (st.entry_price IS NOT NULL OR st.exit_price IS NOT NULL)
  AND (pt.accumulate_at IS NULL OR pt.liquidate_above IS NULL);

-- إذا لم توجد مهمة نشطة ننشئ خطة محايدة (hold)؛ لا ننشئ أمر تصفية أو تجميع.
INSERT INTO public.portfolio_tasks (
  user_id, type, ticker, name, status, notes,
  accumulate_at, liquidate_above, auto_generated, created_at, updated_at
)
SELECT st.user_id, 'hold', upper(trim(st.ticker)), COALESCE(h.name, upper(trim(st.ticker))), 'active',
       'خطة سعر مرحّلة من أهداف الأسهم؛ محايدة حتى يراجعها المالك.',
       st.entry_price, st.exit_price, false, now(), now()
FROM public.stock_targets AS st
LEFT JOIN public.holdings AS h
  ON h.user_id = st.user_id AND upper(trim(h.ticker)) = upper(trim(st.ticker))
WHERE (st.entry_price IS NOT NULL OR st.exit_price IS NOT NULL)
  AND st.ticker IS NOT NULL AND trim(st.ticker) <> ''
  AND NOT EXISTS (
    SELECT 1 FROM public.portfolio_tasks pt
    WHERE pt.user_id = st.user_id
      AND upper(trim(pt.ticker)) = upper(trim(st.ticker))
      AND pt.status = 'active'
  );

-- بعد النقل نمسح النسخة الثانية حتى لا يعود أي تقرير قديم لقراءتها.
UPDATE public.stock_targets
SET entry_price = NULL, exit_price = NULL
WHERE entry_price IS NOT NULL OR exit_price IS NOT NULL;

COMMENT ON COLUMN public.stock_targets.entry_price IS 'Deprecated: migrated to portfolio_tasks.accumulate_at on 2026-11-29';
COMMENT ON COLUMN public.stock_targets.exit_price IS 'Deprecated: migrated to portfolio_tasks.liquidate_above on 2026-11-29';
COMMENT ON COLUMN public.holdings.target_weight IS 'Deprecated: stock_targets.target_pct is the only business source';

COMMIT;
