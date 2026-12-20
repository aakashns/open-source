import type { Html } from '#jsx/jsx-runtime'
import { CaretLeftIcon, CaretRightIcon, RssIcon } from '../../components/icons.tsx'
import { Caption, POST_STYLES } from '../../components/post.tsx'
import { stylesheet } from '../../components/stylesheet.ts'

import { Button } from '../../components/ui/button.tsx'
import { renderCaption } from '../../data/posts/caption.ts'
import type { PostFeed } from '../../data/posts/post.ts'
import { getBannerSrcset, getSiteImageHref } from '../../data/site/site-images.ts'
import type { SiteConfig } from '../../data/site/site.ts'
import { urls } from '../../lib/urls.ts'
import { Feed, type FeedItem } from './feed.tsx'
import css from './page.css' with { type: 'text' }

export const HOME_PAGE_STYLES = POST_STYLES + stylesheet(css)

// The home page's banner, which spans the screen on phones and the column with its padding on
// wider screens (see .banner in page.css).
export const BANNER_IMAGE_SIZES = '(min-width: 38rem) 38rem, 100vw'

export const tabLabels = { home: 'All posts', articles: 'Articles', media: 'Media', about: 'About' }

export type HomeContent =
  | { tab: 'about' }
  | {
      tab: PostFeed
      items: readonly FeedItem[]
      newer?: string | undefined
      older?: string | undefined
    }

export function HomePage(props: { site: SiteConfig; subscribe: boolean } & HomeContent): Html {
  let { bannerImage, bannerImageAlt, heroHeading, heroSubheading, siteUrl } = props.site
  let srcset = bannerImage && getBannerSrcset(bannerImage)
  let tab = (name: keyof typeof tabLabels) => (
    <a href={urls[name]()} aria-current={props.tab === name ? 'page' : undefined}>
      <span>{tabLabels[name]}</span>
    </a>
  )
  return (
    <>
      {bannerImage ? (
        <img
          src={getSiteImageHref(bannerImage)}
          srcset={srcset || undefined}
          sizes={srcset ? BANNER_IMAGE_SIZES : undefined}
          alt={bannerImageAlt}
          width={bannerImage.width}
          height={bannerImage.height}
          fetchpriority="high"
          class="banner"
        />
      ) : null}
      <section class="intro">
        {heroHeading ? <h1>{heroHeading}</h1> : null}
        {heroSubheading ? <p>{heroSubheading}</p> : null}
        <div class="intro-actions">
          {props.subscribe ? <Button href={urls.subscribe()}>Subscribe</Button> : null}
          <Button href={urls.rss()} variant="outline">
            <RssIcon />
            RSS
          </Button>
        </div>
      </section>
      <nav class="feed-tabs" aria-label="Site sections">
        {tab('home')}
        {tab('articles')}
        {tab('media')}
        {props.site.aboutEnabled === 'on' ? tab('about') : null}
      </nav>
      {props.tab === 'about' ? (
        <article class="about">
          <Caption html={renderCaption(props.site.aboutText)} />
        </article>
      ) : props.items.length === 0 ? (
        <p class="empty-feed">{emptyFeed[props.tab]}</p>
      ) : (
        <Feed items={props.items} siteUrl={siteUrl} />
      )}
      {props.tab !== 'about' && (props.newer || props.older) ? (
        <nav aria-label="More posts" class="pagination">
          {props.newer ? (
            <Button href={props.newer} variant="outline" rel="prev">
              <CaretLeftIcon />
              Newer posts
            </Button>
          ) : null}
          {props.older ? (
            <Button href={props.older} variant="outline" rel="next" class="older">
              Older posts
              <CaretRightIcon />
            </Button>
          ) : null}
        </nav>
      ) : null}
    </>
  )
}

const emptyFeed = {
  home: 'No posts yet.',
  articles: 'No articles yet.',
  media: 'No photos or videos yet.',
}
