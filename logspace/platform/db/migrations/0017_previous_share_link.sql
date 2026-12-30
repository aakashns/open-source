-- Keep the last confirmed URL visible until a repost supplies its own link.
alter table buffer_shares add column previous_link text;
