// Unofficial web editor API. Keep the session on Substack hosts, never on image requests.
// Reference: https://github.com/marcomoauro/substack-mcp/tree/main/src/api/substack
import { Clock, Context, Effect, Layer, Schema, Stream } from 'effect'
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http'
import { SqlClient } from 'effect/sql'

import { mediaKeys, MediaStorage } from '../../lib/media-storage.ts'
import { PublicHttpLive } from '../../lib/public-http.ts'
import { Secrets } from '../../lib/secrets.ts'
import { urls } from '../../lib/urls.ts'
import type { PostRecord } from '../posts/post.ts'
import { SiteConfigQueries } from '../site/queries.ts'
import { SubstackSettings } from '../site/site.ts'
import { article } from './article.ts'

export class SubstackFailure extends Schema.TaggedError<SubstackFailure>()('SubstackFailure', {
  message: Schema.String,
}) {}
const fail = (message: string) => new SubstackFailure({ message })
const expired = 'Substack session invalid or expired.'
const purpose = 'substack.session'
const profile = Schema.Struct({
  id: Schema.Int,
  primaryPublication: Schema.optionalKey(Schema.NullOr(Schema.Struct({ id: Schema.Int }))),
  publicationUsers: Schema.Array(
    Schema.Struct({
      role: Schema.String,
      is_primary: Schema.optionalKey(Schema.Boolean),
      publication: Schema.Struct({ id: Schema.Int, subdomain: SubstackSettings.fields.subdomain }),
    }),
  ),
})
const image = Schema.Struct({
  url: Schema.NonEmptyString,
  imageWidth: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  imageHeight: Schema.optionalKey(Schema.NullOr(Schema.Number)),
})
const draft = Schema.Struct({ id: Schema.Int })
const published = Schema.Struct({
  slug: Schema.NonEmptyString,
  is_published: Schema.optionalKey(Schema.Boolean),
})
const maxBytes = 10 * 1024 * 1024

type Article = Extract<PostRecord, { type: 'markdown' }>

export class Substack extends Context.Service<
  Substack,
  {
    readonly configure: (cookie: string) => Effect.Effect<SubstackSettings, SubstackFailure>
    readonly check: (saved: SubstackSettings) => Effect.Effect<void, SubstackFailure>
    readonly share: (record: Article, publication: string) => Effect.Effect<void>
  }
