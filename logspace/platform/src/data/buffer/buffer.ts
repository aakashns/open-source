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
import { bufferApi, BufferFailure } from './api.ts'
import { shareFiles, shareInput, socialLink, unavailable } from './post.ts'

export interface Destination {
  channel: BufferChannel
  reason: string | undefined
}

export interface ShareReceipt {
  service: string
  name: string
  result: string | null
  external_link: string | null
}

export class BufferIntegration extends Context.Service<
  BufferIntegration,
  {
    readonly readable: (settings: BufferSettings) => Effect.Effect<boolean>
    readonly destinations: (
      settings: BufferSettings,
      post: PostRecord,
      siteUrl: string,
    ) => Effect.Effect<Destination[]>
    readonly configure: (key?: string) => Effect.Effect<BufferSettings, BufferFailure>
    readonly share: (record: PostRecord, selected: readonly string[]) => Effect.Effect<void>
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

      // The post has committed. Record the selected destinations before redirecting so even
      // a fast browser sees them. The application scope owns all network work.
      let share = Effect.fn('Buffer.share')(function* (
        record: PostRecord,
        selected: readonly string[],
      ) {
        let { buffer, siteUrl } = yield* site.saved
        if (!buffer || !siteUrl) return
        let channels = buffer.channels.filter((channel) => selected.includes(channel.id))
        if (!channels.length) return
        let started_at = yield* Clock.currentTimeMillis
        let rows = channels.map(({ id, name, service }) => ({
          post_id: record.id,
          channel_id: id,
          service,
          name,
          started_at,
        }))
        yield* sql`insert into buffer_shares ${sql.insert(rows)}`.pipe(Effect.orDie)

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
                let { result, externalLink } = problem
                  ? { result: 'Skipped. ' + problem, externalLink: null }
                  : yield* Cache.get(uploads, channel.organizationId).pipe(
                      Effect.flatMap(({ api, ids }) =>
                        api.publish(shareInput(channel, record, siteUrl, ids)),
                      ),
                      Effect.catchTag('BufferFailure', (error) =>
                        Effect.succeed({
                          result:
                            (error.uncertain ? 'Delivery unknown. ' : 'Failed. ') + error.message,
                          externalLink: null,
                        }),
                      ),
                      Effect.catchCause(() =>
                        Effect.succeed({
                          result: 'Delivery unknown. Check Buffer.',
                          externalLink: null,
                        }),
                      ),
                    )
                yield* sql`update buffer_shares set result = ${result},
                  external_link = ${socialLink(channel.service, externalLink)}
                  where post_id = ${record.id} and channel_id = ${channel.id} and started_at = ${started_at}`.pipe(
                  Effect.orDie,
                )
              }),
            { concurrency: 4, discard: true },
          )
        })
        yield* Effect.forkIn(
          send.pipe(Effect.catchCause(() => Effect.logWarning('Buffer delivery interrupted'))),
          scope,
        )
      })

      let receipts = Effect.fn('Buffer.receipts')(function* (postId: string) {
        let rows = yield* sql<
          ShareReceipt & { started_at: number }
        >`select service, name, result, started_at, external_link
          from buffer_shares where post_id = ${postId} order by rowid`.pipe(Effect.orDie)
        // A server restart can interrupt delivery. An ambiguous mutation must not be replayed.
        let now = yield* Clock.currentTimeMillis
        return rows.map((row) =>
          !row.result && now - row.started_at > 10 * 60 * 1000
            ? { ...row, result: 'Delivery unknown. Check Buffer.' }
            : row,
        )
      })
      return BufferIntegration.of({ configure, share, receipts, readable, destinations })
    }),
  )
}
