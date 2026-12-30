import { afterAll, beforeEach, expect, it } from 'bun:test'
import { Clock, Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { SqlClient } from 'effect/sql'

import { makeTestApp } from '../../../../test/app.ts'
import { accounts, channel, organizations, success } from '../../../../test/buffer.ts'
import { BufferIntegration } from '../../../data/buffer/buffer.ts'
import { SiteConfigQueries } from '../../../data/site/queries.ts'
import { BUFFER_SECRET_PURPOSE } from '../../../data/site/site.ts'
import { Secrets } from '../../../lib/secrets.ts'

const key = 'test-personal-buffer-credential'
const integration = '/admin/integrations/buffer'
const id = 'testpost01'
const resultPath = '/admin/posts/' + id + '/buffer'
let uploads: { url: string; metadata: { organizationId: string; filename: string } }[] = []
let uploadStatus = 200
let requests: {
  url: string
  auth: string | null
  query: string
  variables: { id?: string; input?: { channelId: string; [key: string]: unknown } }
}[] = []
let answer: (request: (typeof requests)[number]) => Response | Promise<Response>
const app = makeTestApp(
  {},
  {
    network: {
      resolve: async () => [],
      fetch: async (url, init) => {
        if (url.hostname === 'uploads.buffer.com') {
          if (
            url.pathname !== '/uploads/url' ||
            new Headers(init.headers).get('authorization') !== 'Bearer ' + key
          )
            return new Response('', { status: 401 })
          let body = await new Response(init.body).json()
          uploads.push(body)
          return Response.json(
            { id: 'id-' + body.metadata.filename, status: 'ready' },
            { status: uploadStatus },
          )
        }
        let { query, variables } = await new Response(init.body).json()
        let request = {
          url: url.href,
          auth: new Headers(init.headers).get('authorization'),
          query,
          variables,
        }
        requests.push(request)
        return answer(request)
      },
    },
  },
)
const data = (data: unknown) => Response.json({ data })
const post = (path: string, body: URLSearchParams | FormData) =>
  app.adminFetch(path, { method: 'POST', body })
const connect = () => post(integration, new URLSearchParams({ apiKey: key }))
const saved = () =>
  app.run(
    Effect.map(
      SiteConfigQueries.use((queries) => queries.saved),
      (site) => site.buffer,
    ),
  )
const finalReceipts = () =>
  app.run(
    Effect.gen(function* () {
      let buffer = yield* BufferIntegration
      while (true) {
        let rows = yield* buffer.receipts(id)
        if (rows.length && rows.every((row) => row.result)) return rows
        yield* Effect.yieldNow
      }
    }).pipe(Effect.timeout('2 seconds')),
  )

beforeEach(async () => {
  await app.seedDatabase()
  uploads = []
  uploadStatus = 200
  requests = []
  answer = ({ query }) =>
    query.includes('Organizations') ? data(organizations) : data({ channels: accounts })
})
afterAll(() => app.dispose())

it('discovers every organization, refreshes with the sealed key, and removes it', async () => {
  expect((await app.fetch(integration, { method: 'POST' })).status).toBe(302)
  expect(await (await app.adminFetch('/admin/posts/new')).text()).not.toContain(
    'Cross-post with Buffer',
  )
  answer = ({ query, variables }) =>
    query.includes('Organizations')
      ? data({ account: { organizations: [{ id: 'one' }, { id: 'two' }] } })
      : data({
          channels:
            variables.id === 'one' ? accounts : [{ ...channel('linkedin'), isDisconnected: true }],
        })
  expect((await connect()).status).toBe(303)
  expect(requests.map((r) => r.variables.id)).toEqual([undefined, 'one', 'two'])
  expect(
    requests.every((r) => r.url === 'https://api.buffer.com/' && r.auth === 'Bearer ' + key),
  ).toBe(true)
  let settings = await saved()
  if (!settings) throw new Error('Missing Buffer settings')
  expect(settings.channels).toHaveLength(4)
  expect(
    await app.run(Secrets.use((secrets) => secrets.open(settings.apiKey, BUFFER_SECRET_PURPOSE))),
  ).toBe(key)
  let row = await app.run(
    SqlClient.SqlClient.use((sql) =>
      sql`select value from config where key = 'buffer'`.pipe(Effect.orDie),
    ),
  )
  expect(JSON.stringify(row)).not.toContain(key)
  for (let path of ['/admin/integrations', '/admin/posts/new']) {
    let html = await (await app.adminFetch(path)).text()
    expect(html).toContain('Disconnected in Buffer')
    expect(html).not.toContain(key)
    expect(html).not.toContain(settings.apiKey)
  }
  answer = ({ query }) =>
    query.includes('Organizations') ? data(organizations) : data({ channels: [] })
  expect((await post(integration + '/refresh', new URLSearchParams())).status).toBe(303)
  expect(requests.at(-1)?.auth).toBe('Bearer ' + key)
  expect((await saved())?.channels).toEqual([])
  expect((await post(integration + '/remove', new URLSearchParams())).status).toBe(303)
  expect(await saved()).toBeUndefined()
})

it('keeps a working configuration on bad credentials, rate limits, partial data and malformed replies', async () => {
  await connect()
  let before = await saved()
  for (let response of [
    new Response(key, { status: 401 }),
    new Response(key, { status: 429 }),
    Response.json({ data: organizations, errors: [{ message: key }] }),
    data({ account: null }),
    new Response('not JSON'),
  ]) {
    answer = () => response
    let result = await connect()
    expect(result.status).toBe(400)
    expect(await result.text()).not.toContain(key)
    expect(await saved()).toEqual(before)
  }
})

it('commits before Buffer answers, isolates channel failures and never shares resubmissions or edits', async () => {
  await connect()
  requests = []
  let release = Promise.withResolvers<void>()
  let started = Promise.withResolvers<void>()
  answer = async ({ variables }) => {
    started.resolve()
    await release.promise
    if (variables.input?.channelId === 'twitter-id') return data(success())
    return data({ createPost: { __typename: 'InvalidInputError', message: 'Rejected ' + key } })
  }
  let body = new URLSearchParams({ post_id: id, caption: 'Hello\nworld' })
  for (let name of ['twitter-id', 'twitter-id', 'substack-id', 'unknown'])
    body.append('buffer', name)
  let results = await Promise.all([post('/admin/posts', body), post('/admin/posts', body)])
  expect(results.map((r) => r.status)).toEqual([303, 303])
  await started.promise
  expect(await (await app.fetch('/posts/' + id)).text()).toContain('Hello')
  expect((await app.fetch(resultPath, { headers: { Cookie: 'admin=1' } })).status).toBe(302)
  expect(await (await app.adminFetch(resultPath)).text()).toContain('Publishing…')
  body.set('caption', 'Edited')
  await post('/admin/posts', body)
  release.resolve()
  expect((await finalReceipts()).map((r) => r.result)).toEqual([
    'Published',
    'Failed. Rejected [redacted]',
  ])
  for (let path of ['/posts/' + id, '/posts/' + id + '/social/links']) {
    let html = await (await app.fetch(path)).text()
    expect(html).toContain('href="https://x.com/mira/status/123"')
    expect(html).not.toContain('Rejected')
    expect(html).not.toContain('share-results')
    expect(html).not.toContain('View on Substack')
    expect(html).not.toContain(key)
  }
  expect(requests).toHaveLength(2)
  expect(requests.every(({ query }) => query.includes('externalLink'))).toBe(true)
  expect(requests[0]?.variables.input).toMatchObject({
    mode: 'shareNow',
    schedulingType: 'automatic',
    text: 'Hello\nworld',
    assets: [],
  })
  let result = await app.adminFetch(resultPath)
  expect(result.headers.get('cache-control')).toBe('no-store')
  expect(await result.text()).not.toContain(key)
  await post('/admin/posts/' + id + '/delete', new URLSearchParams())
  expect(await app.run(BufferIntegration.use((buffer) => buffer.receipts(id)))).toEqual([])
})

it('reconciles a late social URL after 30 seconds, a rate limit and delivery without a link', async () => {
  await connect()
  requests = []
  let reads = 0
  answer = ({ query }) => {
    if (query.includes('mutation Share')) return data(success('sending'))
    reads++
    if (reads === 2) return new Response('', { status: 429 })
    let { createPost } = success(reads < 3 ? 'sending' : 'sent')
    return data({
      post: { ...createPost.post, externalLink: reads < 4 ? null : createPost.post.externalLink },
    })
  }
  let body = new URLSearchParams({ post_id: id, caption: 'Later', buffer: 'twitter-id' })
  expect((await post('/admin/posts', body)).status).toBe(303)
  expect((await finalReceipts())[0]?.pending).toBe(true)
  let start = await app.run(Clock.currentTimeMillis)
  await app.run(
    Effect.gen(function* () {
      let buffer = yield* BufferIntegration
      yield* TestClock.setTime(start)
      for (let delay of ['3 seconds', '10 seconds', '25 seconds', '15 seconds'] as const) {
        yield* TestClock.adjust(delay)
        yield* Effect.all([buffer.receipts(id), buffer.receipts(id)], { concurrency: 2 })
      }
      yield* TestClock.adjust('1 second')
      let row = (yield* buffer.receipts(id))[0]
      expect(row?.pending).toBe(false)
      expect(row?.external_link).toBe('https://x.com/mira/status/123')
    }).pipe(Effect.provide(TestClock.layer())),
  )
  expect(reads).toBe(4)
  expect(requests).toHaveLength(5)
  expect(requests.slice(1).every(({ variables }) => variables.id === 'remote-post')).toBe(true)
  expect(await (await app.fetch('/posts/' + id)).text()).toContain('View on X')
})

it('shows a late delivery failure privately and stops reading its status', async () => {
  await connect()
  requests = []
  answer = ({ query }) =>
    query.includes('mutation Share')
      ? data(success('sending'))
      : data({
          post: { ...success('error').createPost.post, error: { message: 'Channel disconnected' } },
        })
  let body = new URLSearchParams({ post_id: id, caption: 'Hello', buffer: 'twitter-id' })
  await post('/admin/posts', body)
  await finalReceipts()
  let start = await app.run(Clock.currentTimeMillis)
  await app.run(
    Effect.gen(function* () {
      let buffer = yield* BufferIntegration
      yield* TestClock.setTime(start + 5_000)
      yield* buffer.receipts(id)
      yield* TestClock.adjust('1 minute')
      let row = (yield* buffer.receipts(id))[0]
      expect(row?.pending).toBe(false)
      expect(row?.result).toContain('Channel disconnected')
    }).pipe(Effect.provide(TestClock.layer())),
  )
  expect(requests).toHaveLength(2)
  expect(await (await app.fetch('/posts/' + id)).text()).not.toContain('Channel disconnected')
})

it('sends public image URLs in order and never publishes to locked, personal or unselected channels', async () => {
  answer = ({ query }) =>
    query.includes('Organizations')
      ? data(organizations)
      : data({
          channels: [
            ...accounts,
            { ...channel('instagram'), id: 'personal', type: 'profile' },
            { ...channel('twitter'), id: 'locked', isLocked: true },
          ],
        })
  await connect()
  requests = []
  answer = () => data(success())
  let body = new FormData()
  body.set('post_id', id)
  for (let name of ['instagram-id', 'substack-id', 'locked', 'personal'])
    body.append('buffer', name)
  for (let name of ['a#1.jpg', 'b.jpg'])
    body.append(
      'image_uploads',
      new File([Bun.file('test/content/posts/drdp3ei6fd/hike-1.jpg')], name),
    )
  expect((await post('/admin/posts', body)).status).toBe(303)
  expect((await finalReceipts()).map((r) => r.result)).toEqual([
    'Published',
    'Published',
    'Skipped. Requires a Business or Creator account',
    'Skipped. Locked in Buffer',
  ])
  expect(uploads).toEqual([
    {
      url: 'https://example.com/posts/testpost01/a%231.jpg',
      metadata: { organizationId: 'org', filename: 'a#1.jpg' },
    },
    {
      url: 'https://example.com/posts/testpost01/b.jpg',
      metadata: { organizationId: 'org', filename: 'b.jpg' },
    },
  ])
  expect(requests).toHaveLength(2)
  let assets = [{ image: { id: 'id-a#1.jpg' } }, { image: { id: 'id-b.jpg' } }]
  expect(requests.map((r) => r.variables.input)).toContainEqual({
    mode: 'shareNow',
    schedulingType: 'automatic',
    channelId: 'instagram-id',
    text: '',
    assets,
    metadata: { instagram: { type: 'post', shouldShareToFeed: true } },
  })
  expect(
    requests.every((r) => JSON.stringify(r.variables.input?.assets) === JSON.stringify(assets)),
  ).toBe(true)
  expect((await app.fetch('/posts/testpost01/a%231.jpg')).status).toBe(200)
})

it('does not send Markdown as a Note or retry an uncertain X delivery', async () => {
  await connect()
  requests = []
  answer = ({ variables }) =>
    variables.input?.channelId === 'twitter-id'
      ? Promise.reject(new Error(key))
      : new Response('', { status: 429 })
  let body = new URLSearchParams({
    post_id: id,
    markdown: 'My **article**\n\nPrivate draft text',
    buffer: 'twitter-id',
  })
  body.append('buffer', 'substack-id')
  body.append('buffer', 'instagram-id')
  expect((await post('/admin/posts', body)).status).toBe(303)
  let results = await finalReceipts()
  expect(results[0]?.result).toContain('reach Buffer')
  expect(results[1]?.result).toContain('Add a photo')
  expect(results).toHaveLength(2)
  for (let path of ['/posts/' + id, '/posts/' + id + '/social/links']) {
    let html = await (await app.fetch(path)).text()
    expect(html).not.toContain('View on X')
    expect(html).not.toContain('rate limit')
    expect(html).not.toContain('share-results')
    expect(html).not.toContain('View on Substack')
    expect(html).not.toContain(key)
  }
  expect(requests).toHaveLength(1)
  expect(requests[0]?.variables.input).toMatchObject({
    text: 'My article\n\nhttps://example.com/posts/testpost01',
  })
})

it('keeps a post local when every channel is unchecked and rejects private site origins', async () => {
  await connect()
  requests = []
  let body = new URLSearchParams({
    post_id: id,
    caption: 'Only here',
    buffer_remember: 'instagram-id',
  })
  expect((await post('/admin/posts', body)).status).toBe(303)
  expect(await app.run(BufferIntegration.use((buffer) => buffer.receipts(id)))).toEqual([])
  let settings = await saved()
  if (!settings) throw new Error('Missing Buffer settings')
  let record = { id, date: '2026-11-27T00:00:00Z', type: 'text', caption: 'Only here' } as const
  for (let origin of ['http://localhost:8080', 'http://127.0.0.1', 'http://[::1]']) {
    let choices = await app.run(
      BufferIntegration.use((buffer) => buffer.destinations(settings, record, origin)),
    )
    expect(choices.every((choice) => choice.reason?.includes('public site URL'))).toBe(true)
  }
  expect(requests).toHaveLength(0)
})

it('never posts a caption alone when Buffer cannot fetch the attachment', async () => {
  await connect()
  requests = []
  uploadStatus = 422
  let body = new FormData()
  body.set('post_id', id)
  body.set('caption', 'With photo')
  body.append('buffer', 'twitter-id')
  body.append('buffer', 'substack-id')
  body.append(
    'image_uploads',
    new File([Bun.file('test/content/posts/drdp3ei6fd/hike-1.jpg')], 'photo.jpg'),
  )
  expect((await post('/admin/posts', body)).status).toBe(303)
  let rows = await finalReceipts()
  expect(rows).toHaveLength(2)
  expect(rows.every((row) => row.result?.includes('HTTP 422'))).toBe(true)
  expect(uploads).toHaveLength(1)
  expect(requests).toHaveLength(0)
})

it('checks Buffer on New Post and flags revoked credentials and disconnected accounts', async () => {
  await connect()
  requests = []
  answer = () => new Response(key, { status: 401 })
  let html = await (await app.adminFetch('/admin/posts/new')).text()
  expect(requests).toHaveLength(1)
  expect(html).toContain('Check Buffer API key &amp; permissions')
  expect(html).toContain('manage=buffer')
  expect(html).not.toContain(key)
  expect(html).toMatch(/value="twitter-id" disabled/)
  answer = () =>
    data({ channels: [channel('twitter'), { ...channel('instagram'), isDisconnected: true }] })
  html = await (await app.adminFetch('/admin/posts/new')).text()
  expect(html).toContain('Some Buffer channels need attention')
  expect(html).toMatch(/value="twitter-id" checked/)
  expect(html).toMatch(/value="substack-id" disabled/)
})
