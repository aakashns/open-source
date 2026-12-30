import { afterAll, beforeEach, expect, it } from 'bun:test'
import { Effect } from 'effect'
import { makeTestApp } from '../../../../test/app.ts'
import { profile } from '../../../../test/substack.ts'
import { BufferIntegration } from '../../../data/buffer/buffer.ts'
import { SiteConfigQueries } from '../../../data/site/queries.ts'

const cookie = 'fake-session%2Bvalue.42'
const integration = '/admin/integrations/substack'
const id = 'testpost01'
const path = '/admin/posts'
let requests: {
  url: string
  cookie: string | null
  body: { draft_body?: string; send?: boolean } | null
  redirect?: RequestRedirect | undefined
}[] = []
let expired = false
let uncertain = false
const app = makeTestApp(
  {},
  {
    network: {
      resolve: async () => ['93.184.215.14'],
      fetch: async (url, init) => {
        requests.push({
          url: url.href,
          cookie: new Headers(init.headers).get('cookie'),
          body: init.body ? await new Response(init.body).json() : null,
          redirect: init.redirect,
        })
        if (expired) return new Response(cookie, { status: 401 })
        if (url.hostname === '93.184.215.14')
          return new Response('photo', { headers: { 'content-type': 'image/jpeg' } })
        switch (url.pathname) {
          case '/api/v1/user/profile/self':
            return Response.json(profile)
          case '/api/v1/image':
            return Response.json({
              url: 'https://substackcdn.com/asset.jpg',
              imageWidth: 300,
              imageHeight: 200,
            })
          case '/api/v1/drafts':
            return Response.json({ id: 42 })
          case '/api/v1/drafts/42/publish':
            if (uncertain) throw new Error(cookie)
            return Response.json({ is_published: true, slug: 'my-article' })
          default:
            throw new Error('Unexpected request')
        }
      },
    },
  },
)
const post = (path: string, body: URLSearchParams | FormData) =>
  app.adminFetch(path, { method: 'POST', body })
const connect = () => post(integration, new URLSearchParams({ cookie }))
const saved = () =>
  app.run(SiteConfigQueries.use((queries) => Effect.map(queries.saved, (site) => site.substack)))
const delivered = () =>
  app.run(
    Effect.gen(function* () {
      let buffer = yield* BufferIntegration
      while (true) {
        let receipt = (yield* buffer.receipts(id))[0]
        if (receipt?.result) return receipt
        yield* Effect.yieldNow
      }
    }).pipe(Effect.timeout('2 seconds')),
  )
beforeEach(async () => {
  await app.seedDatabase()
  requests = []
  expired = false
  uncertain = false
})
afterAll(() => app.dispose())

it('discovers the primary publication, seals the cookie and checks it only on opening the composer', async () => {
  expect((await app.fetch(integration, { method: 'POST' })).status).toBe(302)
  expect((await post(integration, new URLSearchParams({ cookie: 'a=b; c=d' }))).status).toBe(400)
  expect(requests).toHaveLength(0)
  expect((await connect()).status).toBe(303)
  let settings = await saved()
  expect(settings).toMatchObject({ authorId: 7, publicationId: 21, subdomain: 'fieldletters' })
  expect(JSON.stringify(settings)).not.toContain(cookie)
  let page = await (await app.adminFetch(path + '/new')).text()
  expect(page).toContain('fieldletters')
  expect(page).not.toContain('fieldletters.substack.com')
  expect(page).not.toContain(cookie)
  expect(page).not.toContain('manage=substack')
  await post(path + '/preview', new URLSearchParams({ post_id: id, markdown: 'Title' }))
  await post(path + '/media', new URLSearchParams({ post_id: id, caption: 'Post' }))
  expect(requests).toHaveLength(2)
  expect(requests[1]).toMatchObject({
    url: 'https://substack.com/api/v1/user/profile/self',
    redirect: 'manual',
    cookie: 'substack.sid=' + cookie + '; connect.sid=' + cookie,
  })
  expired = true
  page = await (await app.adminFetch(path + '/new')).text()
  expect(page).toContain('invalid or expired')
  expect(page).toContain('manage=substack')
  expect(page).toMatch(/name="substack" value="21" disabled/)
  expect(page).not.toContain(cookie)
  let failed = await connect()
  expect(failed.status).toBe(400)
  expect(await failed.text()).not.toContain(cookie)
  expect(await saved()).toEqual(settings)
  expect((await post(integration + '/remove', new URLSearchParams())).status).toBe(303)
  expect(await saved()).toBeUndefined()
})

