-- Reviewed issuer evidence. Apply explicitly to an isolated development database.
begin;

insert into public.company_dividends
  (ticker,event_key,official_announcement_id,kind,status,distribution_type,dps,announced_on,eligible_on,
   paid_on,share_basis_on,period_from,period_through,source_url,observed_on,source_published_on,verification)
values
  ('2222','tadawul-93574','93574','payment','paid','regular',0.3393,'2026-03-10','2026-03-16','2026-03-31',
   '2026-03-10','2025-10-01','2025-12-31',
   'https://www.saudiexchange.sa/wps/portal/saudiexchange/newsandreports/issuer-news/issuer-announcements/issuer-announcements-details/?anCat=1&anId=93574&cs=2222&locale=en','2026-12-11','2026-03-10','verified'),
  ('2222','tadawul-95108','95108','payment','paid','regular',0.3393,'2026-05-10','2026-06-01','2026-06-09',
   '2026-05-10','2026-01-01','2026-03-31',
   'https://www.saudiexchange.sa/wps/portal/saudiexchange/newsandreports/issuer-news/issuer-announcements/issuer-announcements-details/?anCat=1&anId=95108&cs=2222&locale=en','2026-12-11','2026-05-10','verified'),
  ('2222','tadawul-97213','97213','payment','paid','regular',0.3393,'2026-08-03','2026-08-19','2026-08-27',
   '2026-08-03','2026-04-01','2026-06-30',
   'https://www.saudiexchange.sa/wps/portal/saudiexchange/newsandreports/issuer-news/issuer-announcements/issuer-announcements-details?anCat=1&anId=97213&locale=en','2026-12-11','2026-08-04','verified'),
  ('2222','aramco-base-2026-q3','aramco-base-2026-q3','payment','paid','regular',0.3393,'2026-11-02','2026-11-16','2026-11-25',
   '2026-11-02','2026-07-01','2026-09-30',
   'https://www.aramco.com/en/news-media/news/2026/aramco-announces-third-quarter-2026-results','2026-12-11','2026-11-03','verified')
on conflict do nothing;

insert into public.company_financial_coverage
  (ticker,kind,period_from,period_through,source_url,observed_on,verification)
values
  ('2222','payments','2025-12-11','2026-12-11',
   'https://www.aramco.com/en/investors/shareholder-information/dividends-schedule','2026-12-11','verified')
on conflict do nothing;

commit;
