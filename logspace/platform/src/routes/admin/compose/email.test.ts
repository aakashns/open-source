// Emailing a new post to everyone subscribed, with Resend, which a fake network answers for: the
// post as its page shows it, in the app's styles, light or dark as the reader's system is.
import { afterAll, beforeEach, describe, expect, it } from 'bun:test'
import { Effect } from 'effect'
import { SqlClient } from 'effect/sql'

import { capture, defined, makeTestApp } from '../../../../test/app.ts'
import { SiteConfigCommands } from '../../../data/site/commands.ts'

const RESEND = 'https://api.resend.com/emails'

interface Sent {
  readonly to: string
  readonly subject: string
  readonly text: string
  readonly html: string
  readonly headers: Record<string, string>
}

// The emails Resend was asked to send, and the tests waiting for some. Resend refuses the
// addresses in `refused`, and asks for the next `throttled` emails to be sent more slowly.
let emails: Sent[] = []
let waiting: { count: number; resolve: () => void }[] = []
let refused = new Set<string>()
let throttled = 0
const sent = (count: number) =>
  new Promise<void>((resolve) => {
    waiting.push({ count, resolve })
    settle()
  })
const settle = () => {
  for (let wait of waiting.filter((wait) => emails.length >= wait.count)) wait.resolve()
  waiting = waiting.filter((wait) => emails.length < wait.count)
}

const app = makeTestApp(
  {},
  {
    network: {
      resolve: () => Promise.reject(new Error('Not expected')),
      fetch: async (url, init) => {
        if (url.href !== RESEND) throw new Error(`Not expected: ${url.href}`)
        let { to, subject, text, html, headers } = JSON.parse(await new Response(init.body).text())
        emails.push({ to: to[0], subject, text, html, headers })
        settle()
        if (refused.has(to[0])) return Response.json({ message: 'Refused' }, { status: 422 })
        if (throttled > 0) {
          throttled--
          return Response.json(
            { message: 'Too many requests' },
            { status: 429, headers: { 'retry-after': '0' } },
          )
        }
        return Response.json({ id: 'sent' })
      },
    },
  },
)

const subscribe = (...addresses: string[]) =>
  app.run(
    Effect.flatMap(SqlClient.SqlClient, (sql) =>
      Effect.forEach(
        addresses,
        (email, index) =>
          sql`insert into users ${sql.insert({
            id: crypto.randomUUID(),
            name: email,
            email,
            email_verified: 1,
            created_at: `2026-10-0${index + 1}T00:00:00.000Z`,
            updated_at: `2026-10-0${index + 1}T00:00:00.000Z`,
          })}`,
      ),
    ).pipe(Effect.orDie),
  )

const photo = (name: string) =>
  new File([Bun.file('test/content/posts/drdp3ei6fd/hike-1.jpg')], name, { type: 'image/jpeg' })
const composerPost = (path: string, fields: [string, string | File][]) => {
  let body = new FormData()
  for (let [name, value] of fields) body.append(name, value)
  return app.adminFetch(path, { method: 'POST', body })
}
const publish = async (fields: [string, string | File][]) => {
  let response = await composerPost('/admin/posts', fields)
  expect(response.status).toBe(303)
}

beforeEach(async () => {
  await app.seedDatabase()
  await app.seedMedia()
  await app.run(
    Effect.flatMap(SiteConfigCommands, (commands) =>
      commands.saveEmail({
        provider: 'resend',
        fromName: 'Test Site',
        from: 'news@example.com',
        replyTo: '',
        hourlyLimit: '1000',
        sesRegion: '',
        sesEndpoint: '',
        sesAccessKeyId: '',
        sesSecretAccessKey: '',
        resendApiKey: 're_test_key_abcd1234',
      }),
    ),
  )
  emails = []
  waiting = []
  refused = new Set()
  throttled = 0
})
afterAll(app.dispose)

