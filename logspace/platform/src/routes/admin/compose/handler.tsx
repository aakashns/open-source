// The composer, where posts are written, at /admin/posts/new, and edited, at /admin/posts/<id>/edit;
// and deleting posts.
//
// The composer works the same for both: the page holds the post, by its id, and nothing about it
// is saved until it's posted. As you write, Datastar posts the form, and gets HTML for parts of
// the page: the media when files are added or removed, the preview as you type, and a link's
// card once its page is fetched (see page.tsx for how it's kept to its link). Files chosen
// are saved under the post's id right away, with names of their own, so a published post's files
// don't change until it's saved. Posting is a plain form submission, which saves the post, new or
// published, and goes to it.
import { DateTime, Effect } from 'effect'
import { HttpRouter, HttpServerResponse } from 'effect/http'

import type { Html } from '#jsx/jsx-runtime'
import { LinkCard } from '../../../components/post.tsx'
import { BufferIntegration } from '../../../data/buffer/buffer.ts'
import { LinkPreviews } from '../../../data/link-previews/link-previews.ts'
import { getFirstLink } from '../../../data/posts/caption.ts'
import { PostCommands } from '../../../data/posts/commands.ts'
import { markdownImageNames } from '../../../data/posts/markdown.ts'
import { PostMedia } from '../../../data/posts/media.ts'
import { newPostId, type PostIssue, type PostRecord } from '../../../data/posts/post.ts'
import { PostQueries } from '../../../data/posts/queries.ts'
import { Substack } from '../../../data/substack/substack.ts'
import { SiteConfigQueries } from '../../../data/site/queries.ts'
import {
  MAX_UPLOAD_FILE_SIZE,
  MAX_UPLOAD_TOTAL_SIZE,
  megabytes,
  readForm,
} from '../../../lib/http/forms.ts'
import { param, requestUrl } from '../../../lib/http/pages.ts'
import { fileResponse, notFound, redirect, textResponse } from '../../../lib/http/responses.ts'
import { urls } from '../../../lib/urls.ts'
import { firstFrame } from '../../../lib/video.ts'
import { adminOnly, adminPage, message } from '../admin.tsx'
import { newPostEmail } from './email.tsx'
import { composePost, composeValues, readComposeForm, type ComposeValues } from './form.ts'
import {
  COMPOSE_PAGE_STYLES,
  COMPOSER_IDS,
  ComposePage,
  ComposerChannels,
  ComposerIssues,
  ShareResults,
  ComposerMedia,
  ComposerPreview,
  ComposerTools,
} from './page.tsx'

const postNotFound = message(
  'Post not found',
  <>
    There’s no post with this id. <a href={urls.admin.posts()}>See all posts</a>
  </>,
  404,
)

// Parts of the composer for Datastar to replace, by id, or with `inner`, to morph the inside of,
// as server-sent events.
const patch = (...patches: [id: string, html: Html, mode?: 'inner'][]) =>
  HttpServerResponse.text(
    patches
      .map(
        ([id, html, mode = 'replace']) =>
          `event: datastar-patch-elements\ndata: selector #${id}\ndata: mode ${mode}\n` +
          html.value
            .split(/\r\n?|\n/)
            .map((line) => `data: elements ${line}\n`)
            .join('') +
          '\n',
      )
      .join(''),
    { contentType: 'text/event-stream' },
  )

