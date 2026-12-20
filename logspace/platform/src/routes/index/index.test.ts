// The home page, and what every page has.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test'
import { Effect } from 'effect'
import { SqlClient } from 'effect/sql'

import { capture, defined, makeTestApp } from '../../../test/app.ts'
import { PostCommands } from '../../data/posts/commands.ts'
import { formatCursor } from '../../data/posts/post.ts'
import { PostQueries } from '../../data/posts/queries.ts'
import { toPostRow } from '../../data/posts/rows.ts'
import { newPostEmail } from '../admin/compose/email.tsx'

const app = makeTestApp()
const posts = () => app.run(Effect.flatMap(PostQueries, (queries) => queries.all))

beforeAll(app.seedMedia)
beforeEach(app.seedDatabase)
afterAll(app.dispose)

describe('the home page', () => {
  it('renders every post, newest first', async () => {
    let response = await app.fetch('/')
    let html = await response.text()
    let dates = [...html.matchAll(/<time datetime="([^"]+)"/g)].map(([, date = '']) =>
      Date.parse(date),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8')
    expect(dates.length).toBe((await posts()).length)
    expect(dates).toEqual(dates.toSorted((a, b) => b - a))
    expect(html).toMatch(/<link rel="canonical" href="https:\/\/example\.com\/"/)
  })

  it('shows the site config’s title, description, and introduction', async () => {
    let html = await (await app.fetch('/')).text()
    expect(html).toMatch(/<title>Test Site<\/title>/)
    expect(html).toMatch(/<meta name="description" content="Posts for testing\.">/)
    expect(html).toMatch(/<meta property="og:site_name" content="Test Site">/)
    expect(html).toMatch(/<h1>Hi, I’m a test!<\/h1><p>I check that things work\.<\/p>/)
  })

  it('preloads the first post’s photo first, and loads Datastar last, at a low priority', async () => {
    let html = await (await app.fetch('/')).text()
    let head = html.slice(0, html.indexOf('</head>'))
    let preload = head.match(/<link rel="preload" as="image"[^>]*>/)?.[0] ?? ''
    // Before the inlined stylesheet, with the same copies and sizes as the photo's <img>.
    expect(preload).not.toBe('')
    expect(head.indexOf(preload)).toBeLessThan(head.indexOf('<style'))
    let img = html.match(/<img [^>]*hike-1\.jpg[^>]*>/)?.[0] ?? ''
    expect(preload.match(/ imagesrcset="([^"]+)"/)?.[1]).toBe(img.match(/ srcset="([^"]+)"/)?.[1])
    expect(preload.match(/ imagesizes="([^"]+)"/)?.[1]).toBe(img.match(/ sizes="([^"]+)"/)?.[1])
    expect(preload).toMatch(/ fetchpriority="high"/)
    // The only script runs nothing until the page has been parsed, and only with the nonce.
    expect(head).not.toMatch(/<script (?!type="application\/ld\+json")/)
    let nonce = html.match(/<html [^>]*data-nonce="([^"]+)"/)?.[1]
    expect(html).toMatch(
      new RegExp(
        `<script type="module" src="/assets/datastar\\.[0-9a-f]{12}\\.js" nonce="${nonce}" fetchpriority="low"></script></body>`,
      ),
    )

    // A post's page preloads its own first photo; a text post has nothing to preload.
    let photos = await (await app.fetch('/posts/drdp3ei6fd')).text()
    expect(photos).toMatch(
      /<link rel="preload" as="image" href="\/posts\/drdp3ei6fd\/hike-1\.jpg\?v=/,
    )
    let text = await (await app.fetch('/posts/xf6ddthtoo')).text()
    expect(text).not.toMatch(/rel="preload" as="image"/)
  })

  it('links to RSS in the head and navbar even when subscribing is off', async () => {
    for (let path of ['/', '/posts/xf6ddthtoo']) {
      let html = await (await app.fetch(path)).text()
      expect(html).toMatch(
        /<link rel="alternate" type="application\/rss\+xml"[^>]*href="https:\/\/example\.com\/rss\.xml"/,
      )
      let navbar = capture(html, /<header id="navbar"[^>]*>(.*?)<\/header>/)
      expect(navbar).toContain('href="/rss.xml" aria-label="RSS feed"')
      expect(navbar).not.toContain('href="/subscribe"')
      expect(html.slice(html.indexOf('<main>'))).not.toContain('href="/rss.xml"')
    }
  })

  it('inlines every page’s styles, with the heading font embedded, and its own', async () => {
    let html = await (await app.fetch('/')).text()
    let style = html.match(/<style>(.*?)<\/style>/s)?.[1] ?? ''
    expect(style).toMatch(/^@layer reset,theme,ui,components;/)
    expect(style).toMatch(/font-family:'Instrument Sans'/)
    expect(style).toMatch(/url\("data:font\/woff2;base64,/)
    expect(style).not.toMatch(/instrument-sans-latin-600\.woff2/)
    expect(style).toMatch(/\.feed-post\{/)
    expect(style).toMatch(/\.banner\{/)
    // Other pages' styles are only on those pages.
    expect(style).not.toMatch(/\.post-page\{/)
    expect(style).not.toMatch(/\.admin-page/)
    expect(html).not.toMatch(/rel="stylesheet"/)
  })

  it('sends security headers, and a CSP that only lets Datastar run, with this response’s nonce', async () => {
    let page = await app.fetch('/')
    let html = await page.text()
    let nonce = html.match(/data-nonce="([^"]+)"/)?.[1]
    expect(page.headers.get('X-Frame-Options')).toBe('DENY')
    expect(page.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin')
    expect(page.headers.get('Strict-Transport-Security')).toMatch(/max-age=\d+/)
    let csp = page.headers.get('Content-Security-Policy') ?? ''
    expect(csp).toContain(`script-src 'nonce-${nonce}';`)
    expect(csp).toContain("require-trusted-types-for 'script'")
    expect(csp).toContain("frame-ancestors 'none'")
    // A new nonce every time.
    let again = await (await app.fetch('/')).text()
    expect(again.match(/data-nonce="([^"]+)"/)?.[1]).not.toBe(nonce)
  })

  it('caches fonts and Datastar for a year, and runs no scripts in other responses', async () => {
    let html = await (await app.fetch('/')).text()
    let datastar = await app.fetch(capture(html, /src="(\/assets\/datastar\.[^"]+)"/))
    expect(datastar.status).toBe(200)
    expect(datastar.headers.get('Content-Type')).toBe('text/javascript; charset=utf-8')
    expect(datastar.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
    let font = await app.fetch('/fonts/instrument-sans-latin-ext-600.woff2')
    expect(font.status).toBe(200)
    expect(font.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
    expect(font.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(font.headers.get('Content-Security-Policy')).toContain("script-src 'none'")
    expect((await app.fetch('/assets/datastar.000000000000.js')).status).toBe(404)
  })

  it('wraps user content so Datastar ignores it, and keeps expressions free of it', async () => {
    let id = 'xss0000000'
    let caption = 'Hi <b data-on:click="alert(1)">there</b> data-on:click="alert(2)"'
    await app.run(
      Effect.flatMap(PostCommands, (commands) =>
        commands.save(
          {
            post: { id, type: 'text', date: '2000-01-01T00:00:00Z', caption },
            uploads: [],
            issues: [],
          },
          newPostEmail,
        ),
      ),
    )
    let html = await (await app.fetch(`/posts/${id}`)).text()
    expect(html).toContain(
      '<div class="caption" data-ignore><p>Hi &lt;b data-on:click="alert(1)"&gt;there&lt;/b&gt;',
    )
    expect(html).not.toMatch(/<b data-on/)
  })
})

describe('the feed’s pages', () => {
  // 116 text posts older than the 4 samples, so 120 in all: pages of 50, 50, and 20. They're
  // posted three to a second, so the first page ends partway through a second's posts.
  let addPosts = () =>
    app.run(
      Effect.gen(function* () {
        let sql = yield* SqlClient.SqlClient
        let rows = Array.from({ length: 116 }, (_, index) =>
          toPostRow({
            id: `p${String(index).padStart(9, '0')}`,
            type: 'text',
            date: new Date(Date.UTC(2020, 0, 1) - Math.floor(index / 3) * 1000)
              .toISOString()
              .replace('.000', ''),
            caption: `Post ${index}`,
          }),
        )
        yield* sql`insert into posts ${sql.insert(rows.map((row) => ({ ...row })))}`
      }).pipe(Effect.orDie),
    )
  let ids = (html: string) =>
    [...html.matchAll(/<a href="\/posts\/(\w+)" aria-hidden="true"/g)].map(([, id = '']) => id)
  let link = (html: string, rel: 'prev' | 'next') =>
    new RegExp(`href="([^"]+)" rel="${rel}"`).exec(html)?.[1]

  let canonical = (html: string) => capture(html, /<link rel="canonical" href="([^"]+)"/)
  let publish = (id: string, date: string) =>
    app.run(
      Effect.flatMap(SqlClient.SqlClient, (sql) => {
        let row = toPostRow({ id, type: 'text', date, caption: 'New' })
        return sql`insert into posts ${sql.insert({ ...row })}`
      }).pipe(Effect.orDie),
    )
  // The 51st post, which starts the second page, shares its second with the 50th.
  let second = '/?from=20191231235945-p000000046'

  it('keeps plain text out of Articles and shows both photos and videos in Media', async () => {
    let articles = await (await app.fetch('/articles')).text()
    expect(articles).toContain('No articles yet.')
    expect(ids(articles)).toEqual([])
    expect(articles).toContain('href="/articles" aria-current="page"')
    expect(canonical(articles)).toBe('https://example.com/articles')

    let media = await (await app.fetch('/media')).text()
    expect(ids(media)).toEqual(['drdp3ei6fd', 't83tytis1i', 'steq6e0rsh'])
    expect(media).toContain('href="/media" aria-current="page"')
    expect(canonical(media)).toBe('https://example.com/media')
    expect(media).toContain('<video ')
    expect(media).toContain('hike-1.jpg')

    let stale = await app.fetch('/media?from=19991231000000-0000000000')
    expect(stale.headers.get('Location')).toBe('/media')
    expect((await app.fetch('/articles?from=bad')).status).toBe(404)
  })

  it('counts just Markdown posts in both directions when paging through Articles', async () => {
    let rows = Array.from({ length: 51 }, (_, i) =>
      toPostRow({
        id: `a${String(i).padStart(9, '0')}`,
        type: 'markdown',
        date: '2026-10-15T10:00:00Z',
        markdown: `# Article ${i}\n\nSome **writing**.`,
      }),
    )
    await app.run(
      Effect.flatMap(
        SqlClient.SqlClient,
        (sql) => sql`insert into posts ${sql.insert(rows.map((row) => ({ ...row })))}`,
      ).pipe(Effect.orDie),
    )
    let first = await (await app.fetch('/articles')).text()
    expect(ids(first)).toEqual(
      rows
        .map((row) => row.id)
        .reverse()
        .slice(0, 50),
    )
    expect(first).toContain('<h2>Article 50</h2>')
    let older = defined(link(first, 'next'), 'older articles')
    expect(older).toBe('/articles?from=20261015100000-a000000000')
    let last = await (await app.fetch(older)).text()
    expect(ids(last)).toEqual(['a000000000'])
    expect(canonical(last)).toBe(`https://example.com${older}`)
    expect(link(last, 'prev')).toBe('/articles')
    expect(link(last, 'next')).toBeUndefined()
    expect(ids(await (await app.fetch('/media')).text())).toHaveLength(3)
    expect(ids(await (await app.fetch('/')).text()).slice(0, 3)).toEqual([
      'drdp3ei6fd',
      'xf6ddthtoo',
      'a000000050',
    ])
  })

  it('shows 50 posts a page, each at the URL of its first post', async () => {
    await addPosts()
    let all = (await posts()).map((post) => post.id)
    expect(all).toHaveLength(120)

    let home = await (await app.fetch('/')).text()
    expect(ids(home)).toEqual(all.slice(0, 50))
    expect(link(home, 'prev')).toBeUndefined()
    expect(link(home, 'next')).toBe(second)
    expect(home).toContain('Older posts')
    expect(home).not.toContain('Newer posts')

    let page2 = await (await app.fetch(second)).text()
    expect(ids(page2)).toEqual(all.slice(50, 100))
    expect(link(page2, 'prev')).toBe('/')
    expect(page2).toMatch(/<title>Older posts · Test Site<\/title>/)
    expect(canonical(page2)).toBe(`https://example.com${second}`)

    let page3 = await (await app.fetch(defined(link(page2, 'next'), 'an older page'))).text()
    expect(ids(page3)).toEqual(all.slice(100))
    expect(link(page3, 'next')).toBeUndefined()
    expect(page3).not.toContain('Older posts</a>')
    // On a feed that hasn't changed, back from the last page is the second, at the same URL.
    expect(link(page3, 'prev')).toBe(second)
  })

  it('has no links when every post fits on the home page', async () => {
    let home = await (await app.fetch('/')).text()
    expect(home).not.toContain('class="pagination"')
  })

  it('sends pages a cursor doesn’t lead to home, and rejects ones that aren’t cursors', async () => {
    await addPosts()
    // Nothing's at or below the oldest post's second, and nothing's above the newest post.
    for (let cursor of ['19991231000000-0000000000', '20991231000000-zzzzzzzzzz']) {
      let response = await app.fetch(`/?from=${cursor}`)
      expect(response.status).toBe(302)
      expect(response.headers.get('Location')).toBe('/')
    }
    for (let cursor of [
      'fc7p7vjhx6',
      '2026',
      '20191231235945-P000000046',
      // Times that don't exist, which would compare as text between real ones.
      '20200231000000-0000000000',
      '20260231259999-0000000000',
      '20191231240000-0000000000',
    ]) {
      expect((await app.fetch(`/?from=${cursor}`)).status).toBe(404)
    }
  })

  it('starts a page at the next post down once the cursor’s post is deleted, and says so', async () => {
    await addPosts()
    let before = ids(await (await app.fetch(second)).text())
    await app.run(
      Effect.flatMap(SqlClient.SqlClient, (sql) => sql`delete from posts where id = 'p000000046'`),
    )
    let saved = await (await app.fetch(second)).text()
    expect(ids(saved)[0]).toBe('p000000045')
    expect(ids(saved).slice(0, 49)).toEqual(before.slice(1))
    let next = '/?from=20191231235945-p000000045'
    expect(canonical(saved)).toBe(`https://example.com${next}`)
    expect(ids(await (await app.fetch(next)).text())).toEqual(ids(saved))
  })

  it('keeps a saved page’s posts after a new post, though the home page then repeats most of the newer page', async () => {
    await addPosts()
    let all = await posts()
    let ids50 = all.slice(0, 50).map((post) => post.id)
    await publish('new0000000', '2030-01-01T00:00:00Z')

    let page2 = await (await app.fetch(second)).text()
    expect(ids(page2)).toEqual(all.slice(50, 100).map((post) => post.id))
    // Newer is the 50 posts above it, which no longer fit on the home page, so it's a page of
    // its own.
    let newer = defined(link(page2, 'prev'), 'a newer page')
    expect(newer).toBe(`/?from=${formatCursor(defined(all[0], 'a post'))}`)
    let page1 = await (await app.fetch(newer)).text()
    expect(ids(page1)).toEqual(ids50)
    // Newer again is the home page: the new post, and 49 of those again.
    expect(link(page1, 'prev')).toBe('/')
    expect(ids(await (await app.fetch('/')).text())).toEqual(['new0000000', ...ids50.slice(0, 49)])
  })
})
