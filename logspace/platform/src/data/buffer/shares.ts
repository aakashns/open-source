import { Clock, Effect } from 'effect'
import type { SqlClient } from 'effect/sql'
import type { SavedSiteConfig } from '../site/site.ts'

export function platform(service: string) {
  return service === 'substack-article' ? 'substack' : service
}

export interface RepostConfirmation {
  config: SavedSiteConfig
  previous: number | null
}

// Only one tab can act on the same confirmation, even across different accounts.
// Reopening the menu confirms the next attempt, including after a failed send.
// The composer can still select multiple accounts in its original batch.
export const reserveShares = Effect.fn('reserveShares')(function* (
  sql: SqlClient.SqlClient,
  postId: string,
  channels: readonly { id: string; service: string; name: string; skipped?: string | undefined }[],
  previous: number | null = null,
) {
  let now = yield* Clock.currentTimeMillis
  return yield* Effect.gen(function* () {
    let existing = yield* sql<{ service: string; started_at: number }>`
      select service, started_at from buffer_shares where post_id = ${postId} order by started_at desc`
    let available = channels.filter(({ service }) => {
      let latest = existing.find((row) => platform(row.service) === platform(service))
      return (latest?.started_at ?? null) === previous
    })
    if (!available.length) return
    let started = Math.max(now, (previous ?? -1) + 1)
    let rows = available.map(({ id, service, name, skipped }) => ({
      post_id: postId,
      channel_id: id,
      service,
      name,
      started_at: started,
      result: skipped ?? null,
    }))
    yield* sql`insert into buffer_shares ${sql.insert(rows)}
      on conflict(post_id, channel_id) do update set
        name=excluded.name, service=excluded.service, started_at=excluded.started_at,
        previously_published=case when result='Published' then 1 else previously_published end,
        previous_link=coalesce(external_link, previous_link), external_link=null,
        result=excluded.result, pending_id=null, checked_at=null`
    return { started, ids: new Set(available.map((channel) => channel.id)) }
  }).pipe(sql.withTransaction, Effect.orDie)
})