// A submitted composer, its post as it's published, if it is, and its loading link card, if any.
const readComposer = Effect.gen(function* () {
  let formData = yield* readForm()
  let id = String(formData.get('post_id') ?? '').trim()
  let posts = yield* PostQueries
  let published = yield* posts.findRecord(id)
  let cardId = formData.get('link_card')
  let cardUrl = formData.get('link_card_url')
  let linkCard =
    typeof cardId === 'string' && LINK_CARD_ID.test(cardId) && typeof cardUrl === 'string'
      ? { id: cardId, url: cardUrl }
      : undefined
  let stored = yield* posts.fileNames(id)
  let form = readComposeForm(formData, id, stored)
  let video = form.uploads.find((upload) => upload.name === form.values.video)
  if (video && !form.values.poster && !form.issues.length) {
    let poster = yield* firstFrame(video.file)
    if (poster) {
      formData.set('image_uploads', poster)
      form = readComposeForm(formData, id, stored)
    }
  }
  let ids = (field: string) => formData.getAll(field).filter((value) => typeof value === 'string')
  let buffer = {
    selected: ids('buffer'),
    remembered: ids('buffer_remember'),
    blocked: ids('buffer_blocked'),
  }
  return {
    ...form,
    values: { ...form.values, buffer, substack: ids('substack')[0] ?? '' },
    published,
    linkCard,
  }
})

// Loading link cards' ids, which are put in a CSS selector, so nothing else is taken.
const LINK_CARD_ID = /^link-card-[0-9a-f-]{36}$/
type LinkCardRef = { id: string; url: string }

// The post the composer makes: published now, in UTC, to the second, or an edit.
const composed = (values: ComposeValues, published: PostRecord | undefined) =>
  Effect.map(DateTime.now, (now) =>
    composePost(values, DateTime.formatIso(now).slice(0, 19) + 'Z', published),
  )

// The composer for `values`, with its post as it'd be saved now. A link still loading keeps the
// card it had, if it's the same link.
const composerProps = (
  values: ComposeValues,
  published: PostRecord | undefined,
  issues?: readonly PostIssue[],
  linkCard?: LinkCardRef,
  previewOnly = false,
) =>
  Effect.gen(function* () {
    let record = yield* composed(values, published)
    let post = yield* (yield* PostQueries).preview(record)
    let { siteUrl = '', buffer } = yield* (yield* SiteConfigQueries).saved
    let linkPreview = yield* (yield* LinkPreviews).forPost(post)
    let linkCardId = !linkPreview?.loading
      ? undefined
      : linkCard?.url === linkPreview.url
        ? linkCard.id
        : `link-card-${crypto.randomUUID()}`
    return {
      values,
      post,
      linkPreview,
      linkCardId,
      siteUrl,
      receipts:
        published && !previewOnly
          ? yield* (yield* BufferIntegration).receipts(published.id)
          : undefined,
      channels:
        !previewOnly && !published && buffer
          ? yield* (yield* BufferIntegration).destinations(buffer, record, siteUrl)
          : undefined,
      issues,
      published: published !== undefined,
    }
  })

const composePage = (
  values: ComposeValues,
  published: PostRecord | undefined,
  issues?: readonly PostIssue[],
) =>
  Effect.gen(function* () {
    let props = yield* composerProps(values, published, issues)
    let status = published ? {} : yield* checkIntegrations
    return yield* adminPage(
      published ? 'Edit Post' : 'New Post',
      <ComposePage {...props} {...status} />,
      {
        styles: COMPOSE_PAGE_STYLES,
        status: issues ? 400 : 200,
      },
    )
  })

// Only full page loads wait for these reads. Typing, toggling Markdown and uploading
// media never need a network round trip to either provider.
const checkIntegrations = Effect.gen(function* () {
  let { buffer, substack } = yield* (yield* SiteConfigQueries).saved
  let bufferApi = yield* BufferIntegration
  let articles = yield* Substack
  return yield* Effect.all(
    {
      bufferStatus: buffer
        ? bufferApi.check(buffer).pipe(
            Effect.timeout('2500 millis'),
            Effect.match({
              onSuccess: (blocked) => ({
                blocked,
                error: blocked.length
                  ? 'Some Buffer channels need attention.'
                  : !buffer.channels.length
                    ? 'No Buffer channels connected.'
                    : undefined,
              }),
              onFailure: (error) => ({
                blocked: buffer.channels.map((c) => c.id),
                error: error._tag === 'TimeoutError' ? 'Buffer check timed out.' : error.message,
              }),
            }),
          )
        : Effect.succeed(undefined),
      article: substack
        ? articles.check(substack).pipe(
            Effect.timeout('2500 millis'),
            Effect.match({
              onSuccess: () => undefined,
              onFailure: (error) =>
                error._tag === 'TimeoutError' ? 'Substack check timed out.' : error.message,
            }),
            Effect.map((error) => ({
              name: substack.subdomain ?? '',
              id: substack.publicationId?.toString() ?? '',
              error,
            })),
          )
        : Effect.succeed(undefined),
    },
    { concurrency: 2 },
  )
})

