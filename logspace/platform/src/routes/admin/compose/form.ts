// What the composer submits, for a new post or an edit: Markdown, or a caption and media (with
// an optional poster). The post's type follows from its media, and a new photo's alt text is its
// file name. Media is uploaded as it's chosen, so each submission lists what was added before (in
// hidden fields) and any files chosen with it. Nothing else is saved until it's posted. The form
// is page.tsx.
import { Array as Arr } from 'effect'

import { markdownImageNames } from '../../../data/posts/markdown.ts'
import {
  isPostFileName,
  isUploadableFileName,
  newPostId,
  type PostIssue,
  type PostRecord,
} from '../../../data/posts/post.ts'

export interface ComposeValues {
  readonly id: string
  // As typed.
  readonly caption: string
  readonly markdown?: string
  readonly images?: readonly string[]
  readonly photos: readonly string[]
  readonly video?: string | undefined
  readonly poster?: string | undefined
}

// A submitted composer: what it holds, the files chosen with it (already named in `values`), and
// the chosen files that couldn't be added.
export interface ComposeForm {
  values: ComposeValues
  uploads: { name: string; file: File }[]
  issues: PostIssue[]
  // Newly uploaded names travel to the next preview, which sees the latest draft.
  pendingImages?: { names: string[]; append: string; revision: string }
}

// The composer's values for a published post, to edit it.
export function composeValues(post: PostRecord): ComposeValues {
  return {
    id: post.id,
    caption: post.caption ?? '',
    ...(post.type === 'markdown' && {
      markdown: post.markdown.slice(2),
      images: post.images ?? [],
    }),
    photos: post.type === 'photos' ? post.photos.map((photo) => photo.file) : [],
    video: post.type === 'video' ? post.video.file : undefined,
    poster: post.type === 'video' ? post.video.poster : undefined,
  }
}

// Reads a submitted composer for post `id`, whose stored files are `stored`. `remove` names a
// file to take out (the button on its tile sends it). An image goes inline in Markdown,
// becomes a video's poster, or joins the photo gallery. A chosen file never replaces an
// existing one, so nothing published changes until the post is saved.
export function readComposeForm(
  formData: FormData,
  id: string,
  stored: readonly string[],
): ComposeForm {
  let text = (name: string) => {
    let value = formData.get(name)
    // Browsers send textarea line breaks as \r\n.
    return typeof value === 'string' ? value.replace(/\r\n?/g, '\n') : ''
  }
  let remove = text('remove')
  let fileNames = (name: string) =>
    formData
      .getAll(name)
      .flatMap((value) =>
        typeof value === 'string' && isPostFileName(value.trim()) ? [value.trim()] : [],
      )
      .filter((file) => file !== remove)
  // A file input left empty sends an empty file.
  let chosen = (name: string) =>
    formData.getAll(name).filter((value) => value instanceof File && value.size > 0)

  let photos = fileNames('photo')
  let [video] = fileNames('video')
  let [poster] = video ? fileNames('poster') : []
  let issues: PostIssue[] = []
  let uploads: ComposeForm['uploads'] = []
  let markdown = formData.has('markdown')
  let taken = new Set([...stored, ...photos, video, poster])
  let upload = (value: FormDataEntryValue, type: 'image' | 'video', pasted = false) => {
    if (!(value instanceof File)) return undefined
    let name = uploadName(value, markdown, pasted)
    if (!isUploadableFileName(name, type)) {
      let expected =
        type === 'image' ? 'photos, like .jpg or .png files' : 'videos, like .mp4 files'
      issues.push({ message: `“${value.name}” can’t be added here: only ${expected} can.` })
      return undefined
    }
    name = unusedName(name, taken)
    taken.add(name)
    uploads.push({ name, file: value })
    return name
  }

  let images = chosen('image_uploads')
  let [videoFile] = chosen('video_upload')
  if (markdown) {
    let draft = text('markdown')
    let references = markdownImageNames('# ' + draft)
    let available = (name: string) => taken.has(name) && isUploadableFileName(name, 'image')
    let names = fileNames('pending_image').filter(available)
    let append = ''
    if (text('caption') || photos.length || video || text('poster') || videoFile) {
      issues.push({
        message: 'Markdown posts can’t include a separate caption, photo gallery or video.',
      })
    } else {
      for (let image of images) upload(image, 'image')
      for (let image of chosen('pasted_images')) upload(image, 'image', true)
      names.push(...uploads.map(({ name }) => name))
      for (let name of names) {
        if (references.has(name)) continue
        append += '\n\n' + imageTag(name)
        references.add(name)
      }
    }
    // Only publish files still in use, so deleting a tag also removes its file on save.
    let files = [...references].filter(available)
    return {
      values: { id, caption: '', markdown: draft + append, images: files, photos: [] },
      pendingImages: { names, append, revision: text('image_revision') },
      uploads,
      issues,
    }
  }

  if (videoFile && photos.length > 0) {
    issues.push({
      message: 'A post can have photos or a video, not both. Remove the photos first.',
    })
  } else if (videoFile) {
    video = upload(videoFile, 'video') ?? video
  }
  if (video) {
    let [posterFile] = images
    if (posterFile) poster = upload(posterFile, 'image') ?? poster
  } else {
    for (let file of images) {
      let name = upload(file, 'image')
      if (name) photos.push(name)
    }
  }

  return { values: { id, caption: text('caption'), photos, video, poster }, uploads, issues }
}

