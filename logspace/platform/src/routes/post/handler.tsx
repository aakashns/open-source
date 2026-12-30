// A post's page, and its files.
import { Effect } from 'effect'
import { HttpRouter, HttpServerResponse } from 'effect/http'

import { Document } from '../../components/document.tsx'
import { BufferIntegration } from '../../data/buffer/buffer.ts'
import { LinkPreviews } from '../../data/link-previews/link-previews.ts'
import { PostMedia } from '../../data/posts/media.ts'
import { isPostId } from '../../data/posts/post.ts'
import { getPostMeta, getPriorityImage } from '../../data/posts/presentation.ts'
import { PostQueries } from '../../data/posts/queries.ts'
import { configuredSite } from '../../data/site/queries.ts'
import { pageContext, pageResponse, param, requestUrl } from '../../lib/http/pages.ts'
import { fileResponse, IMMUTABLE, notFound, needsWebpFallback } from '../../lib/http/responses.ts'
import { POST_PAGE_STYLES, PostNotFound, PostPage, SocialLinks } from './page.tsx'

// Only confirmed destination URLs leave the admin. Pending posts refresh this fragment
// until the background task finishes, without making further requests to Buffer.
const socialLinks = Effect.fn('socialLinks')(function* (id: string) {
  let rows = yield* (yield* BufferIntegration).receipts(id)
  let links = rows.flatMap(({ service, external_link }) =>
    external_link ? [{ service, href: external_link }] : [],
  )
  return <SocialLinks id={id} links={links} pending={rows.some((row) => row.result === null)} />
})

const refreshLinks = Effect.gen(function* () {
  let id = yield* param('id')
  if (!isPostId(id)) return notFound()
  return HttpServerResponse.text((yield* socialLinks(id)).value, {
    contentType: 'text/html; charset=utf-8',
    headers: { 'Datastar-Mode': 'replace', 'Cache-Control': 'no-store' },
  })
})

const showPost = Effect.gen(function* () {
  let page = yield* pageContext
  let post = yield* (yield* PostQueries).find(yield* param('id'))
  if (!post) {
    let { pathname } = yield* requestUrl
    return pageResponse(
      page,
      <Document
        page={page}
        meta={{ path: pathname, title: 'Post not found', noindex: true }}
        styles={POST_PAGE_STYLES}
      >
        <PostNotFound />
      </Document>,
      { status: 404 },
    )
  }
  let site = yield* configuredSite
  let links = yield* socialLinks(post.id)
  let preview = yield* (yield* LinkPreviews).forPost(post)
  return pageResponse(
    page,
    <Document
      page={page}
      meta={getPostMeta(post)}
      preloadImage={getPriorityImage(post)}
      styles={POST_PAGE_STYLES}
    >
      <PostPage links={links} post={post} siteUrl={site.siteUrl} preview={preview} />
    </Document>,
  )
})

// One of a post's files, served only once the post is published. Pages link to images with `v`,
// a hash of the image, and to resized copies with `w` as well (see ../../data/posts/presentation.ts).
// Those URLs change when the image does, so browsers can keep them for good. Other URLs, and ones
// with an old `v`, are revalidated after an hour, so replacing a file shows up soon.
const postFile = Effect.gen(function* () {
  let id = yield* param('id')
  let name = yield* param('file')
  let { searchParams } = yield* requestUrl
  let version = searchParams.get('v')
  let width = searchParams.get('w')
  let media = yield* PostMedia

  if (version !== null && width !== null) {
    let explicit = searchParams.get('format')
    let format = explicit ?? ((yield* needsWebpFallback) ? 'jpeg' : 'webp')
    if (format !== 'webp' && format !== 'jpeg' && format !== 'play') return notFound()
    let variant = yield* media.resized(id, name, Number(width), version, { format })
    return variant
      ? yield* fileResponse(variant, IMMUTABLE, explicit ? undefined : 'Accept')
      : notFound()
  }
  let file = yield* media.original(id, name)
  if (!file) return notFound()
  let current =
    version !== null && (yield* (yield* PostQueries).imageInfo(id, name))?.version === version
  return yield* fileResponse(file, current ? IMMUTABLE : 'public, max-age=3600')
})

export const PostRoutes = HttpRouter.addAll([
  HttpRouter.route('GET', '/posts/:id', showPost),
  HttpRouter.route('GET', '/posts/:id/social/links', refreshLinks),
  HttpRouter.route('GET', '/posts/:id/:file', postFile),
])