const compose = adminOnly(() =>
  composePage({ id: newPostId(), caption: '', photos: [] }, undefined),
)

const editPost = adminOnly(() =>
  Effect.gen(function* () {
    let published = yield* (yield* PostQueries).findRecord(yield* param('id'))
    if (!published) return yield* postNotFound
    return yield* composePage(composeValues(published), published)
  }),
)

// Files chosen are saved right away, and the media and preview are shown with them. The toolbar
// is sent again too, so its file inputs start empty. A file taken out is only left out of the
// form: saving the post removes it, and so does closing the composer (discardComposer).
const updateComposerMedia = adminOnly(() =>
  Effect.gen(function* () {
    let { values, uploads, issues, published, linkCard, markdownAppend } = yield* readComposer
    let rejected = yield* (yield* PostCommands).upload(values.id, uploads).pipe(
      Effect.as([]),
      Effect.catchTag('PostRejected', (error) => Effect.succeed(error.issues)),
    )
    // Appending to the current text triggers a fresh preview, including any edits made
    // while uploading. Reset the picker before that preview posts the form again.
    if (markdownAppend !== undefined) {
      return patch(
        [COMPOSER_IDS.issues, <ComposerIssues issues={[...issues, ...rejected]} />],
        [
          COMPOSER_IDS.tools,
          <ComposerTools markdown append={rejected.length ? '' : markdownAppend} />,
        ],
      )
    }
    if (rejected.length > 0) {
      let unsaved = new Set(uploads.map((upload) => upload.name))
      let saved = (file: string | undefined) => (file && unsaved.has(file) ? undefined : file)
      values = {
        ...values,
        photos: values.photos.filter((file) => !unsaved.has(file)),
        video: saved(values.video),
        poster: saved(values.poster),
      }
    }
    let props = yield* composerProps(values, published, [...issues, ...rejected], linkCard)
    return patch(
      [COMPOSER_IDS.issues, <ComposerIssues issues={props.issues} />],
      [COMPOSER_IDS.media, <ComposerMedia {...props} />],
      [COMPOSER_IDS.tools, <ComposerTools />],
      [COMPOSER_IDS.channels, <ComposerChannels {...props} />],
      [COMPOSER_IDS.preview, <ComposerPreview {...props} />, 'inner'],
    )
  }).pipe(
    Effect.catchTag('UploadTooLarge', () =>
      Effect.succeed(
        patch(
          [COMPOSER_IDS.issues, <ComposerIssues issues={[{ message: COMPOSER_TOO_LARGE }]} />],
          [COMPOSER_IDS.tools, <ComposerTools />],
        ),
      ),
    ),
  ),
)

const COMPOSER_TOO_LARGE =
  `That’s too big to upload: files can be up to ${megabytes(MAX_UPLOAD_FILE_SIZE)} each, and ` +
  `${megabytes(MAX_UPLOAD_TOTAL_SIZE)} at once. Choose fewer or smaller files.`

// The preview, for what's typed. The composer doesn't ask for one while files are uploading.
const previewComposer = adminOnly(() =>
  Effect.gen(function* () {
    let { values, published, linkCard } = yield* readComposer
    return patch([
      COMPOSER_IDS.preview,
      <ComposerPreview {...yield* composerProps(values, published, undefined, linkCard, true)} />,
      'inner',
    ])
  }),
)

// A loading link card's finished card, which replaces it, if it's still there.
const linkCard = adminOnly(() =>
  Effect.gen(function* () {
    let { searchParams } = yield* requestUrl
    let id = searchParams.get('id') ?? ''
    let url = searchParams.get('url') ?? ''
    if (!LINK_CARD_ID.test(id) || getFirstLink(url) !== url) {
      return textResponse('Bad Request', 400)
    }
    let card = yield* (yield* LinkPreviews).card(url)
    return patch([id, <LinkCard preview={card} />])
  }),
)

