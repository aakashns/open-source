// The site's introduction and tabs, with a page of posts or the About text below.
import { Effect } from 'effect'
import { HttpRouter } from 'effect/http'

import { Document } from '../../components/document.tsx'
import { LinkPreviews } from '../../data/link-previews/link-previews.ts'
import { formatCursor, parseCursor, type PostFeed } from '../../data/posts/post.ts'
import { getPriorityImage } from '../../data/posts/presentation.ts'
import { PostQueries } from '../../data/posts/queries.ts'
import { configuredSite } from '../../data/site/queries.ts'
import { getBannerSrcset, getSiteImageHref } from '../../data/site/site-images.ts'
import { subscriptionsStatus } from '../../data/site/subscriptions.ts'
import { pageContext, pageResponse, requestUrl } from '../../lib/http/pages.ts'
import { notFound, redirect } from '../../lib/http/responses.ts'
import { urls } from '../../lib/urls.ts'
import {
  BANNER_IMAGE_SIZES,
  HOME_PAGE_STYLES,
  type HomeContent,
  HomePage,
  tabLabels,
} from './page.tsx'

const renderHome = Effect.fn('renderHome')(function* (content: HomeContent) {
  let site = yield* configuredSite
  let { tab } = content
  if (tab === 'about' && site.aboutEnabled !== 'on') return notFound()

  let page = yield* pageContext
  let subscriptions = yield* subscriptionsStatus
  let { bannerImage } = site
  let bannerSrcset = bannerImage && getBannerSrcset(bannerImage)
  let first = content.tab !== 'about' ? content.items[0]?.post : undefined
  let path = urls[tab]()
  let title = tab === 'home' ? undefined : tabLabels[tab]
  // A paginated URL follows its first post, even after the cursor's post was deleted.
  if (content.tab !== 'about' && content.newer && first) {
    path = urls.posts(path, formatCursor(first))
    title = title ? `Older posts · ${title}` : 'Older posts'
  }
  return pageResponse(
    page,
    <Document
      page={page}
      meta={{ path, title }}
      styles={HOME_PAGE_STYLES}
      preloadImage={
        bannerImage
          ? {
              href: getSiteImageHref(bannerImage),
              srcset: bannerSrcset || undefined,
              sizes: bannerSrcset ? BANNER_IMAGE_SIZES : undefined,
            }
          : first && getPriorityImage(first)
      }
    >
      <HomePage site={site} subscribe={subscriptions._tag === 'Open'} {...content} />
    </Document>,
  )
})

const showFeed = Effect.fn('showFeed')(function* (tab: PostFeed) {
  let { searchParams } = yield* requestUrl
  let from = searchParams.get('from')
  let cursor = from === null ? undefined : parseCursor(from)
  if (from !== null && !cursor) return notFound()
  let feed = yield* (yield* PostQueries).page(tab, cursor)
  let path = urls[tab]()
  if (!feed) return redirect(path)

  let previews = yield* LinkPreviews
  let items = yield* Effect.forEach(feed.posts, (post) =>
    Effect.map(previews.forPost(post), (preview) => ({ post, preview })),
  )
  return yield* renderHome({
    tab,
    items,
    newer:
      feed.newer === 'newest' ? path : feed.newer && urls.posts(path, formatCursor(feed.newer)),
    older: feed.older && urls.posts(path, formatCursor(feed.older)),
  })
})

export const IndexRoutes = HttpRouter.addAll([
  HttpRouter.route('GET', '/', showFeed('home')),
  HttpRouter.route('GET', '/articles', showFeed('articles')),
  HttpRouter.route('GET', '/media', showFeed('media')),
  HttpRouter.route('GET', '/about', renderHome({ tab: 'about' })),
])
