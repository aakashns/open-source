// Buffer's GraphQL endpoint can reject a request at the HTTP level, in errors, or as a
// MutationError inside a successful response. Never send raw responses or headers to the UI.
import { Effect, Schema } from 'effect'
import { HttpClient, HttpClientRequest } from 'effect/http'

import { BufferChannel } from '../site/site.ts'
import type { shareInput } from './post.ts'

export class BufferFailure extends Schema.TaggedError<BufferFailure>()('BufferFailure', {
  message: Schema.String,
  uncertain: Schema.optionalKey(Schema.Boolean),
}) {}

const denied = 'Check your Buffer API key and its account and post permissions.'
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
const post = Schema.Struct({
  id: Schema.NonEmptyString,
  status: Schema.String,
  error: Schema.NullOr(Schema.Struct({ message: Schema.String })),
})
const created = Schema.Struct({
  createPost: Schema.Union([
    Schema.Struct({ __typename: Schema.Literal('PostActionSuccess'), post }),
    Schema.Struct({ __typename: Schema.String, message: Schema.String }),
  ]),
})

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

  const discover = Effect.gen(function* () {
    let { account } = yield* request(
      'query Organizations { account { organizations { id } } }',
      {},
      organizations,
    )
    let found = new Map<string, BufferChannel>()
    for (let { id } of account.organizations) {
      let result = yield* request(
        `query Channels($id: OrganizationId!) {
        channels(input: {organizationId: $id}) {
          id name service type isLocked isDisconnected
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

  // A shareNow mutation may return before the network has accepted the post. Only retry
  // the read, never the mutation, even if the connection breaks.
  const publish = Effect.fn('Buffer.publish')(function* (input: ReturnType<typeof shareInput>) {
    let { createPost } = yield* request(
      `mutation Share($input: CreatePostInput!) {
      createPost(input: $input) {
        __typename
        ... on PostActionSuccess { post { id status error { message } } }
        ... on MutationError { message }
      }
    }`,
      { input },
      created,
    )
    let reason = (message: string) => message.replaceAll(key, '[redacted]').slice(0, 300)
    if ('message' in createPost) {
      if (createPost.__typename === 'UnauthorizedError') return yield* failure(denied)
      return yield* failure(reason(createPost.message))
    }
    let current = createPost.post
    for (let delay of [2, 8, 20]) {
      if (current.status !== 'sending' && current.status !== 'scheduled') break
      yield* Effect.sleep(`${delay} seconds`)
      let next = yield* request(
        `query Delivery($id: PostId!) {
        post(input: {id: $id}) { id status error { message } }
      }`,
        { id: current.id },
        Schema.Struct({ post }),
      ).pipe(Effect.option)
      if (next._tag === 'None') break
      current = next.value.post
    }
    switch (current.status) {
      case 'sent':
        return 'Published'
      case 'error':
        return yield* failure(reason(current.error?.message || 'Publishing failed. Check Buffer.'))
      case 'draft':
      case 'needs_approval':
        return yield* failure('Needs approval in Buffer.')
      default:
        return 'Accepted by Buffer. Check Buffer for delivery.'
    }
  })
  return { discover, publish }
}
