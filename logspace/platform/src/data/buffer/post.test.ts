import { expect, it } from 'bun:test'
import { Effect, Fiber } from 'effect'
import { HttpClient, HttpClientResponse } from 'effect/http'
import { TestClock } from 'effect/testing'
import twitterText from 'twitter-text'

import { channel, success } from '../../../test/buffer.ts'
import { bufferApi } from './api.ts'
import { shareFiles, shareInput, shareText, socialLink, unavailable } from './post.ts'

const base = { id: 'testpost01', date: '2026-11-27T00:00:00Z' }
const site = 'https://example.com'
const url = site + '/posts/testpost01'
const text = (caption: string) => ({ ...base, type: 'text', caption }) as const
const twitter = channel('twitter')
const instagram = channel('instagram')
const notes = channel('substack')

it('keeps text that fits, with X weighting, and excerpts long posts around graphemes', () => {
  let fits = '🌻'.repeat(128) + ' https://example.com/' + 'a'.repeat(200)
  expect(shareText(twitter, text(fits), url)).toBe(fits)
  let long = '東京🌻'.repeat(100)
  let excerpt = shareText(twitter, text(long), url)
  expect(excerpt).toStartWith('東京🌻')
  expect(excerpt).toEndWith('…\n\n' + url)
  expect(excerpt.isWellFormed()).toBe(true)
  expect(twitterText.parseTweet(excerpt).weightedLength).toBeLessThanOrEqual(280)
  expect(
    shareText({ ...twitter, metadata: { subscriptionType: 'Premium' } }, text(long), url),
  ).toBe(long)
  let caption = shareText(instagram, text('abc\n'.repeat(500)), url)
  expect(caption.replaceAll('\n', '\r\n').length).toBeLessThanOrEqual(2200)
  expect(caption).toEndWith(url)
  let note = shareText(notes, text('🍎'.repeat(5100)), url)
  expect(note.length).toBeLessThanOrEqual(10000)
  expect(note.isWellFormed()).toBe(true)
  expect(note).toEndWith(url)
})

it('uses a video asset without the poster, and distinguishes Reels from gallery posts', () => {
  let video = {
    ...base,
    type: 'video',
    video: { file: 'clip #1.mp4', poster: 'poster.jpg' },
  } as const
  expect(shareFiles(video, site)).toEqual([
    { filename: 'clip #1.mp4', url: url + '/clip%20%231.mp4' },
  ])
  expect(shareInput(instagram, video, site, ['video-id'])).toEqual({
    channelId: instagram.id,
    mode: 'shareNow',
    schedulingType: 'automatic',
    text: '',
    assets: [{ video: { id: 'video-id' } }],
    metadata: { instagram: { type: 'reel', shouldShareToFeed: true } },
  })
  expect(unavailable(notes, { ...video, video: { file: 'clip.webm' } })).toContain('MP4')
  let photo = { file: 'a.jpg', alt: 'A' }
  let gallery = { ...base, type: 'photos', photos: [photo, photo, photo, photo, photo] } as const
  expect(unavailable(twitter, gallery)).toContain('4 images')
  expect(unavailable(notes, gallery)).toBeUndefined()
  expect(unavailable(instagram, gallery, 800 / 300)).toContain('3:4')
  expect(unavailable(instagram, text('hello'))).toContain('photo or video')
  expect(unavailable(channel('linkedin'))).toContain('Not supported')
})

it('only links to HTTPS posts on the matching social network', () => {
  for (let invalid of [
    null,
    'javascript:alert(1)',
    'http://x.com/a',
    'https://x.com.evil.test/',
    'https://evil.test@x.com/a',
    'https://instagram.com/p/1',
  ]) {
    expect(socialLink('twitter', invalid)).toBeNull()
  }
  for (let [service, href] of [
    ['twitter', 'https://twitter.com/mira/status/123'],
    ['instagram', 'https://www.instagram.com/p/example/'],
    ['substack', 'https://substack.com/@mira/note/c-123'],
  ] as const)
    expect(socialLink(service, href)).toBe(href)
})

it('checks delivery of an accepted post without issuing a second mutation', async () => {
  let calls = 0
  let client = HttpClient.make((request) => {
    let data =
      ++calls === 1
        ? success('sending')
        : {
            post: {
              id: 'remote-post',
              status: 'error',
              externalLink: null,
              error: { message: 'Channel disconnected' },
            },
          }
    return Effect.succeed(HttpClientResponse.fromWeb(request, Response.json({ data })))
  })
  let api = bufferApi(client, 'mock-key')
  let failure = await Effect.runPromise(
    Effect.gen(function* () {
      let fiber = yield* Effect.forkChild(
        Effect.flip(api.publish(shareInput(notes, text('Hello'), site, []))),
      )
      yield* TestClock.adjust('2 seconds')
      return yield* Fiber.join(fiber)
    }).pipe(Effect.provide(TestClock.layer())),
  )
  expect(failure.message).toBe('Channel disconnected')
  expect(calls).toBe(2)
})

it('reads the public link when Buffer supplies it after delivery', async () => {
  let calls = 0
  let client = HttpClient.make((request) => {
    let { createPost } = success('sent', 'instagram-id')
    let data =
      ++calls === 1
        ? { createPost: { ...createPost, post: { ...createPost.post, externalLink: null } } }
        : { post: createPost.post }
    return Effect.succeed(HttpClientResponse.fromWeb(request, Response.json({ data })))
  })
  let api = bufferApi(client, 'mock-key')
  let delivery = await Effect.runPromise(
    Effect.gen(function* () {
      let fiber = yield* Effect.forkChild(
        api.publish(shareInput(instagram, text('Hello'), site, ['photo'])),
      )
      yield* TestClock.adjust('2 seconds')
      return yield* Fiber.join(fiber)
    }).pipe(Effect.provide(TestClock.layer())),
  )
  expect(delivery).toEqual({
    result: 'Published',
    externalLink: 'https://www.instagram.com/p/example/',
  })
  expect(calls).toBe(2)
})

it('waits for processing media and preserves gallery order when Buffer returns reversed IDs', async () => {
  let calls = 0
  let client = HttpClient.make((request) => {
    calls++
    let response =
      calls <= 2
        ? Response.json({ id: String(calls), status: 'processing' }, { status: 202 })
        : Response.json({
            data: {
              assets: { edges: ['2', '1'].map((id) => ({ node: { id, status: 'ready' } })) },
            },
          })
    return Effect.succeed(HttpClientResponse.fromWeb(request, response))
  })
  let api = bufferApi(client, 'mock-key')
  let ids = await Effect.runPromise(
    Effect.gen(function* () {
      let fiber = yield* Effect.forkChild(
        api.prepare(
          'org',
          ['a.jpg', 'b.jpg'].map((filename) => ({ filename, url: url + '/' + filename })),
        ),
      )
      yield* TestClock.adjust('5 seconds')
      return yield* Fiber.join(fiber)
    }).pipe(Effect.provide(TestClock.layer())),
  )
  expect(ids).toEqual(['1', '2'])
  expect(calls).toBe(3)
})
