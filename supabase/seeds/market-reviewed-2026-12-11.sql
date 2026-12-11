-- Source-confirmed individual events. This does not assert complete coverage.
begin;
insert into public.company_dividends
  (ticker,event_key,official_announcement_id,kind,status,distribution_type,dps,announced_on,eligible_on,
   paid_on,share_basis_on,period_from,period_through,source_url,observed_on,source_published_on,verification)
values
  ('2310','tadawul-91741','91741','payment','paid','regular',0.50,'2025-11-26','2025-12-01',
   '2025-12-15','2025-11-26','2025-07-01','2025-12-31',
   'https://www.saudiexchange.sa/wps/portal/saudiexchange/newsandreports/issuer-news/issuer-announcements/issuer-announcements-details/?anCat=1&anId=91741&cs=2310&locale=en',
   '2026-12-11','2025-11-26','verified')
on conflict do nothing;

-- One bonus share per 12 old shares. Employee shares do not change the per-share adjustment ratio.
insert into public.company_actions
  (ticker,event_key,action_type,effective_date,old_shares,new_shares,source_url,observed_on,verification)
values
  ('4321','tadawul-9602-bonus','bonus','2026-09-28',12,13,
   'https://www.saudiexchange.sa/wps/portal/saudiexchange/newsandreports/issuer-news/news-detail-wcm/?locale=ar&newsId=9602',
   '2026-12-11','verified')
on conflict do nothing;
commit;
