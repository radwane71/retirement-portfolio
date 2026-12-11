begin;

alter table public.portfolio_audit_evidence
  add column opening_investment_value numeric
    check (opening_investment_value >= 0 and opening_investment_value < 'Infinity'::numeric),
  add constraint opening_zero_positions_value
    check (not opening_positions_zero or opening_investment_value is null or opening_investment_value = 0);

comment on column public.portfolio_audit_evidence.opening_investment_value is
  'Market value before any movements on the from date, excluding opening_cash. Null means unknown unless opening_positions_zero.';
comment on column public.portfolio_audit_evidence.opening_cash is
  'Cash immediately before any movements dated from. Cash movements before from are included in the snapshot.';

commit;