// Then the browser goes to the post, or it's shown what's wrong. A post with nothing in it isn't
// saved, unless files chosen with it were refused, which the composer says instead. A new post's
// form posted twice saves the same post again.
const saveComposer = adminOnly(() =>
  Effect.gen(function* () {
    let { values, uploads, issues, published } = yield* readComposer
    let post = yield* composed(values, published)
    // Publish only files the finished post uses. Unused uploads stay private and are cleaned up.
    if (post.type === 'markdown' && post.images) {
      let used = markdownImageNames(post.markdown)
      post = { ...post, images: post.images.filter((name) => used.has(name)) }
    }
    if (post.type === 'text' && post.caption === '' && issues.length === 0) {
      let empty = [{ message: 'Write something, or add photos or a video.' }]
      return yield* composePage(values, published, empty)
    }
    return yield* (yield* PostCommands)
      .save(
        {
          post,
          uploads,
          issues,
          bufferChannels: values.buffer.selected,
          substack: values.substack,
        },
        newPostEmail,
      )
      .pipe(
        Effect.as(redirect(urls.post(values.id), 303)),
        Effect.catchTag('PostRejected', (rejected) =>
          composePage(values, published, rejected.issues),
        ),
      )
  }),
)

// The composer's ×: what it uploaded goes, and the browser goes back to the list of posts. A tab
// closed instead leaves its uploads in storage, unserved.
const discardComposer = adminOnly(() =>
  Effect.gen(function* () {
    let id = (yield* readForm()).get('post_id')
    yield* (yield* PostCommands).discard(typeof id === 'string' ? id.trim() : '')
    return redirect(urls.admin.posts(), 303)
  }),
)

const deletePost = adminOnly(() =>
  Effect.gen(function* () {
    return yield* (yield* PostCommands).delete(yield* param('id')).pipe(
      Effect.as(redirect(urls.admin.posts(), 303)),
      Effect.catchTag('PostNotFound', () => postNotFound),
    )
  }),
)

// A post's file for the composer, whether it's published or not.
const postFile = adminOnly(() =>
  Effect.gen(function* () {
    let id = yield* param('id')
    let name = yield* param('file')
    let { searchParams } = yield* requestUrl
    let version = searchParams.get('v')
    let width = searchParams.get('w')
    let media = yield* PostMedia
    let file =
      version !== null && width !== null
        ? yield* media.resized(id, name, Number(width), version, { unpublished: true })
        : yield* media.original(id, name, { unpublished: true })
    return file ? yield* fileResponse(file, 'no-store') : notFound()
  }),
)

// Only the /admin path receives the session cookie. The public post never includes receipts.
const shareResults = adminOnly(() =>
  Effect.gen(function* () {
    let id = yield* param('id')
    let receipts = yield* (yield* BufferIntegration).receipts(id)
    return patch(['share-results', <ShareResults id={id} receipts={receipts} />])
  }),
)

export const ComposeRoutes = HttpRouter.addAll([
  HttpRouter.route('GET', '/admin/posts/:id/buffer', shareResults),
  HttpRouter.route('GET', '/admin/posts/new', compose),
  HttpRouter.route('GET', '/admin/posts/:id/edit', editPost),
  HttpRouter.route('POST', '/admin/posts', saveComposer),
  HttpRouter.route('POST', '/admin/posts/discard', discardComposer),
  HttpRouter.route('POST', '/admin/posts/media', updateComposerMedia),
  HttpRouter.route('POST', '/admin/posts/preview', previewComposer),
  HttpRouter.route('GET', '/admin/posts/link-card', linkCard),
  HttpRouter.route('GET', '/admin/posts/:id/files/:file', postFile),
  HttpRouter.route('POST', '/admin/posts/:id/delete', deletePost),
])
