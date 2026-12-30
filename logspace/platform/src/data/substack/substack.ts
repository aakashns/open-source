// Unofficial web editor API. Keep the session on Substack hosts, never on image requests.
// Reference: https://github.com/marcomoauro/substack-mcp/tree/main/src/api/substack
import { Context, Effect, Layer, Schema, Stream } from 'effect'
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http'
import { SqlClient } from 'effect/sql'

import { mediaKeys, MediaStorage } from '../../lib/media-storage.ts'
import { PublicHttpLive } from '../../lib/public-http.ts'
import { Secrets } from '../../lib/secrets.ts'
import { urls } from '../../lib/urls.ts'
import { reserveShares } from '../buffer/shares.ts'
import type { PostRecord } from '../posts/post.ts'
import { SiteConfigQueries } from '../site/queries.ts'
import { SubstackPublication, type SubstackSettings, type SavedSiteConfig } from '../site/site.ts'
import { article } from './article.ts'

export class SubstackFailure extends Schema.TaggedError<SubstackFailure>()('SubstackFailure', {
  message: Schema.String,
  uncertain: Schema.optionalKey(Schema.Boolean),
}) {}
const fail = (message: string) => new SubstackFailure({ message })
const expired = 'Substack session invalid or expired'
const purpose = 'substack.session'
const profile = Schema.Struct({
  id: Schema.Int,
  primaryPublication: Schema.optionalKey(Schema.NullOr(Schema.Struct({ id: Schema.Int }))),
  publicationUsers: Schema.Array(
    Schema.Struct({
      role: Schema.String,
      is_primary: Schema.optionalKey(Schema.Boolean),
      publication: SubstackPublication,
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
    readonly publications: (
      saved: SubstackSettings,
    ) => Effect.Effect<readonly SubstackPublication[], SubstackFailure>
    readonly configure: (
      cookie: string,
      publicationId?: string,
    ) => Effect.Effect<SubstackSettings, SubstackFailure>
    readonly check: (saved: SubstackSettings) => Effect.Effect<void, SubstackFailure>
    readonly share: (
      record: Article,
      publication: string,
      config?: SavedSiteConfig,
    ) => Effect.Effect<void>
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
        let publications = user.publicationUsers
          .filter((entry) => entry.role === 'admin')
          .map((entry) => entry.publication)
        if (!publications.length) return yield* fail('No Substack publications with admin access')
        let primary =
          user.primaryPublication?.id ??
          user.publicationUsers.find((entry) => entry.is_primary)?.publication.id
        return { authorId: user.id, publications, primary }
      })
      const open = (saved: SubstackSettings) =>
        secrets.open(saved.session, purpose).pipe(Effect.mapError(() => fail(expired)))

      const configure = Effect.fn('Substack.configure')(function* (
        cookie: string,
        publicationId?: string,
      ) {
        let saved = (yield* site.saved).substack
        if (!cookie && saved && publicationId) cookie = yield* open(saved)
        cookie = cookie.replace(/^(substack|connect)\.sid=/, '')
        if (!/^[!-~]+$/.test(cookie) || /[;,"\\]/.test(cookie))
          return yield* fail('Enter just the Substack session cookie value.')
        let { authorId, publications, primary } = yield* identify(cookie)
        if (saved && authorId !== saved.authorId)
          return yield* fail('Disconnect Substack before switching accounts.')
        // A cookie refresh or change of primary must never redirect an existing audience.
        let requested = publicationId ?? saved?.publicationId?.toString()
        let selected =
          requested !== undefined
            ? publications.find((p) => String(p.id) === requested)
            : publications.length === 1
              ? publications[0]
              : publications.find((p) => p.id === primary)
        if (requested !== undefined && !selected)
          return yield* fail('Choose a publication you administer.')
        return {
          authorId,
          session: yield* secrets.seal(cookie, purpose),
          publicationId: selected?.id ?? null,
          subdomain: selected?.subdomain ?? null,
        }
      })
      const publications = Effect.fn('Substack.publications')(function* (saved: SubstackSettings) {
        let account = yield* identify(yield* open(saved))
        if (account.authorId !== saved.authorId) return yield* fail(expired)
        return account.publications
      })
      const check = Effect.fn('Substack.check')(function* (saved: SubstackSettings) {
        let available = yield* publications(saved)
        if (!available.some((p) => p.id === saved.publicationId && p.subdomain === saved.subdomain))
          return yield* fail('Choose a Substack publication')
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
        }).pipe(
          Effect.mapError(
            () =>
              new SubstackFailure({
                message: 'Delivery unknown. Check Substack.',
                uncertain: true,
              }),
          ),
        )
        if (result.is_published === false) return yield* fail('Check the draft on Substack.')
        return origin + '/p/' + encodeURIComponent(result.slug)
      })

      const share = Effect.fn('Substack.share')(function* (
        record: Article,
        publication: string,
        config?: SavedSiteConfig,
      ) {
        let { substack, siteUrl } = config ?? (yield* site.saved)
        let target =
          substack?.subdomain &&
          substack.publicationId !== null &&
          publication === String(substack.publicationId) &&
          siteUrl
            ? substack
            : undefined
        let reservation = yield* reserveShares(sql, record.id, [
          {
            id: 'substack:article',
            service: 'substack-article',
            name: target?.subdomain ?? '',
            skipped: target
              ? undefined
              : 'Skipped. The Substack connection or publication changed.',
          },
        ])
        if (!reservation || !target || !siteUrl) return
        yield* Effect.forkIn(
          publish(record, target, siteUrl).pipe(
            Effect.match({
              onSuccess: (link) => ({ result: 'Published', link, retryable: false }),
              onFailure: (error) => ({
                result: error.message,
                link: null,
                retryable: !error.uncertain,
              }),
            }),
            Effect.catchCause(() =>
              Effect.succeed({
                result: 'Delivery unknown. Check Substack.',
                link: null,
                retryable: false,
              }),
            ),
            Effect.flatMap(({ result, link, retryable }) =>
              sql`update buffer_shares set result=${result}, external_link=${link}, retryable=${retryable ? 1 : 0}
          where post_id=${record.id} and channel_id='substack:article' and started_at=${reservation.started}`.pipe(
                Effect.orDie,
              ),
            ),
          ),
          scope,
        )
      })
      return Substack.of({ publications, configure, check, share })
    }),
  )
}