>()('logspace/Substack') {
  static readonly layer = Layer.effect(
    Substack,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient
      const external = yield* HttpClient.HttpClient.pipe(Effect.provide(PublicHttpLive))
      const secrets = yield* Secrets
      const storage = yield* MediaStorage
      const sql = yield* SqlClient.SqlClient
      const site = yield* SiteConfigQueries
      const scope = yield* Effect.scope

      function request<A>(
        cookie: string,
        origin: string,
        path: string,
        schema: Schema.Decoder<A>,
        body?: object,
      ) {
        return Effect.gen(function* () {
          let url = origin + '/api/v1/' + path
          let req = body
            ? HttpClientRequest.post(url).pipe(HttpClientRequest.bodyJsonUnsafe(body))
            : HttpClientRequest.get(url)
          let response = yield* client.execute(
            req.pipe(
              HttpClientRequest.setHeaders({
                cookie: 'substack.sid=' + cookie + '; connect.sid=' + cookie,
                referer: origin + (body ? '/publish/post' : '/'),
              }),
            ),
          )
          if (response.status === 401 || response.status === 403) return yield* fail(expired)
          if (response.status < 200 || response.status >= 300)
            return yield* fail('Substack returned HTTP ' + response.status + '.')
          return yield* Schema.decodeUnknownEffect(schema)(yield* response.json)
        }).pipe(
          Effect.provideService(FetchHttpClient.RequestInit, { redirect: 'manual' }),
          Effect.catchTags({
            SchemaError: () => Effect.fail(fail('Unexpected Substack response.')),
            HttpClientError: () => Effect.fail(fail('Couldn’t reach Substack.')),
          }),
          Effect.timeoutOrElse({
            duration: '15 seconds',
            orElse: () => Effect.fail(fail('Substack timed out.')),
          }),
        )
      }

      const identify = Effect.fn('Substack.identify')(function* (cookie: string) {
        let user = yield* request(cookie, 'https://substack.com', 'user/profile/self', profile)
        let admins = user.publicationUsers.filter((entry) => entry.role === 'admin')
        let primary =
          user.primaryPublication?.id ??
          user.publicationUsers.find((entry) => entry.is_primary)?.publication.id
        let selected =
          primary === undefined && admins.length === 1
            ? admins[0]
            : admins.find((entry) => entry.publication.id === primary)
        if (!selected) return yield* fail('No primary Substack publication with admin access.')
        return {
          authorId: user.id,
          publicationId: selected.publication.id,
          subdomain: selected.publication.subdomain,
        }
      })
      const configure = Effect.fn('Substack.configure')(function* (cookie: string) {
        cookie = cookie.replace(/^(substack|connect)\.sid=/, '')
        if (!/^[!-~]+$/.test(cookie) || /[;,"\\]/.test(cookie))
          return yield* fail('Enter just the Substack session cookie value.')
        let account = yield* identify(cookie)
        return { ...account, session: yield* secrets.seal(cookie, purpose) }
      })
      const open = (saved: SubstackSettings) =>
        secrets.open(saved.session, purpose).pipe(Effect.mapError(() => fail(expired)))
      const check = Effect.fn('Substack.check')(function* (saved: SubstackSettings) {
        let current = yield* identify(yield* open(saved))
        if (
          current.authorId !== saved.authorId ||
          current.publicationId !== saved.publicationId ||
          current.subdomain !== saved.subdomain
        )
          return yield* fail('Substack publication changed. Reconnect.')
      })

      const readImage = Effect.fn('Substack.readImage')(
        function* (post: Article, src: string) {
          if (post.images?.includes(src)) {
            let file = yield* storage.get(mediaKeys.postFile(post.id, src))
            if (!file || file.size > maxBytes)
              return yield* fail('Missing image or image over 10 MB.')
            return {
              type: file.type,
              bytes: Buffer.from(yield* Effect.promise(() => file.blob.arrayBuffer())),
            }
          }
          let response = yield* external.get(src)
          let type = response.headers['content-type']?.split(';')[0]
          if (
            response.status !== 200 ||
            !type ||
            !/^image\/[\w.+-]+$/.test(type) ||
            type === 'image/svg+xml'
          )
            return yield* fail('Couldn’t load a linked image.')
          let size = 0
          let chunks = yield* response.stream.pipe(
            Stream.takeUntil((chunk) => (size += chunk.byteLength) > maxBytes),
            Stream.runCollect,
          )
          if (size > maxBytes) return yield* fail('Linked image exceeds 10 MB.')
          return { type, bytes: Buffer.concat(chunks) }
        },
        (effect) =>
          effect.pipe(
            Effect.scoped,
            Effect.timeout('15 seconds'),
            Effect.catchTags({
              HttpClientError: () => Effect.fail(fail('Couldn’t load a linked image.')),
              TimeoutError: () => Effect.fail(fail('Image download timed out.')),
            }),
          ),
      )

      const publish = Effect.fn('Substack.publish')(function* (
        post: Article,
        saved: SubstackSettings,
        siteUrl: string,
      ) {
        let cookie = yield* open(saved)
        let origin = 'https://' + saved.subdomain + '.substack.com'
        let { title, body, images } = article(
          post.markdown,
          siteUrl + urls.post(post.id),
          post.images ?? [],
        )
        if (!title || !body.content.length) return yield* fail('Substack needs a title and body.')
        for (let [src, uses] of images) {
          let { type, bytes } = yield* readImage(post, src)
          let uploaded = yield* request(cookie, origin, 'image', image, {
            image: 'data:' + type + ';base64,' + bytes.toString('base64'),
          })
          for (let attrs of uses)
            Object.assign(attrs, {
              src: uploaded.url,
              width: uploaded.imageWidth,
              height: uploaded.imageHeight,
            })
        }
        let { id } = yield* request(cookie, origin, 'drafts', draft, {
          draft_title: title,
          draft_subtitle: '',
          draft_body: JSON.stringify(body),
          draft_bylines: [{ id: saved.authorId, is_guest: false }],
          audience: 'everyone',
          write_comment_permissions: 'everyone',
          section_chosen: true,
          draft_section_id: null,
          should_send_email: true,
        })
        // Publishing can email the whole list even if its response is lost. Never retry it.
        let result = yield* request(cookie, origin, 'drafts/' + id + '/publish', published, {
          send: true,
        }).pipe(Effect.mapError(() => fail('Delivery unknown. Check Substack.')))
        if (result.is_published === false) return yield* fail('Check the draft on Substack.')
        return origin + '/p/' + encodeURIComponent(result.slug)
      })

      const share = Effect.fn('Substack.share')(function* (record: Article, publication: string) {
        let { substack, siteUrl } = yield* site.saved
        if (!substack || !siteUrl || publication !== String(substack.publicationId)) return
        let started = yield* Clock.currentTimeMillis
        // Use the same receipts and public links as Buffer, without a Buffer polling ID.
        yield* sql`insert into buffer_shares (post_id, channel_id, service, name, started_at)
        values (${record.id}, 'substack:article', 'substack-article', ${substack.subdomain}, ${started})`.pipe(
          Effect.orDie,
        )
        yield* Effect.forkIn(
          publish(record, substack, siteUrl).pipe(
            Effect.match({
              onSuccess: (link) => ({ result: 'Published', link }),
              onFailure: (error) => ({ result: error.message, link: null }),
            }),
            Effect.catchCause(() =>
              Effect.succeed({ result: 'Delivery unknown. Check Substack.', link: null }),
            ),
            Effect.flatMap(({ result, link }) =>
              sql`update buffer_shares set result=${result}, external_link=${link}
          where post_id=${record.id} and channel_id='substack:article' and started_at=${started}`.pipe(
                Effect.orDie,
              ),
            ),
          ),
          scope,
        )
      })
      return Substack.of({ configure, check, share })
    }),
  )
}
