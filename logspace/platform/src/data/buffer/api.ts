// Buffer's GraphQL endpoint can reject a request at the HTTP level, in errors, or as a
// MutationError inside a successful response. Never send raw responses or headers to the UI.
import { Effect, Schema } from 'effect'
import { HttpClient, HttpClientRequest } from 'effect/http'

import { BufferChannel } from '../site/site.ts'
import type { shareFiles, shareInput } from './post.ts'

export class BufferFailure extends Schema.TaggedError<BufferFailure>()('BufferFailure', {
  message: Schema.String,
  uncertain: Schema.optionalKey(Schema.Boolean),
}) {}

const denied = 'Check Buffer API key & permissions'
const limited = 'Buffer’s rate limit was reached. Try again later.'
const failure = (message: string) => new BufferFailure({ message })
const uncertain = (message: string) =>
  new BufferFailure({ message: message + ' Check Buffer before retrying.', uncertain: true })
const envelope = Schema.Struct({
  errors: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        message: Schema.String,
        extensions: Schema.optionalKey(Schema.Struct({ code: Schema.optionalKey(Schema.String) })),
      }),
    ),
  ),
  data: Schema.optionalKey(Schema.Unknown),
})

const organizations = Schema.Struct({
  account: Schema.Struct({
    organizations: Schema.Array(Schema.Struct({ id: Schema.NonEmptyString })),
  }),
})
const channels = Schema.Struct({ channels: Schema.Array(BufferChannel) })
const asset = Schema.Struct({
  id: Schema.NonEmptyString,
  status: Schema.Literals(['ready', 'processing', 'failed']),
})
const assetList = Schema.Struct({
  assets: Schema.Struct({ edges: Schema.Array(Schema.Struct({ node: asset })) }),
})
const post = Schema.Struct({
  id: Schema.NonEmptyString,
  status: Schema.String,
  externalLink: Schema.NullOr(Schema.String),
  error: Schema.NullOr(Schema.Struct({ message: Schema.String })),
})
const created = Schema.Struct({
  createPost: Schema.Union([
    Schema.Struct({ __typename: Schema.Literal('PostActionSuccess'), post }),
    Schema.Struct({ __typename: Schema.String, message: Schema.String }),
  ]),
})

export interface Delivery {
  retryable: boolean
  result: string
  externalLink: string | null
  pendingId: string | null
}

export function completed(result: string, retryable = true): Delivery {
  return { result, retryable, externalLink: null, pendingId: null }
}

