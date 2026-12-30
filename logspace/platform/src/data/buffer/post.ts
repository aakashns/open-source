// Buffer counts X's weighted characters, Instagram line breaks twice and Substack UTF-16 units.
// https://developers.buffer.com/guides/character-limits.html
import twitterText from 'twitter-text'

import { urls } from '../../lib/urls.ts'
import { markdownText } from '../posts/markdown.ts'
import type { PostRecord } from '../posts/post.ts'
import type { BufferChannel } from '../site/site.ts'

const platforms = new Map(
  Object.entries({
    twitter: {
      label: 'X (Twitter)',
      domains: ['x.com', 'twitter.com'],
      photos: 4,
      limit: 280,
      length: (s: string) => twitterText.parseTweet(s).weightedLength,
    },
    instagram: {
      label: 'Instagram',
      domains: ['instagram.com'],
      photos: 20,
      limit: 2200,
      length: (s: string) => s.replaceAll('\n', '\r\n').length,
    },
    substack: {
      label: 'Substack Notes',
      domains: ['substack.com'],
      photos: 6,
      limit: 10000,
      length: (s: string) => s.length,
    },
  }),
)

export function platformLabel(service: string) {
  if (service === 'substack-article') return 'Substack'
  return platforms.get(service)?.label ?? service
}

// Only publish links to the destination service, never Buffer's dashboard or arbitrary URLs.
export function socialLink(service: string, value: string | null) {
  let url = value && URL.parse(value)
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return null
  let matches = platforms
    .get(service)
    ?.domains.some((domain) => url.hostname === domain || url.hostname.endsWith('.' + domain))
  return matches ? url.href : null
}

// Check both when showing the choices and when sending. Never drop part of a gallery.
export function unavailable(
  channel: BufferChannel,
  post?: PostRecord,
  ratio?: number,
): string | undefined {
  if (channel.isDisconnected) return 'Disconnected in Buffer'
  if (channel.isLocked) return 'Locked in Buffer'
  let target = platforms.get(channel.service)
  if (!target) return 'Not supported yet'
  let instagram = channel.service === 'instagram'
  if (instagram && channel.type === 'profile') return 'Requires a Business or Creator account'
  if (!post) return
  if (post.type === 'video') {
    if (!/\.(mp4|mov|m4v)$/i.test(post.video.file)) return 'Use an MP4 or MOV video'
  } else if (post.type === 'photos') {
    if (post.photos.length > target.photos) return `Up to ${target.photos} images`
    if (
      post.photos.some(({ file }) => !/\.(jpe?g|jfif|png|webp|gif|heic|heif|hif|avif)$/i.test(file))
    )
      return 'Unsupported image format'
    if (
      channel.service === 'twitter' &&
      post.photos.length > 1 &&
      post.photos.some(({ file }) => /\.gif$/i.test(file))
    )
      return 'A GIF must be the only image'
    if (instagram && ratio && (ratio < 0.75 || ratio > 1.91))
      return 'First image must be between 3:4 and 1.91:1'
  } else if (instagram) return 'Add a photo or video'
}

export function shareText(channel: BufferChannel, post: PostRecord, url: string) {
  let target = platforms.get(channel.service)
  if (!target) return ''
  let { length, limit } = target
  if (
    channel.service === 'twitter' &&
    /^(basic|premium|premium\+|premiumplus)$/i.test(channel.metadata?.subscriptionType ?? '')
  )
    limit = 25000
  const article = post.type === 'markdown'
  let text = article ? markdownText(post.markdown.split('\n', 1)[0] ?? '') : (post.caption ?? '')
  let full = article ? text + '\n\n' + url : text
  if (length(full) <= limit) return full

  // Find a prefix that fits with the link, without splitting a grapheme or a word near the end.
  let suffix = '…\n\n' + url
  let low = 0
  let high = text.length
  while (low < high) {
    let mid = Math.ceil((low + high) / 2)
    if (length(text.slice(0, mid) + suffix) <= limit) low = mid
    else high = mid - 1
  }
  let end = new Intl.Segmenter().segment(text).containing(low)?.index ?? low
  let excerpt = text.slice(0, end)
  if (/\S/.test(text.charAt(end))) excerpt = excerpt.replace(/\s+\S{1,30}$/, '')
  excerpt = excerpt.trimEnd()
  return excerpt && length(excerpt + suffix) <= limit ? excerpt + suffix : url
}

export function shareFiles(post: PostRecord, siteUrl: string) {
  let files =
    post.type === 'photos'
      ? post.photos.map((photo) => photo.file)
      : post.type === 'video'
        ? [post.video.file]
        : []
  return files.map((filename) => ({ filename, url: siteUrl + urls.postFile(post.id, filename) }))
}

export function shareInput(
  channel: BufferChannel,
  post: PostRecord,
  siteUrl: string,
  assetIds: readonly string[],
) {
  let assets = assetIds.map((id) => (post.type === 'video' ? { video: { id } } : { image: { id } }))
  return {
    channelId: channel.id,
    schedulingType: 'automatic',
    mode: 'shareNow',
    text: shareText(channel, post, siteUrl + urls.post(post.id)),
    assets,
    ...(channel.service === 'instagram' && {
      metadata: {
        instagram: { type: post.type === 'video' ? 'reel' : 'post', shouldShareToFeed: true },
      },
    }),
  }
}
