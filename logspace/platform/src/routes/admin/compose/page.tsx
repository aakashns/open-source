// The composer uses one input for a plain caption or a Markdown post. Images go inline in
// Markdown or in a gallery with a caption. You can paste or drop them anywhere on the page.
// Below the toolbar, the preview follows along as you write.
//
// Datastar runs it with one-line attributes, like the buttons in ../controls.tsx. The parts the
// server re-renders have ids: the issues, media, and toolbar, which it replaces whole (so the
// file inputs start empty again), and the inside of the preview, which Datastar morphs into place
// (so its photos and video don't flicker as you type). `_uploading` is set by data-indicator on
// whatever is uploading; while it is, Post is off and the preview waits, since a preview posts the
// whole form, chosen files and all. Posting is the form's own submission, so without Datastar
// it's a plain form, whose files are uploaded when it's posted.
//
// A link whose page hasn't been fetched shows a loading card, which asks for the finished one on
// its own, so the rest of the preview needn't wait. Each loading card has an id of its own, which
// its finished card replaces. The preview posts the id back, so it's kept while the link is (and
// the card's request with it); a new link, or photos, take the card out, which cancels its
// request, and anything still on its way for it has nothing to replace.
import type { Array as Arr } from 'effect'

import type { Child, Html } from '#jsx/jsx-runtime'

import { BufferAccount, BUFFER_STYLES } from '../../../components/buffer.tsx'
import { Tooltip } from '../../../components/controls.tsx'
import { CloseIcon, ImageIcon, MarkdownIcon, VideoIcon } from '../../../components/icons.tsx'
import { PostText, LinkCard, POST_STYLES, PostMedia, PostMeta } from '../../../components/post.tsx'
import { stylesheet } from '../../../components/stylesheet.ts'
import { Button } from '../../../components/ui/button.tsx'
import { Checkbox, CHECKBOX_STYLES } from '../../../components/ui/checkbox.tsx'
import {
  DialogClose,
  DialogContent,
  DialogFooter,
  DIALOG_STYLES,
} from '../../../components/ui/dialog.tsx'
import type { Destination, ShareReceipt } from '../../../data/buffer/buffer.ts'
import type { PostIssue } from '../../../data/posts/post.ts'
import {
  FULL_WIDTH_IMAGE_SIZES,
  HALF_WIDTH_IMAGE_SIZES,
  type LinkPreview,
  type Photo,
  type Post,
  postPlainText,
  type Video,
} from '../../../data/posts/presentation.ts'
import { urls } from '../../../lib/urls.ts'
import type { ComposeValues } from './form.ts'
import css from './page.css' with { type: 'text' }

// The preview shows the post as its page does.
export const COMPOSE_PAGE_STYLES =
  POST_STYLES + CHECKBOX_STYLES + BUFFER_STYLES + DIALOG_STYLES + stylesheet(css)

export const COMPOSER_IDS = {
  channels: 'composer-channels',
  issues: 'composer-issues',
  media: 'composer-media',
  tools: 'composer-tools',
  preview: 'composer-preview',
}

export interface ComposerProps {
  readonly values: ComposeValues
  readonly receipts?: readonly ShareReceipt[] | undefined
  readonly bufferStatus?: { blocked: string[]; error: string | undefined } | undefined
  readonly article?: { name: string; id: string; error: string | undefined } | undefined
  readonly channels?: readonly Destination[] | undefined
  // The post as it'd be posted now, its files served from /admin.
  readonly post: Post
  readonly linkPreview?: LinkPreview | undefined
  // The loading link card's id, while it's loading.
  readonly linkCardId?: string | undefined
  readonly siteUrl: string
  readonly issues?: readonly PostIssue[] | undefined
  // Whether the post is published, so this is an edit.
  readonly published: boolean
}