describe('a new post', () => {
  it('uses the Markdown title and full post for email and RSS', async () => {
    await subscribe('reader@example.com')
    await publish([
      ['post_id', 'markdown01'],
      ['image_uploads', photo('map.jpg')],
      [
        'markdown',
        'Field *notes*\r\n\r\nThe **end**.\r\n\r\n![Peak](https://images.example/peak.jpg)\r\n\r\n[Yesterday](earlier)',
      ],
    ])
    await sent(1)
    let email = defined(emails[0], 'a message')
    expect(email.subject).toBe('Field notes')
    expect(email.text).toContain('Field notes\nThe end.\nPeak')
    expect(email.html).toContain('<img src="https://images.example/peak.jpg" alt="Peak"')
    expect(email.html).toMatch(
      /<img [^>]*style="[^"]*max-width: 100%; height: auto; border-radius: 8px/,
    )
    expect(email.html).toContain('<h1>Field <em>notes</em></h1><p>The <strong>end</strong>.</p>')
    let rss = await (await app.fetch('/rss.xml')).text()
    expect(email.html).toContain('href="https://example.com/posts/earlier"')
    expect(rss).toContain('href=&quot;https://example.com/posts/earlier&quot;')
    expect(rss).toContain('&lt;img src=&quot;https://images.example/peak.jpg&quot;')
    expect(email.html).toContain('<img src="https://example.com/posts/markdown01/map.jpg"')
    expect(rss).toContain('&lt;img src=&quot;https://example.com/posts/markdown01/map.jpg&quot;')
    expect(rss).toContain('<title>Field notes</title>')
    expect(rss).toContain('&lt;strong&gt;end&lt;/strong&gt;')
  })

  it('is emailed to each subscriber, as its page shows it, light or dark', async () => {
    await subscribe('ada@example.com', 'grace@example.com')
    let id = 'emailed001'
    await composerPost('/admin/posts/media', [
      ['post_id', id],
      ['image_uploads', photo('peak.jpg')],
    ])
    await publish([
      ['post_id', id],
      ['caption', 'Up top\n\nSee https://example.org'],
      ['photo', 'peak.jpg'],
    ])
    await sent(2)
    expect(emails.map((email) => email.to).toSorted()).toEqual([
      'ada@example.com',
      'grace@example.com',
    ])
    let [email] = emails
    let { subject, text, html, headers } = defined(email, 'an email')
    let unsubscribe = capture(text, /To unsubscribe: (\S+)\n/)
    expect(subject).toBe('Up top')
    expect(text).toBe(
      'Up top\nSee https://example.org\n\nhttps://example.com/posts/emailed001\n\n' +
        `To unsubscribe: ${unsubscribe}\nYou’re subscribed to Test Site (https://example.com).\n`,
    )
    // Each subscriber's own link to unsubscribe, in the footer, and for email apps' button.
    expect(unsubscribe).toMatch(/^https:\/\/example\.com\/unsubscribe\/[\w-]{36}\/[\w-]{22}$/)
    expect(html).toContain(
      `<p><a href="${unsubscribe}">Unsubscribe</a> · You’re subscribed to <a href="https://example.com">Test Site</a>.</p>`,
    )
    expect(headers).toEqual({
      'List-Unsubscribe': `<${unsubscribe}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    })
    let other = capture(defined(emails[1], 'another email').text, /To unsubscribe: (\S+)\n/)
    expect(other).not.toBe(unsubscribe)
    expect(html).toStartWith('<!DOCTYPE html><html lang="en">')
    expect(html).toContain('<meta name="color-scheme" content="light dark">')
    // The post comes first, with no header above it.
    expect(html).toMatch(/<body><main><article class="post-page">/)
    // Every URL is the site's full one.
    expect(html).toContain('<a href="https://example.com/posts/emailed001" class="permalink">')
    expect(html).toMatch(/<img src="https:\/\/example\.com\/posts\/emailed001\/peak\.jpg\?v=\w+"/)
    expect(html).toContain('srcset="https://example.com/posts/emailed001/peak.jpg?w=')
    // Kept to the email's width where email apps drop the stylesheet.
    expect(html).toContain('style="max-width: 100%; height: auto"')
    expect(html).toContain('<div class="caption" data-ignore><p>Up top</p>')
    // The theme's colors are light, and dark while the reader's system is.
    expect(html).toContain('--background:oklch(.985 0 0)')
    expect(html).toContain('@media (prefers-color-scheme:dark){:root{--background:oklch(.2 0 0);')
    expect(html).not.toContain('--background:light-dark(')
  })

  it('links the video preview to the post, with a text fallback without a poster', async () => {
    await subscribe('ada@example.com')
    for (let id of ['emailed006', 'emailed007']) {
      let clip = id === 'emailed006' ? Bun.file('test/content/posts/steq6e0rsh/flower.mp4') : 'v'
      let upload = await composerPost('/admin/posts/media', [
        ['post_id', id],
        ['video_upload', new File([clip], 'clip.mp4', { type: 'video/mp4' })],
      ])
      let fields: [string, string][] = [
        ['post_id', id],
        ['video', 'clip.mp4'],
      ]
      if (id === 'emailed006') {
        expect(await upload.text()).toContain('name="poster" value="poster.jpg"')
        fields.push(['poster', 'poster.jpg'])
      }
      await publish(fields)
    }
    await sent(2)
    let html = defined(
      emails.find((email) => email.text.includes('emailed006')),
      'video',
    ).html
    expect(html).not.toContain('<video')
    let url = capture(
      html,
      /<a href="https:\/\/example.com\/posts\/emailed006"><img src="https:\/\/example.com([^"]+)" alt="Watch video"/,
    ).replaceAll('&amp;', '&')
    expect(url).toEndWith('&format=play')
    let response = await app.fetch(url)
    expect(response.headers.get('content-type')).toContain('image/jpeg')
    let bytes = await response.bytes()
    expect((await new Bun.Image(bytes).metadata()).width).toBeGreaterThan(0)
    expect(
      emails.some((email) =>
        email.html.includes('<a href="https://example.com/posts/emailed007">▶ Watch video</a>'),
      ),
    ).toBe(true)
  })

  it('is emailed once: not when it’s edited, or posted again', async () => {
    await subscribe('ada@example.com')
    let fields: [string, string][] = [
      ['post_id', 'emailed002'],
      ['caption', 'First'],
    ]
    await publish(fields)
    await sent(1)
    await publish(fields)
    await publish([
      ['post_id', 'emailed002'],
      ['caption', 'First, edited'],
    ])
    await publish([
      ['post_id', 'emailed003'],
      ['caption', 'Second'],
    ])
    await sent(2)
    expect(emails.map((email) => email.subject)).toEqual(['First', 'Second'])
  })

  it('goes on to the next subscriber past one it can’t be sent to', async () => {
    await subscribe('ada@example.com', 'grace@example.com')
    // Newest first.
    refused.add('grace@example.com')
    await publish([
      ['post_id', 'emailed004'],
      ['caption', 'Hello'],
    ])
    await sent(2)
    expect(emails.map((email) => email.to)).toEqual(['grace@example.com', 'ada@example.com'])
  })

  it('is sent again to a subscriber when Resend asks for emails more slowly', async () => {
    await subscribe('ada@example.com', 'grace@example.com')
    throttled = 2
    await publish([
      ['post_id', 'emailed005'],
      ['caption', 'Hello'],
    ])
    await sent(4)
    expect(emails.map((email) => email.to)).toEqual([
      'grace@example.com',
      'grace@example.com',
      'grace@example.com',
      'ada@example.com',
    ])
  })
})
