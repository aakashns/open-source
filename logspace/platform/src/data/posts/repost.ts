import { isDeepStrictEqual } from 'node:util'
import { Effect, Schema } from 'effect'

import { BufferIntegration, type ShareReceipt } from '../buffer/buffer.ts'
import { platform } from '../buffer/shares.ts'
import { SiteConfigQueries } from '../site/queries.ts'
import { Substack } from '../substack/substack.ts'
import { PostQueries } from './queries.ts'

export const PLATFORMS = ['instagram', 'twitter', 'substack'] as const
export const Platform = Schema.Literals(PLATFORMS)
export type Platform = typeof Platform.Type
export interface RepostChoice {
  service: Platform
  article: boolean
  reason: string | undefined
  accounts: { id: string; label: string; value: string }[]
}

export function platformReceipt(rows: readonly ShareReceipt[], service: Platform) {
  let matches = rows.filter((row) => platform(row.service) === service)
  return (
    matches.find((row) => row.external_link) ??
    matches.find((row) => !row.retryable) ??
    matches.at(-1)
  )
}

export const repostOptions = Effect.fn('repostOptions')(function* (id: string) {
  let post = yield* (yield* PostQueries).findRecord(id)
  if (!post) return
  let config = yield* (yield* SiteConfigQueries).saved
  let { buffer, substack, siteUrl = '' } = config
  let api = yield* BufferIntegration
  let receipts = yield* api.receipts(id)
  let channels = buffer ? yield* api.destinations(buffer, post, siteUrl) : []
  let choices = PLATFORMS.map((service): RepostChoice => {
    let article = service === 'substack' && post.type === 'markdown'
    let receipt = platformReceipt(receipts, service)
    let reason: string | undefined
    let accounts: RepostChoice['accounts'] = []
    // Bind confirmation to what was shown, including the version of the post.
    function add(id: string, label: string) {
      let value = new Bun.CryptoHasher('sha256')
        .update(JSON.stringify([post, siteUrl, service, id, label]))
        .digest('hex')
      accounts.push({ id, label, value })
    }
    if (receipt && !receipt.retryable) {
      reason =
        receipt.external_link || receipt.result === 'Published'
          ? 'Already posted'
          : receipt.pending
            ? 'Posting…'
            : 'Check delivery'
    } else if (article) {
      if (substack?.subdomain && substack.publicationId !== null)
        add(String(substack.publicationId), substack.subdomain + '.substack.com')
      else reason = substack ? 'Choose a publication' : 'Not connected'
    } else {
      let targets = channels.filter(({ channel }) => channel.service === service)
      for (let { channel, reason } of targets) {
        if (!reason)
          add(channel.id, channel.name.startsWith('@') ? channel.name : '@' + channel.name)
      }
      if (!accounts.length) reason = targets[0]?.reason ?? 'Not connected'
    }
    return { service, article, accounts, reason }
  })
  return { post, config, choices, receipts }
})

const changed = 'The post or account changed. Reopen the menu to check.'

class RepostRejected extends Schema.TaggedError<RepostRejected>()('RepostRejected', {
  message: Schema.String,
}) {}

// Never save or announce the local post again. Check the selected integration
// and use the same settings snapshot for delivery, even if another tab reconnects.
export const repost = Effect.fn('repost')(
  function* (id: string, service: Platform, value: string) {
    let options = yield* repostOptions(id)
    let choice = options?.choices.find((item) => item.service === service)
    let account = choice?.accounts.find((item) => item.value === value)
    if (!options || !account)
      return yield* new RepostRejected({
        message: choice?.reason ?? changed,
      })
    let { post, config } = options
    let send
    if (service === 'substack' && post.type === 'markdown' && config.substack) {
      let articles = yield* Substack
      yield* articles.check(config.substack)
      send = articles.share(post, account.id, config)
    } else if (config.buffer) {
      let api = yield* BufferIntegration
      let channels = config.buffer.channels.filter((channel) => channel.id === account.id)
      let blocked = yield* api.check({ ...config.buffer, channels })
      if (blocked.includes(account.id))
        return yield* new RepostRejected({
          message: 'Refresh this account in Buffer integrations.',
        })
      send = api.share(post, [account.id], config)
    }
    // A provider check can take several seconds. Honor edits and disconnections
    // that happened while it was running.
    let current = yield* (yield* SiteConfigQueries).saved
    const integration = choice?.article ? 'substack' : 'buffer'
    if (
      !send ||
      current.siteUrl !== config.siteUrl ||
      !isDeepStrictEqual(current[integration], config[integration]) ||
      !isDeepStrictEqual(yield* (yield* PostQueries).findRecord(id), post)
    )
      return yield* new RepostRejected({ message: changed })
    yield* send
  },
  (effect) =>
    effect.pipe(
      Effect.catchTags({
        SubstackFailure: (error) => Effect.fail(new RepostRejected({ message: error.message })),
        BufferFailure: (error) => Effect.fail(new RepostRejected({ message: error.message })),
      }),
    ),
)
