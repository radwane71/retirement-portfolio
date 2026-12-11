-- Source-confirmed individual events. This does not assert complete coverage.
begin;
insert into public.company_dividends
  (ticker,event_key,official_announcement_id,kind,status,distribution_type,dps,announced_on,eligible_on,
   paid_on,share_basis_on,period_from,period_through,source_url,observed_on,source_published_on,verification)
values
  ('2310','tadawul-91741','91741','payment','paid','regular',0.50,'2025-11-26','2025-12-01',
   '2025-12-15','2025-11-26','2025-07-01','2025-12-31',
   'https://www.saudiexchange.sa/wps/portal/saudiexchange/newsandreports/issuer-news/issuer-announcements/issuer-announcements-details/?anCat=1&anId=91741&cs=2310&locale=en',
   '2026-12-11','2025-11-26','verified'),
  ('1150','alinma-2026-q3','alinma-2026-q3','payment','announced','regular',0.25,'2026-10-21','2026-11-04',
   '2026-11-18','2026-10-21','2026-07-01','2026-09-30',
   'https://www.alinma.com/en/About-the-Bank/The-Bank/News/2026/10/Dividend-Distribution-for-Q3-2026',
   '2026-12-11',null,'verified')
on conflict do nothing;

-- One bonus share per 12 old shares. Employee shares do not change the per-share adjustment ratio.
insert into public.company_actions
  (ticker,event_key,action_type,effective_date,old_shares,new_shares,source_url,observed_on,verification)
values
  ('1010','tadawul-9325-bonus','bonus','2026-04-06',3,4,
   'https://www.saudiexchange.sa/wps/portal/saudiexchange/newsandreports/issuer-news/news-detail-wcm/?locale=en&newsId=9325',
   '2026-12-11','verified'),
  ('1150','alinma-2026-bonus','bonus','2026-04-22',5,6,
   'https://www.saudiexchange.sa/wps/portal/saudiexchange/newsandreports/issuer-news/news-details/%21ut/p/z0/fYw9D4IwFEX_Cosjea0RZGVCDYkhEsQu5KU0WsHHR6v4823AwcnkDufc3FwQUIIgfOkrWt0Rts4vIqyCOGTrXcSOSZ5ylhXbNCqynLP9Bk6K4ADi_8i96PswiBiE7Miqt4XSYo3Ts60UrZhB_6sz96OWyiDVmmrlaC5JTQs8cGyUXVTaH_U9zgPmSXQxN-ib5PwBJoyH8A%21%21/',
   '2026-12-11','verified'),
  ('4321','tadawul-9602-bonus','bonus','2026-09-28',12,13,
   'https://www.saudiexchange.sa/wps/portal/saudiexchange/newsandreports/issuer-news/news-detail-wcm/?locale=ar&newsId=9602',
   '2026-12-11','verified')
on conflict do nothing;
commit;