const UPDATE_MEDIA = `@post('${urls.admin.postMedia()}', {contentType: 'form'})`
const PREVIEW = `@post('${urls.admin.postPreview()}', {contentType: 'form'})`
const LOAD_LINK_CARD = `@get(el.dataset.src, {requestCancellation: 'cleanup'})`
// Files pasted or dropped are put in the photo button's input and uploaded as if chosen with it,
// unless something is uploading. Text pasted or dropped has no files, so it's left alone, but a
// file dropped is kept from opening in the tab.
const UPLOAD_PASTE = `!$_uploading && (el.files = evt.clipboardData.files).length && (evt.preventDefault(), el.name = $_markdown ? 'pasted_images' : 'image_uploads', ${UPDATE_MEDIA})`
const UPLOAD_DROP = `!$_uploading && (el.files = evt.dataTransfer.files).length && ${UPDATE_MEDIA}`
const DRAGGING_FILES = `evt.dataTransfer.types.includes('Files')`
const ACCEPT_FILES = `${DRAGGING_FILES} && evt.preventDefault()`
const DROP_HANDLERS = {
  'data-on:paste__window': UPLOAD_PASTE,
  'data-on:dragover__window': ACCEPT_FILES,
  'data-on:drop__window': `${ACCEPT_FILES}; ${UPLOAD_DROP}`,
}

export function ComposePage(props: ComposerProps): Html {
  let { values, published } = props
  let markdown = values.markdown !== undefined
  return (
    <section class="admin-page">
      <div class="admin-heading">
        <h1 class="page-title">{published ? 'Edit Post' : 'New Post'}</h1>
        <CloseButton published={published} />
      </div>
      <form
        id={COMPOSER_FORM}
        method="post"
        action={urls.admin.savePost()}
        enctype="multipart/form-data"
        class="composer"
        data-signals={`{_markdown: ${markdown}}`}
      >
        <input type="hidden" name="post_id" value={values.id} />
        <WritingInput values={values} />
        <ComposerIssues issues={props.issues} />
        <ComposerMedia {...props} />
        <div class="composer-bar">
          <ComposerTools markdown={markdown} />
          <div class="actions">
            {/* Opens the dialog below with command/commandfor, which needs no JavaScript. */}
            {published ? (
              <button
                type="button"
                command="show-modal"
                commandfor={DELETE_DIALOG}
                class="destructive-button"
              >
                Delete
              </button>
            ) : null}
            <button type="submit" class="button post-button" data-attr:disabled="$_uploading">
              {published ? 'Save' : 'Post'}
            </button>
          </div>
        </div>
        <Destinations {...props} />
      </form>
      {props.receipts?.length ? <ShareResults id={values.id} receipts={props.receipts} /> : null}
      {published ? <DeleteDialog id={values.id} /> : null}
      <DropOverlay />
      <section aria-labelledby="preview-heading" class="composer-preview">
        <h2 id="preview-heading">Preview</h2>
        <div id={COMPOSER_IDS.preview} class="feed">
          <ComposerPreview {...props} />
        </div>
      </section>
    </section>
  )
}

const COMPOSER_FORM = 'composer'

// Says files dragged over the page can be dropped anywhere on it, while they're over it. It covers
// the page, and its insides don't take the pointer, so it's only left when the drag leaves the
// window or is cancelled. Not while something is uploading, since drops are ignored then.
function DropOverlay(): Html {
  return (
    <div
      hidden
      aria-hidden="true"
      class="drop-overlay"
      data-attr:hidden="!$_dragging"
      data-on:dragenter__window={`!$_uploading && ${DRAGGING_FILES} && ($_dragging = true)`}
      data-on:dragleave="$_dragging = false"
      data-on:drop__window="$_dragging = false"
    >
      <ImageIcon />
      <p>Drop photos to add them</p>
    </div>
  )
}

// Closes the composer, like a dialog's ×, back to the list of posts: a new post is discarded,
// and an edit's changes. It posts the composer's form to discard what was uploaded for it, so
// it's off while files upload.
function CloseButton(props: { published: boolean }): Html {
  let label = props.published ? 'Revert changes' : 'Discard post'
  return (
    <Tooltip label={label}>
      <button
        type="submit"
        form={COMPOSER_FORM}
        formaction={urls.admin.discardPost()}
        aria-label={label}
        class="nav-button"
        data-attr:disabled="$_uploading"
      >
        <CloseIcon />
      </button>
    </Tooltip>
  )
}

