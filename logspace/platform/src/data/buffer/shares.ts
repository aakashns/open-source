import { Clock, Effect } from 'effect'
import type { SqlClient } from 'effect/sql'

export function platform(service: string) {
  return service === 'substack-article' ? 'substack' : service
}

// Reserve before starting any network writes. Two tabs (even targeting different
// accounts) cannot both claim a platform. The composer can still select several
// accounts together in its original batch.
export const reserveShares = Effect.fn('reserveShares')(function* (
  sql: SqlClient.SqlClient,
  postId: string,
  channels: readonly { id: string; service: string; name: string; skipped?: string | undefined }[],
) {
  let started = yield* Clock.currentTimeMillis
  return yield* Effect.gen(function* () {
    let existing = yield* sql<{ service: string; channel_id: string }>`
      select service, channel_id from buffer_shares where post_id = ${postId} and retryable = 0`
    let available = channels.filter(
      ({ service, id }) =>
        !existing.some(
          (row) => row.channel_id === id || platform(row.service) === platform(service),
        ),
    )
    if (!available.length) return
    let rows = available.map(({ id, service, name, skipped }) => ({
      post_id: postId,
      channel_id: id,
      service,
      name,
      started_at: started,
      result: skipped ?? null,
      retryable: skipped ? 1 : 0,
    }))
    yield* sql`insert or replace into buffer_shares ${sql.insert(rows)}`
    return { started, ids: new Set(available.map((channel) => channel.id)) }
  }).pipe(sql.withTransaction, Effect.orDie)
})
