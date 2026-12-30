import { isIP } from 'node:net'
import { Cache, Clock, Context, Effect, Layer } from 'effect'
import { HttpClient } from 'effect/http'
import { SqlClient } from 'effect/sql'

import { MediaStorage, mediaKeys } from '../../lib/media-storage.ts'
import { isPublicAddress } from '../../lib/public-http.ts'
import { Secrets } from '../../lib/secrets.ts'
import { isPostId, type PostRecord } from '../posts/post.ts'
import { PostQueries } from '../posts/queries.ts'
import { SiteConfigQueries } from '../site/queries.ts'
import {
  BUFFER_SECRET_PURPOSE,
  type BufferChannel,
  type BufferSettings,
  unreadableSecretMessage,
} from '../site/site.ts'
import { bufferApi, BufferFailure, completed, type Delivery } from './api.ts'
import { shareFiles, shareInput, socialLink, unavailable } from './post.ts'
import { reserveShares, type RepostConfirmation } from './shares.ts'

export interface Destination {
  channel: BufferChannel
  reason: string | undefined
}

export interface ShareReceipt {
  service: string
  name: string
  result: string | null
  external_link: string | null
  pending: boolean
  previous_link: string | null
  previously_published: number
  started_at: number
}

interface ReceiptRow extends Omit<ShareReceipt, 'pending'> {
  channel_id: string
  pending_id: string | null
  checked_at: number | null
}

// A late video or destination URL can take minutes. Back off across views and restarts.
function checkInterval(age: number) {
  if (age < 10_000) return 2_000
  if (age < 60_000) return 10_000
  if (age < 600_000) return 60_000
  if (age < 3_600_000) return 600_000
  return 86_400_000
}

export class BufferIntegration extends Context.Service<
  BufferIntegration,
  {
    readonly check: (settings: BufferSettings) => Effect.Effect<string[], BufferFailure>
    readonly readable: (settings: BufferSettings) => Effect.Effect<boolean>
    readonly destinations: (
      settings: BufferSettings,
      post: PostRecord,
      siteUrl: string,
    ) => Effect.Effect<Destination[]>
    readonly configure: (key?: string) => Effect.Effect<BufferSettings, BufferFailure>
    readonly share: (
      record: PostRecord,
      selected: readonly string[],
      confirmation?: RepostConfirmation,
    ) => Effect.Effect<number | undefined>
    readonly receipts: (postId: string) => Effect.Effect<readonly ShareReceipt[]>
  }
