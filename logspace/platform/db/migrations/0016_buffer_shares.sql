-- Only confirmed external links are public. A missing result means the background request hasn't finished.
create table buffer_shares (
  post_id text not null references posts(id) on delete cascade,
  channel_id text not null,
  service text not null,
  name text not null,
  started_at integer not null,
  result text,
  external_link text,
  primary key (post_id, channel_id)
);