export function bufferApi(client: HttpClient.HttpClient, key: string) {
  const request = <A>(query: string, variables: object, schema: Schema.Decoder<A>) =>
    Effect.gen(function* () {
      let response = yield* client.execute(
        HttpClientRequest.post('https://api.buffer.com').pipe(
          HttpClientRequest.bearerToken(key),
          HttpClientRequest.bodyJsonUnsafe({ query, variables }),
        ),
      )
      if (response.status === 401 || response.status === 403) return yield* failure(denied)
      if (response.status === 429) return yield* failure(limited)
      if (response.status !== 200)
        return yield* uncertain(`Buffer returned HTTP ${response.status}.`)
      let { data, errors } = yield* Schema.decodeUnknownEffect(envelope)(yield* response.json)
      if (errors?.length) {
        let code = errors[0]?.extensions?.code ?? ''
        if (/RATE_LIMIT|TOO_MANY_REQUESTS/i.test(code)) return yield* failure(limited)
        if (/AUTH|FORBIDDEN/i.test(code)) return yield* failure(denied)
        return yield* failure(
          'Buffer rejected the request. Check your key and channel permissions.',
        )
      }
      return yield* Schema.decodeUnknownEffect(schema)(data)
    }).pipe(
      Effect.catchTags({
        HttpClientError: () => Effect.fail(uncertain('Couldn’t reach Buffer.')),
        SchemaError: () => Effect.fail(uncertain('Unexpected response.')),
      }),
      Effect.timeoutOrElse({
        duration: '12 seconds',
        orElse: () => Effect.fail(uncertain('Request timed out.')),
      }),
    )

  const listChannels = (orgs: readonly { id: string }[]) =>
    Effect.gen(function* () {
      let found = new Map<string, BufferChannel>()
      for (let { id } of orgs) {
        let result = yield* request(
          `query Channels($id: OrganizationId!) {
        channels(input: {organizationId: $id}) {
          id organizationId name service type isLocked isDisconnected
          metadata { ... on TwitterMetadata { subscriptionType } }
        }
      }`,
          { id },
          channels,
        )
        for (let channel of result.channels) found.set(channel.id, channel)
      }
      return [...found.values()]
    })

  const discover = Effect.gen(function* () {
    let { account } = yield* request(
      'query Organizations { account { organizations { id } } }',
      {},
      organizations,
    )
    return yield* listChannels(account.organizations)
  })

  // The URL inputs on createPost are deprecated. Buffer fetches the original file itself.
  // https://developers.buffer.com/guides/hosting-media.html
  const upload = (organizationId: string, file: ReturnType<typeof shareFiles>[number]) =>
    Effect.gen(function* () {
      let response = yield* client.execute(
        HttpClientRequest.post('https://uploads.buffer.com/uploads/url').pipe(
          HttpClientRequest.bearerToken(key),
          HttpClientRequest.setHeader('Prefer', 'wait=30'),
          HttpClientRequest.bodyJsonUnsafe({
            url: file.url,
            metadata: { filename: file.filename, organizationId },
          }),
        ),
      )
      if (response.status === 401 || response.status === 403) return yield* failure(denied)
      if (response.status === 429) return yield* failure(limited)
      if (response.status !== 200 && response.status !== 202)
        return yield* failure(
          `Buffer couldn’t import ${file.filename} (HTTP ${response.status}). Check the public file URL and format.`,
        )
      return yield* Schema.decodeUnknownEffect(asset)(yield* response.json)
    }).pipe(
      Effect.catchTags({
        HttpClientError: () => Effect.fail(failure('Couldn’t reach Buffer’s upload service.')),
        SchemaError: () =>
          Effect.fail(failure('Unexpected response from Buffer’s upload service.')),
      }),
      Effect.timeoutOrElse({
        duration: '40 seconds',
        orElse: () => Effect.fail(failure('Media upload timed out.')),
      }),
    )

  const prepare = Effect.fn('Buffer.prepare')(function* (
    organizationId: string,
    files: ReturnType<typeof shareFiles>,
  ) {
    let items = yield* Effect.forEach(files, (file) => upload(organizationId, file), {
      concurrency: 4,
    })
    let pending = items.filter((item) => item.status !== 'ready')
    for (let delay of [5, 10, 20, 40, 60]) {
      if (!pending.length) break
      if (pending.some((item) => item.status === 'failed'))
        return yield* failure('Buffer couldn’t process the media.')
      yield* Effect.sleep(`${delay} seconds`)
      let ids = pending.map((item) => item.id)
      let { assets } = yield* request(
        `query Media($input: AssetsInput!) {
        assets(input: $input) { edges { node { id status } } }
      }`,
        { input: { organizationId, ids } },
        assetList,
      )
      let found = new Map(assets.edges.map(({ node }) => [node.id, node]))
      if (ids.some((id) => !found.has(id)))
        return yield* failure('Buffer couldn’t find an uploaded file.')
      pending = [...found.values()].filter((item) => item.status !== 'ready')
    }
    if (pending.length) return yield* failure('Buffer couldn’t finish processing the media.')
    return items.map((item) => item.id)
  })

  let reason = (message: string) => message.replaceAll(key, '[redacted]').slice(0, 300)

  function outcome(current: typeof post.Type): Delivery {
    switch (current.status) {
      case 'sent':
        return {
          retryable: false,
          result: 'Published',
          externalLink: current.externalLink?.includes(key) ? null : current.externalLink,
          pendingId: current.externalLink ? null : current.id,
        }
      case 'error':
        return completed(
          'Failed. ' + reason(current.error?.message || 'Publishing failed. Check Buffer.'),
        )
      case 'draft':
      case 'needs_approval':
        return completed('Failed. Needs approval in Buffer.', false)
      default:
        return {
          retryable: false,
          result: 'Accepted by Buffer. Check Buffer for delivery.',
          externalLink: null,
          pendingId: current.id,
        }
    }
  }

  // A shareNow mutation may return before the network has accepted the post. Only retry
  // the read, never the mutation, even if the connection breaks.
  const publish = Effect.fn('Buffer.publish')(function* (input: ReturnType<typeof shareInput>) {
    let { createPost } = yield* request(
      `mutation Share($input: CreatePostInput!) {
      createPost(input: $input) {
        __typename
        ... on PostActionSuccess { post { id status externalLink error { message } } }
        ... on MutationError { message }
      }
    }`,
      { input },
      created,
    )
    if ('message' in createPost) {
      if (createPost.__typename === 'UnauthorizedError') return yield* failure(denied)
      return yield* failure(reason(createPost.message))
    }
    return outcome(createPost.post)
  })

  const delivery = Effect.fn('Buffer.delivery')(function* (id: string) {
    let response = yield* request(
      `query Delivery($id: PostId!) {
        post(input: {id: $id}) { id status externalLink error { message } }
      }`,
      { id },
      Schema.Struct({ post }),
    )
    if (response.post.id !== id) return yield* failure('Unexpected post ID.')
    return outcome(response.post)
  })

  return { discover, listChannels, prepare, publish, delivery }
}
