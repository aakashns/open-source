import { afterAll, beforeEach, expect, it } from 'bun:test'
import { Effect } from 'effect'

import { capture, makeTestApp } from '../../../../test/app.ts'
import { accounts, channel, organizations, success } from '../../../../test/buffer.ts'
import { profile } from '../../../../test/substack.ts'
import { BufferIntegration } from '../../../data/buffer/buffer.ts'
import { PostQueries } from '../../../data/posts/queries.ts'

const id = 'xf6ddthtoo'
const menu = '/admin/posts/' + id + '/repost'
const twitter = menu + '/twitter'
let sent: { channelId: string; text: string }[] = []
let publish: () => Promise<Response>
let channels = accounts
let check: (() => Promise<void>) | undefined
let articles: string[] = []
const data = (value: unknown) => Response.json({ data: value })
const app = makeTestApp(
  {},
  {
    network: {
      resolve: async () => [],
      fetch: async (url, init) => {
        if (url.hostname === 'substack.com') return Response.json(profile)
        if (url.hostname.endsWith('.substack.com')) {
          articles.push(url.href)
          return Response.json(
            url.pathname.endsWith('/publish') ? { slug: 'older-article' } : { id: 1 },
          )
        }
        let { query, variables } = await new Response(init.body).json()
        if (query.includes('Organizations')) return data(organizations)
        if (query.includes('Channels')) {
          await check?.()
          return data({ channels })
        }
        sent.push(variables.input)
        return publish()
      },
    },
  },
)
const post = (path: string, values: Record<string, string>) =>
  app.adminFetch(path, { method: 'POST', body: new URLSearchParams(values) })
const options = async () => (await app.adminFetch(menu)).text()
const account = async () => capture(await options(), /name="account" value="([^"]+)"/)
const record = () => app.run(PostQueries.use((posts) => posts.findRecord(id)))
const result = () =>
  app.run(
    Effect.gen(function* () {
      let buffer = yield* BufferIntegration
      while (true) {
        let row = (yield* buffer.receipts(id))[0]
        if (row?.result) return row
        yield* Effect.yieldNow
      }
    }).pipe(Effect.timeout('2 seconds')),
  )

beforeEach(async () => {
  await app.seedDatabase()
  channels = accounts
  check = undefined
  sent = []
  articles = []
  publish = async () => data(success())
  await post('/admin/integrations/buffer', { apiKey: 'fixture-key' })
})
afterAll(app.dispose)

it('keeps choices and receipts private and rejects forged or stale confirmations', async () => {
  for (let path of [menu, twitter]) {
    expect((await app.fetch(path, { headers: { cookie: 'admin=1' } })).status).toBe(302)
    expect((await app.adminFetch(path)).headers.get('cache-control')).toBe('no-store')
  }
  let value = await account()
  let html = await (await app.fetch('/posts/' + id, { headers: { cookie: 'admin=1' } })).text()
  expect(html).not.toContain(value)
  expect(html).not.toContain('@mira')
  expect(
    (await app.fetch(twitter, { method: 'POST', body: new URLSearchParams({ account: value }) }))
      .status,
  ).toBe(302)
  expect((await post(menu + '/linkedin', { account: value })).status).toBe(404)
  expect(await (await post(menu + '/instagram', { account: value })).text()).toContain(
    'Add a photo or video',
  )
  await post(menu + '/substack', { account: value })
  await post('/admin/posts', { post_id: id, caption: 'Changed after confirmation opened' })
  await post(twitter, { account: value })
  channels = [{ ...channel('twitter'), name: 'different' }]
  await post(twitter, { account: await account() })
  expect(sent).toHaveLength(0)
})

it('respects disconnecting the account during the live check', async () => {
  let started = Promise.withResolvers<void>()
  let release = Promise.withResolvers<void>()
  check = () => {
    started.resolve()
    return release.promise
  }
  let submitted = post(twitter, { account: await account() })
  await started.promise
  try {
    await post('/admin/integrations/buffer/remove', {})
  } finally {
    release.resolve()
  }
  expect(await (await submitted).text()).toContain('account changed')
  expect(sent).toHaveLength(0)
})

it('reserves a platform across accounts and concurrent submissions without editing the post', async () => {
  channels = [channel('twitter'), { ...channel('twitter'), id: 'second', name: 'other' }]
  await post('/admin/integrations/buffer/refresh', {})
  let html = await options()
  let one = capture(html, /value="([^"]+)">@mira</)
  let two = capture(html, /value="([^"]+)">@other</)
  let original = await record()
  let release = Promise.withResolvers<Response>()
  publish = () => release.promise
  try {
    await Promise.all([post(twitter, { account: one }), post(twitter, { account: two })])
    expect(await options()).toContain('Posting…')
    await post(twitter, { account: one })
  } finally {
    release.resolve(data(success()))
  }
  expect((await result()).external_link).toBe('https://x.com/mira/status/123')
  expect(await options()).toContain('Already posted')
  await post(twitter, { account: two })
  expect(sent).toHaveLength(1)
  expect(sent[0]?.text).toBe(original?.caption)
  expect(await record()).toEqual(original)
})

it('allows a retry after a definite rejection but blocks uncertain delivery', async () => {
  publish = async () => new Response('', { status: 429 })
  await post(twitter, { account: await account() })
  expect((await result()).retryable).toBe(true)
  publish = async () => {
    throw new Error('response lost')
  }
  let value = await account()
  await post(twitter, { account: value })
  expect((await result()).retryable).toBe(false)
  expect(await options()).toContain('Check delivery')
  await post(twitter, { account: value })
  expect(sent).toHaveLength(2)
})

it('never redirects a confirmed Substack article to a different publication or sends it as a Note', async () => {
  await post('/admin/posts', { post_id: id, markdown: 'My article\n\nThe older story.' })
  let settings = '/admin/integrations/substack'
  await post(settings, { cookie: 'fixture-session' })
  let path = menu + '/substack'
  let value = capture(await options(), /name="account" value="([^"]+)"><p>Publish this article/)
  await post(settings, { publicationId: '14' })
  await post(path, { account: value })
  expect(articles).toHaveLength(0)
  value = capture(await options(), /name="account" value="([^"]+)"><p>Publish this article/)
  await post(path, { account: value })
  expect((await result()).external_link).toBe('https://trailnotes.substack.com/p/older-article')
  await post('/admin/posts', { post_id: id, caption: 'Edited into a short post' })
  await post(path, { account: value })
  expect(await options()).toContain('Already posted')
  expect(articles).toHaveLength(2)
  expect(sent).toHaveLength(0)
})
