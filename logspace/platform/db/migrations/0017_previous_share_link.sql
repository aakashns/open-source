-- Keep the last confirmed URL visible until a repost supplies its own link.
alter table buffer_shares add column previous_link text;
-- A provider can confirm delivery without returning a URL.
alter table buffer_shares add column previously_published integer not null default 0;