it('publishes one full article with hosted images and subscriber delivery, even on double submit', async () => {
  await connect()
  requests = []
  let body = new FormData()
  body.set('post_id', id)
  body.set(
    'markdown',
    'My **article**\n\n## Intro\n\nHello [**world**](/about).\n\n![flower](photo.jpg)\n![copy](photo.jpg)\n![remote](https://example.org/i.jpg)',
  )
  body.set('substack', '21')
  body.set(
    'image_uploads',
    new File([Bun.file('test/content/posts/drdp3ei6fd/hike-1.jpg')], 'photo.jpg'),
  )
  expect((await post(path + '/media', body)).status).toBe(200)
  body.delete('image_uploads')
  expect((await post(path, body)).status).toBe(303)
  expect((await post(path, body)).status).toBe(303)
  expect((await delivered()).result).toBe('Published')
  let base = 'https://fieldletters.substack.com/api/v1/'
  expect(requests.map((r) => r.url)).toEqual([
    base + 'image',
    'https://93.184.215.14/i.jpg',
    base + 'image',
    base + 'drafts',
    base + 'drafts/42/publish',
  ])
  expect(requests[1]?.cookie).toBeNull()
  expect(requests[0]?.body).toMatchObject({
    image: expect.stringMatching(/^data:image\/jpeg;base64,/),
  })
  expect(requests[3]?.body).toMatchObject({
    draft_title: 'My article',
    draft_bylines: [{ id: 7, is_guest: false }],
    audience: 'everyone',
    should_send_email: true,
  })
  let doc = JSON.parse(requests[3]?.body?.draft_body ?? '')
  expect(doc.content.map((n: { type: string }) => n.type)).toEqual([
    'heading',
    'paragraph',
    'captionedImage',
    'captionedImage',
    'captionedImage',
  ])
  expect(doc.content[1].content[1].marks).toEqual([
    { type: 'strong' },
    { type: 'link', attrs: { href: 'https://example.com/about' } },
  ])
  expect(doc.content[2].content[0].attrs).toMatchObject({
    src: 'https://substackcdn.com/asset.jpg',
    alt: 'flower',
  })
  expect(requests[4]?.body).toEqual({ send: true })
  let html = await (await app.fetch('/posts/' + id)).text()
  expect(html).toContain('View on Substack')
  expect(html).toContain('https://fieldletters.substack.com/p/my-article')
  expect(html).not.toContain(cookie)
})

it('ignores captions, unselected articles and stale publication IDs', async () => {
  await connect()
  requests = []
  await post(path, new URLSearchParams({ post_id: id, caption: 'Short', substack: '21' }))
  await post(path, new URLSearchParams({ post_id: 'testpost02', markdown: 'Title\n\nBody' }))
  await post(
    path,
    new URLSearchParams({ post_id: 'testpost03', markdown: 'Title\n\nBody', substack: '14' }),
  )
  expect(requests).toHaveLength(0)
})

it('keeps the local post and never repeats a publish request after losing its response', async () => {
  await connect()
  requests = []
  uncertain = true
  let body = new URLSearchParams({ post_id: id, markdown: 'Article\n\nHello', substack: '21' })
  await Promise.all([post(path, body), post(path, body)])
  expect((await delivered()).result).toContain('Delivery unknown')
  expect(requests).toHaveLength(2)
  let html = await (await app.fetch('/posts/' + id)).text()
  expect(html).toContain('Hello')
  expect(html).not.toContain('Delivery unknown')
  expect(html).not.toContain(cookie)
})