// Preserve local Markdown filenames. Clipboard images and unnamed drops get fresh IDs.
function uploadName(file: File, markdown: boolean, pasted: boolean): string {
  let name = (file.name.split(/[\\/]/).pop() ?? '').trim()
  if (!markdown) return name.replace(/\s+/g, '-')
  let dot = name.lastIndexOf('.')
  if (dot < 0) {
    let extension = IMAGE_EXTENSIONS.get(file.type)
    return extension ? newPostId() + extension : ''
  }
  return pasted ? newPostId() + name.slice(dot) : name
}

const IMAGE_EXTENSIONS = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
])

// Escape the label and URL separately so punctuation can't change the Markdown.
function imageTag(name: string): string {
  let alt = name.replace(/[[\]*_`~<>]/g, '\\$&')
  let src = encodeURIComponent(name).replaceAll('(', '%28').replaceAll(')', '%29')
  return `![${alt}](${src})`
}

// `name`, or with -2, -3, … before its extension, whichever isn't taken.
function unusedName(name: string, taken: ReadonlySet<string | undefined>): string {
  let dot = name.lastIndexOf('.')
  let [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  let candidate = name
  for (let n = 2; taken.has(candidate); n++) candidate = `${stem}-${n}${extension}`
  return candidate
}

// The post the composer makes: a new one dated `date`, or an edit of `published`, which keeps
// what the composer doesn't show: its date, city, photos' alt text, and its video's size, unless
// the video is replaced. It isn't checked: saving checks it, and the preview shows it as it is.
export function composePost(
  values: ComposeValues,
  date: string,
  published?: PostRecord,
): PostRecord {
  let { id, photos, video, poster } = values
  let caption = values.caption.trim() || undefined
  let city = published?.city
  let base = {
    id,
    date: published?.date ?? date,
    ...(city !== undefined && { city }),
  }
  if (values.markdown !== undefined) {
    let { images } = values
    return {
      ...base,
      type: 'markdown',
      markdown: '# ' + values.markdown,
      ...(images?.length && { images }),
    }
  }
  if (video) {
    let { width, height } =
      published?.type === 'video' && published.video.file === video ? published.video : {}
    return {
      ...base,
      type: 'video',
      ...(caption && { caption }),
      video: {
        file: video,
        ...(poster && { poster }),
        ...(width && { width }),
        ...(height && { height }),
      },
    }
  }
  if (Arr.isReadonlyArrayNonEmpty(photos)) {
    let alts = new Map(
      published?.type === 'photos' ? published.photos.map((photo) => [photo.file, photo.alt]) : [],
    )
    return {
      ...base,
      type: 'photos',
      ...(caption && { caption }),
      photos: Arr.map(photos, (file) => ({ file, alt: alts.get(file) ?? file })),
    }
  }
  return { ...base, type: 'text', caption: caption ?? '' }
}
