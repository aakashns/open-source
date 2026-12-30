-- Only a definite failure may be retried. Old article failures before publishing
-- had no prefix, while a lost publish response was always marked unknown.
alter table buffer_shares add column retryable integer not null default 0;
update buffer_shares set retryable = 1
where external_link is null and pending_id is null and (
  result like 'Skipped. %' or
  (result like 'Failed. %' and result != 'Failed. Needs approval in Buffer.') or
  (service = 'substack-article' and result != 'Published' and result not like 'Delivery unknown.%')
);