// Grows with what's typed (see .composer-text), like X's. While typing, the preview follows at
// most every 100 ms, and once more after the last keystroke; a newer preview cancels one still on
// its way. A modifier's dot can't be in a JSX attribute's name, so the handler is spread in.
function WritingInput({ values }: { values: ComposeValues }): Html {
  let markdown = values.markdown !== undefined
  return (
    <div class="composer-writing">
      {/* Outside the editable value, so even Select All and Delete leave the H1 marker. */}
      <span class="title-prefix" aria-hidden="true">
        #{' '}
      </span>
      <textarea
        id="writing"
        name={markdown ? 'markdown' : 'caption'}
        data-attr:name="$_markdown ? 'markdown' : 'caption'"
        rows={3}
        aria-label={markdown ? 'Markdown' : 'Caption'}
        data-attr:aria-label="$_markdown ? 'Markdown' : 'Caption'"
        placeholder={markdown ? 'Title' : 'What’s happening?'}
        data-attr:placeholder="$_markdown ? 'Title' : 'What’s happening?'"
        autofocus
        class="composer-text"
        {...{ 'data-on:input__throttle.100ms.trailing': `$_uploading || ${PREVIEW}` }}
      >
        {`\n${values.markdown ?? values.caption}`}
      </textarea>
    </div>
  )
}

