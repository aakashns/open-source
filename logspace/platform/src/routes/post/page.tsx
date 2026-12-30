import type { Html } from '#jsx/jsx-runtime'

import { PlatformIcon } from '../../components/buffer.tsx'
import { Button } from '../../components/ui/button.tsx'
import { PostText, POST_STYLES, PostMedia, PostMeta } from '../../components/post.tsx'
import { stylesheet } from '../../components/stylesheet.ts'
import type { ShareReceipt } from '../../data/buffer/buffer.ts'
import { platformLabel } from '../../data/buffer/post.ts'
import type { LinkPreview, Post } from '../../data/posts/presentation.ts'
import { urls } from '../../lib/urls.ts'
import { PostActions } from './actions.tsx'
import css from './page.css' with { type: 'text' }

// For a post's page, and the page saying there's no post.
export const POST_PAGE_STYLES = POST_STYLES + stylesheet(css)

// A post on its own page.
export function PostPage(props: {
  admin: boolean
  post: Post
  links: Html
  siteUrl: string
  preview?: LinkPreview | undefined
}): Html {
  let { post, siteUrl, preview } = props
  return (
    <article class="post-page">
      <PostMeta
        post={post}
        siteUrl={siteUrl}
        actions={props.admin ? <PostActions id={post.id} siteUrl={siteUrl} /> : undefined}
      >
        {props.links}
      </PostMeta>
      <PostText post={post} siteUrl={siteUrl} />
      <PostMedia post={post} preview={preview} priority />
      <Button href={urls.home()} variant="ghost" size="sm" class="back-home">
        ← Back to Home
      </Button>
    </article>
  )
}

export function SocialLinks({
  id,
  rows,
  refresh = true,
}: {
  id: string
  rows: readonly ShareReceipt[]
  refresh?: boolean
}): Html {
  let pending = refresh && rows.some((row) => row.pending)
  let links = rows.flatMap(({ service, external_link, previous_link }) => {
    let href = external_link ?? previous_link
    return href ? [{ service, href }] : []
  })
  return (
    <span
      id="social-links"
      hidden={!links.length}
      {...(pending
        ? { 'data-src': urls.socialLinks(id), 'data-init__delay.1500ms': '@get(el.dataset.src)' }
        : {})}
    >
      {links.map(({ service, href }) => {
        let label = 'View on ' + platformLabel(service)
        return (
          <a href={href} aria-label={label} title={label} target="_blank" rel="noopener noreferrer">
            <PlatformIcon service={service} />
          </a>
        )
      })}
    </span>
  )
}

export function PostNotFound(): Html {
  return (
    <section class="post-page">
      <h1 class="page-title">Post not found</h1>
      <p>
        There’s no post at this address.{' '}
        <a href={urls.home()} class="text-link">
          See all posts
        </a>
      </p>
    </section>
  )
}