>()('logspace/BufferIntegration') {
  static readonly layer = Layer.effect(
    BufferIntegration,
    Effect.gen(function* () {
      let sql = yield* SqlClient.SqlClient
      let client = yield* HttpClient.HttpClient
      let secrets = yield* Secrets
      let site = yield* SiteConfigQueries
      let posts = yield* PostQueries
      let storage = yield* MediaStorage
      let scope = yield* Effect.scope

      let open = (saved: BufferSettings) =>
        secrets
          .open(saved.apiKey, BUFFER_SECRET_PURPOSE)
          .pipe(
            Effect.mapError(
              () => new BufferFailure({ message: unreadableSecretMessage('Buffer API key') }),
            ),
          )

      let readable = (settings: BufferSettings) => Effect.isSuccess(open(settings))

      // Check only organizations already selected at setup. Never silently add a new
      // destination to a composer when someone connects another account in Buffer.
      const verify = Effect.fn('Buffer.verify')(function* (settings: BufferSettings) {
        let api = bufferApi(client, yield* open(settings))
        let ids = new Set(settings.channels.map((channel) => channel.organizationId))
        let live = ids.size
          ? yield* api.listChannels(Array.from(ids, (id) => ({ id })))
          : yield* api.discover
        return settings.channels
          .filter((channel) => {
            let current = live.find((item) => item.id === channel.id)
            return (
              !current ||
              current.service !== channel.service ||
              current.name !== channel.name ||
              current.isLocked ||
              current.isDisconnected ||
              channel.isLocked ||
              channel.isDisconnected
            )
          })
          .map((channel) => channel.id)
      })

      // Buffer fetches files from the configured public origin. Catch local development
      // addresses without making a network request while composing.
      let destinations = Effect.fn('Buffer.destinations')(function* (
        settings: BufferSettings,
        post: PostRecord,
        siteUrl: string,
      ) {
        let host = URL.parse(siteUrl)?.hostname.replace(/^\[|\]$/g, '')
        let problem: string | undefined
        let ratio: number | undefined
        if (
          !host ||
          /(^|\.)(localhost|local)$/.test(host) ||
          (isIP(host) && !isPublicAddress(host))
        ) {
          problem = 'Set a public site URL in Branding'
        } else if (!(yield* readable(settings))) {
          problem = 'Replace the key in Integrations'
        } else if (post.type === 'photos' && isPostId(post.id)) {
          let first = yield* posts.imageInfo(post.id, post.photos[0].file)
          if (first) ratio = first.width / first.height
          let files = yield* storage.list(mediaKeys.postFiles(post.id))
          let sizes = new Map(files.map((file) => [file.key, file.size]))
          if (
            post.photos.some(
              ({ file }) => (sizes.get(mediaKeys.postFile(post.id, file)) ?? 0) > 40 * 1024 * 1024,
            )
          )
            problem = 'Images must be at most 40 MB'
          if (
            post.photos.some(
              ({ file }) =>
                /\.gif$/i.test(file) &&
                (sizes.get(mediaKeys.postFile(post.id, file)) ?? 0) > 15 * 1024 * 1024,
            )
          )
            problem = 'GIFs must be at most 15 MB'
        }
        return settings.channels.map((channel) => ({
          channel,
          reason: problem ?? unavailable(channel, post, ratio),
        }))
      })

      // Only a refresh (no key argument) uses the saved credential.
      let configure = Effect.fn('Buffer.configure')(function* (key?: string) {
        let saved = (yield* site.saved).buffer
        if (key === undefined && saved) key = yield* open(saved)
        if (!key || !/^[!-~]+$/.test(key))
          return yield* new BufferFailure({ message: 'Enter a Buffer API key.' })
        let channels = yield* bufferApi(client, key).discover
        let apiKey = yield* secrets.seal(key, BUFFER_SECRET_PURPOSE)
        return { apiKey, channels }
      })

      const recordDelivery = Effect.fn('Buffer.recordDelivery')(function* (
        postId: string,
        channelId: string,
        service: string,
        started: number,
        { result, externalLink, pendingId }: Delivery,
      ) {
        let now = yield* Clock.currentTimeMillis
        yield* sql`update buffer_shares set result = ${result},
                  external_link = ${socialLink(service, externalLink)}, pending_id = ${pendingId}, checked_at = ${now}
                  where post_id = ${postId} and channel_id = ${channelId} and started_at = ${started}`.pipe(
          Effect.orDie,
        )
      })

      // The post has committed. Record the selected destinations before redirecting so even
      // a fast browser sees them. The application scope owns all network work.
      let share = Effect.fn('Buffer.share')(function* (
        record: PostRecord,
        selected: readonly string[],
        confirmation?: RepostConfirmation,
      ) {
        let { buffer, siteUrl } = confirmation?.config ?? (yield* site.saved)
        if (!buffer || !siteUrl) return
        let channels = buffer.channels.filter(
          (channel) =>
            selected.includes(channel.id) &&
            !(record.type === 'markdown' && channel.service === 'substack'),
        )
        if (!channels.length) return
        let reservation = yield* reserveShares(sql, record.id, channels, confirmation?.previous)
        if (!reservation) return
        let { started: started_at, ids } = reservation
        channels = channels.filter((channel) => ids.has(channel.id))

        let send = Effect.gen(function* () {
          let targets = yield* destinations({ ...buffer, channels }, record, siteUrl)
          // A Buffer asset belongs to one organization and can be reused by all its channels.
          let files = shareFiles(record, siteUrl)
          let uploads = yield* Cache.make({
            capacity: channels.length,
            lookup: (organizationId: string) =>
              Effect.gen(function* () {
                let api = bufferApi(client, yield* open(buffer))
                let ids = yield* api.prepare(organizationId, files)
                return { api, ids }
              }),
          })
          yield* Effect.forEach(
            targets,
            ({ channel, reason: problem }) =>
              Effect.gen(function* () {
                let delivery = problem
                  ? completed('Skipped. ' + problem)
                  : yield* Cache.get(uploads, channel.organizationId).pipe(
                      Effect.flatMap(({ api, ids }) =>
                        api.publish(shareInput(channel, record, siteUrl, ids)),
                      ),
                      Effect.catchTag('BufferFailure', (error) =>
                        Effect.succeed(
                          completed(
                            (error.uncertain ? 'Delivery unknown. ' : 'Failed. ') + error.message,
                          ),
                        ),
                      ),
                      Effect.catchCause(() =>
                        Effect.succeed(completed('Delivery unknown. Check Buffer.')),
                      ),
                    )
                yield* recordDelivery(record.id, channel.id, channel.service, started_at, delivery)
              }),
            { concurrency: 4, discard: true },
          )
        })
        yield* Effect.forkIn(
          send.pipe(Effect.catchCause(() => Effect.logWarning('Buffer delivery interrupted'))),
          scope,
        )
        return reservation.started
      })

      // Only poll while someone is looking. Concurrent visitors share one read and the
      // saved ID survives transient errors and restarts. Never repeat createPost.
      let checking = new Set<string>()
      let check = Effect.fn('Buffer.check')(function* (
        postId: string,
        row: ReceiptRow,
        id: string,
        now: number,
      ) {
        let claimed = yield* sql`update buffer_shares set checked_at = ${now}
           where post_id = ${postId} and channel_id = ${row.channel_id} and pending_id = ${id}
             and checked_at = ${row.checked_at} returning channel_id`.pipe(Effect.orDie)
        if (!claimed.length) return
        let saved = (yield* site.saved).buffer
        if (!saved?.channels.some((channel) => channel.id === row.channel_id)) return
        let api = bufferApi(client, yield* open(saved))
        let delivery = yield* api.delivery(id)
        yield* recordDelivery(postId, row.channel_id, row.service, row.started_at, delivery)
      })

      let receipts = Effect.fn('Buffer.receipts')(function* (postId: string) {
        let rows =
          yield* sql<ReceiptRow>`select service, name, result, previous_link, previously_published, started_at, external_link, channel_id, pending_id, checked_at
          from buffer_shares where post_id = ${postId} order by rowid`.pipe(Effect.orDie)
        let now = yield* Clock.currentTimeMillis
        let results: ShareReceipt[] = []
        for (let row of rows) {
          let age = now - row.started_at
          let id = row.pending_id
          let checked = row.checked_at ?? row.started_at
          let due = now - checked >= checkInterval(checked - row.started_at)
          if (id && due && !checking.has(id)) {
            checking.add(id)
            yield* Effect.forkIn(
              check(postId, row, id, now).pipe(
                Effect.catchTag('BufferFailure', () => Effect.void),
                Effect.ensuring(Effect.sync(() => checking.delete(id))),
              ),
              scope,
            )
          }
          let pending =
            (!row.result || !!id) && (age < 600_000 || (!!id && (due || checking.has(id))))
          results.push({
            service: row.service,
            name: row.name,
            external_link: row.external_link,
            pending,
            previous_link: row.previous_link,
            previously_published: row.previously_published,
            started_at: row.started_at,
            result:
              row.result ??
              (pending
                ? null
                : row.service === 'substack-article'
                  ? 'Delivery unknown. Check Substack.'
                  : 'Delivery unknown. Check Buffer.'),
          })
        }
        return results
      })
      return BufferIntegration.of({
        check: verify,
        configure,
        share,
        receipts,
        readable,
        destinations,
      })
    }),
  )
}