// Why the post wasn't published, or why files weren't added.
export function ComposerIssues(props: { issues?: readonly PostIssue[] | undefined }): Html {
  let { issues = [] } = props
  return (
    <div id={COMPOSER_IDS.issues}>
      {issues.length > 0 ? (
        <div role="alert" class="alert">
          <ul>
            {issues.map((issue) => (
              <li>{issue.message}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

// The post's media with buttons to remove each, and the hidden fields that hold it.
export function ComposerMedia(props: ComposerProps): Html {
  let { values, post } = props
  return (
    <div
      id={COMPOSER_IDS.media}
      class="composer-media"
      data-signals={`{_hasMedia: ${post.type === 'photos' || post.type === 'video'}}`}
    >
      {post.type === 'photos' ? <PhotoTiles photos={post.photos} files={values.photos} /> : null}
      {post.type === 'video' && values.video ? (
        <VideoTile video={post.video} file={values.video} poster={values.poster} />
      ) : null}
      {values.photos.map((file) => (
        <input type="hidden" name="photo" value={file} />
      ))}
      {values.video ? <input type="hidden" name="video" value={values.video} /> : null}
      {values.poster ? <input type="hidden" name="poster" value={values.poster} /> : null}
    </div>
  )
}

// One photo shows at its own shape; more share a grid, as on X.
function PhotoTiles(props: {
  photos: Arr.NonEmptyReadonlyArray<Photo>
  files: readonly string[]
}): Html {
  let { photos, files } = props
  let sizes = photos.length === 1 ? FULL_WIDTH_IMAGE_SIZES : HALF_WIDTH_IMAGE_SIZES
  return (
    <div class="attachments" data-count={Math.min(photos.length, 4)}>
      {photos.map((photo, index) => {
        let file = files[index] ?? photo.alt
        return (
          <div class="attachment">
            <img
              src={photo.src}
              srcset={photo.srcset}
              sizes={photo.srcset ? sizes : undefined}
              alt={photo.alt}
              width={photo.width}
              height={photo.height}
            />
            <RemoveButton file={file} label={`Remove ${file}`} />
          </div>
        )
      })}
    </div>
  )
}

function VideoTile(props: { video: Video; file: string; poster?: string | undefined }): Html {
  let { video, file, poster } = props
  return (
    <div class="attachments" data-count="1">
      <div class="attachment">
        <video
          src={video.src}
          poster={video.poster}
          width={video.width}
          height={video.height}
          controls
          playsinline
          preload="metadata"
        />
        <RemoveButton file={file} label={`Remove ${file}`} />
      </div>
      {poster ? (
        <p class="muted attachment-note">
          Poster image: {poster} <RemoveButton file={poster} label="Remove it" text />
        </p>
      ) : (
        <p class="muted attachment-note">
          Without a poster image, phones show a black box until the video plays. Add one with the
          photo button.
        </p>
      )}
    </div>
  )
}

// Takes one file out of the post: a round × over its tile, or with `text`, the label as a link.
// It needs Datastar; without it, media can only be added.
function RemoveButton(props: { file: string; label: string; text?: boolean | undefined }): Html {
  let { file, label, text } = props
  return (
    <button
      type="button"
      name="remove"
      value={file}
      aria-label={text ? undefined : label}
      title={text ? undefined : label}
      class={text ? 'link-button' : 'remove-button'}
      data-on:click={UPDATE_MEDIA}
      data-indicator:_uploading
    >
      {text ? label : <CloseIcon />}
    </button>
  )
}

// Let Datastar update the field name before previewing. Dispatching input on the same field
// as typing cancels a pending preview of the old format.
const REFRESH_PREVIEW = `queueMicrotask(() => el.form.writing.dispatchEvent(new Event('input')))`
const TOGGLE_MARKDOWN = `$_markdown = !$_markdown; el.form.writing.focus(); ${REFRESH_PREVIEW}`
// Append to the live draft, preserving edits and the selection during the upload.
const APPEND_IMAGES = `const text = el.form.writing; text.setRangeText(el.dataset.append, text.value.length, text.value.length); ${REFRESH_PREVIEW}`

// The buttons that add media. They're the same for every post, so they can always be sent again
// to empty their file inputs: with a video, the photo button adds its poster, and the video
// button replaces it. Photos pasted or dropped go through the photo button.
export function ComposerTools({
  markdown = false,
  append,
}: {
  markdown?: boolean
  append?: string
}): Html {
  return (
    <div id={COMPOSER_IDS.tools} class="composer-tools">
      {append !== undefined ? (
        <input type="hidden" data-append={append} data-init={APPEND_IMAGES} />
      ) : null}
      <MediaPicker label="Add photos" name="image_uploads" accept="image/*" multiple takesDrops>
        <ImageIcon />
      </MediaPicker>
      <MediaPicker disabled={markdown} label="Add a video" name="video_upload" accept="video/*">
        <VideoIcon />
      </MediaPicker>
      <Tooltip label="Markdown">
        <button
          type="button"
          class="tool-button"
          aria-label="Markdown"
          aria-pressed={String(markdown)}
          disabled
          data-attr:aria-pressed="$_markdown ? 'true' : 'false'"
          data-attr:disabled="$_uploading || $_hasMedia"
          data-on:click={TOGGLE_MARKDOWN}
        >
          <MarkdownIcon />
        </button>
      </Tooltip>
      <span role="status" hidden class="uploading muted" data-attr:hidden="!$_uploading">
        <span class="spinner" aria-hidden="true" />
        Uploading…
      </span>
    </div>
  )
}

// An icon button that chooses files, which are uploaded right away.
function MediaPicker(props: {
  label: string
  name: string
  accept: string
  disabled?: boolean
  multiple?: boolean | undefined
  // Whether files pasted or dropped on the page are added with it.
  takesDrops?: boolean | undefined
  children: Child
}): Html {
  let { label, name, accept, multiple, takesDrops, children } = props
  return (
    <Tooltip label={label}>
      <label class="tool-button">
        {children}
        <input
          type="file"
          name={name}
          accept={accept}
          multiple={multiple}
          aria-label={label}
          class="visually-hidden"
          disabled={props.disabled}
          data-attr:disabled={takesDrops ? undefined : '$_markdown'}
          data-on:change={UPDATE_MEDIA}
          data-indicator:_uploading
          {...(takesDrops ? DROP_HANDLERS : {})}
        />
      </label>
    </Tooltip>
  )
}

// The post as the feed will show it.
export function ComposerPreview(props: ComposerProps): Html {
  let { post, linkPreview, linkCardId, siteUrl } = props
  if ((post.type === 'text' || post.type === 'markdown') && !postPlainText(post).trim()) {
    return <p class="muted composer-empty">Your post shows here as you write it.</p>
  }
  return (
    <article class="feed-post">
      <PostMeta post={post} siteUrl={siteUrl} />
      <PostText post={post} siteUrl={siteUrl} />
      {linkPreview && linkCardId ? (
        <LoadingLinkCard id={linkCardId} preview={linkPreview} />
      ) : (
        <PostMedia post={post} preview={linkPreview} />
      )}
    </article>
  )
}

// The link's domain, until its finished card replaces it. Its id and link are posted with the
// form, outside which it is.
function LoadingLinkCard(props: { id: string; preview: LinkPreview }): Html {
  let { id, preview } = props
  return (
    <LinkCard
      preview={preview}
      attributes={{
        id,
        'aria-busy': 'true',
        'data-src': urls.admin.linkCard(id, preview.url),
        'data-init': LOAD_LINK_CARD,
      }}
    >
      <input type="hidden" form={COMPOSER_FORM} name="link_card" value={id} />
      <input type="hidden" form={COMPOSER_FORM} name="link_card_url" value={preview.url} />
      <p>Loading link preview…</p>
    </LinkCard>
  )
}

const DELETE_DIALOG = 'delete-post'

// Deleting a post: a dialog to confirm, outside the composer's form, since forms can't nest.
function DeleteDialog(props: { id: string }): Html {
  return (
    <DialogContent
      id={DELETE_DIALOG}
      title="Delete this post?"
      description="It’s removed from the site right away, along with its media files, and this can’t be undone."
    >
      <form method="post" action={urls.admin.deletePost(props.id)}>
        <DialogFooter>
          <DialogClose dialog={DELETE_DIALOG} variant="outline" autofocus>
            Cancel
          </DialogClose>
          <Button type="submit" variant="destructive">
            Delete
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

function Destinations(props: ComposerProps) {
  let { article, bufferStatus, values } = props
  if (!article && !bufferStatus) return null
  let warning = (service: string, problem?: string) =>
    problem ? (
      <p role="alert" class="integration-warning">
        {problem}{' '}
        <a
          href={urls.admin.integrations() + '?manage=' + service + '#' + service + '-heading'}
          target="_blank"
          rel="noopener"
        >
          Manage
        </a>
      </p>
    ) : null
  return (
    <div class="buffer-list">
      {warning('buffer', bufferStatus?.error)}
      {warning('substack', article?.error)}
      <ComposerChannels {...props} />
      {article ? (
        <div hidden={values.markdown === undefined} data-attr:hidden="!$_markdown">
          <label class="buffer-row">
            <Checkbox
              name="substack"
              value={article.id}
              disabled={!!article.error}
              checked={
                !article.error && (values.substack === undefined || values.substack === article.id)
              }
            />
            <BufferAccount service="substack-article" name={article.name} />
          </label>
          <p class="muted article-delivery">All subscribers · Email and app inbox</p>
        </div>
      ) : null}
    </div>
  )
}

// Only uploads replace this part of the form. Disabled controls aren't submitted, so keep
// their preference separately until they become eligible again.
export function ComposerChannels({ channels, values, bufferStatus }: ComposerProps): Html {
  let blocked = bufferStatus?.blocked ?? values.buffer?.blocked ?? []
  if (!channels?.length) return <div id={COMPOSER_IDS.channels} hidden />
  return (
    <div
      id={COMPOSER_IDS.channels}
      role="group"
      aria-label="Cross-post with Buffer"
      class="buffer-list"
      data-attr:inert="$_uploading"
    >
      {blocked.map((id) => (
        <input type="hidden" name="buffer_blocked" value={id} />
      ))}
      {channels.map(({ channel, reason }) => {
        let { id } = channel
        if (blocked.includes(id)) reason = reason ?? 'Check Buffer in Integrations'
        let selected =
          !values.buffer ||
          values.buffer.selected.includes(id) ||
          values.buffer.remembered.includes(id)
        let row = (
          <label class="buffer-row" tabindex={reason ? 0 : undefined} aria-description={reason}>
            <Checkbox
              aria-description={reason}
              name="buffer"
              value={id}
              disabled={!!reason}
              checked={selected && !reason}
            />
            <BufferAccount {...channel} />
            {reason && selected ? <input type="hidden" name="buffer_remember" value={id} /> : null}
          </label>
        )
        let choice = reason ? <Tooltip label={reason}>{row}</Tooltip> : row
        return channel.service === 'substack' ? (
          <div hidden={values.markdown !== undefined} data-attr:hidden="$_markdown">
            {choice}
          </div>
        ) : (
          choice
        )
      })}
    </div>
  )
}

export function ShareResults({
  id,
  receipts,
}: {
  id: string
  receipts: readonly ShareReceipt[]
}): Html {
  if (!receipts.length) return <div id="share-results" hidden />
  let pending = receipts.some((row) => row.pending)
  return (
    <section
      id="share-results"
      role="status"
      class="buffer-list"
      data-src={urls.admin.bufferReceipts(id)}
      {...(pending ? { 'data-init__delay.1500ms': '@get(el.dataset.src)' } : {})}
    >
      <strong>Cross-post delivery</strong>
      {receipts.map((row) => (
        <div class="buffer-row">
          <BufferAccount {...row} />
          <span class="buffer-note" data-ignore>
            {row.result ?? 'Publishing…'}
          </span>
        </div>
      ))}
    </section>
  )
}
