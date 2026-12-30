// Only emit markup we make. Raw HTML is text. Unsupported links and images keep their labels.
import { escapeAttribute, escapeHtml } from '#jsx/jsx-runtime'

export const markdownOptions = {
  noHtmlBlocks: true,
  noHtmlSpans: true,
  autolinks: { url: true },
  tasklists: false,
}

// Email clients may strip the stylesheet or lack support for custom properties.
const IMAGE_STYLE =
  'display: inline; max-width: 100%; height: auto; border-radius: 8px; border-radius: var(--radius-xl, 8px)'

// A sibling of the Markdown file. Decode once, so ./My%20Photo.jpg and <My Photo.jpg>
// both match an upload named "My Photo.jpg". Never resolve paths outside the post.
export function imageName(src: string): string | undefined {
  if (/[:?#]/.test(src)) return undefined
  try {
    // Only a lookup key in the post's list of validated image names.
    return decodeURIComponent(src.replace(/^\.\//, ''))
  } catch {
    return undefined
  }
}

// Parse with the same options as the renderer to include reference-style images and
// ignore examples inside code blocks.
export function markdownImageNames(source: string): Set<string> {
  let names = new Set<string>()
  Bun.markdown.render(
    source,
    {
      image: (_, { src }) => {
        let name = imageName(src)
        if (name) names.add(name)
        return ''
      },
    },
    markdownOptions,
  )
  return names
}

export function renderMarkdown(
  source: string,
  postUrl: string,
  headingOffset: 0 | 1 = 0,
  images?: ReadonlyMap<string, string>,
): string {
  // Like captions, keep line breaks in the writing. Bun passes code newlines through
  // text(), but emits paragraph and list breaks directly between text runs.
  return Bun.markdown
    .render(
      source,
      {
        text: (s) => escapeHtml(s).replaceAll('\n', '&#10;'),
        heading: (s, { level }) => {
          let rank = Math.min(level + headingOffset, 6)
          return `<h${rank}>${s}</h${rank}>`
        },
        paragraph: (s) => `<p>${s}</p>`,
        strong: (s) => `<strong>${s}</strong>`,
        emphasis: (s) => `<em>${s}</em>`,
        strikethrough: (s) => `<del>${s}</del>`,
        blockquote: (s) => `<blockquote>${s}</blockquote>`,
        codespan: (s) => `<code>${s}</code>`,
        code: (s) => `<pre><code>${s}</code></pre>`,
        hr: () => '<hr>',
        list: (s, { ordered, start }) =>
          ordered ? `<ol${start === 1 ? '' : ` start="${start}"`}>${s}</ol>` : `<ul>${s}</ul>`,
        listItem: (s) => `<li>${s}</li>`,
        link: (s, { href }) => {
          let url = URL.parse(href, postUrl)
          if (!url || !['http:', 'https:', 'mailto:'].includes(url.protocol)) return s
          return `<a href="${escapeAttribute(url.href)}" target="_blank" rel="noopener">${s}</a>`
        },
        image: (s, { src, title }) => {
          let url = URL.parse(src)
          let href =
            url && ['http:', 'https:'].includes(url.protocol)
              ? url.href
              : images?.get(imageName(src) ?? '')
          if (!href) return s
          // Bun passes the alt text through text() already. Escape the remaining attribute delimiter.
          let alt = s.replaceAll('"', '&quot;').replaceAll('\n', ' ')
          let tooltip = title ? ` title="${escapeAttribute(title.replaceAll('\n', ' '))}"` : ''
          return `<img src="${escapeAttribute(href)}" alt="${alt}"${tooltip} style="${IMAGE_STYLE}" referrerpolicy="no-referrer">`
        },
        table: (s) => `<table>${s}</table>`,
        thead: (s) => `<thead>${s}</thead>`,
        tbody: (s) => `<tbody>${s}</tbody>`,
        tr: (s) => `<tr>${s}</tr>`,
        th: (s) => `<th>${s}</th>`,
        td: (s) => `<td>${s}</td>`,
      },
      markdownOptions,
    )
    .replaceAll('\n', '<br>')
}

// Preserve the first line even when the heading is empty. A reference definition
// later in the document can change what the heading displays.
const line = (s: string) => s + '\n'
const cell = (s: string) => s + ' '
const plainText = { heading: line, paragraph: line, listItem: line, tr: line, th: cell, td: cell }

export function markdownText(source: string): string {
  return Bun.markdown.render(source, plainText, markdownOptions).trimEnd()
}

export function hasMarkdownTitle(source: string): boolean {
  return source.startsWith('# ') && !!markdownText(source).split('\n', 1)[0]?.trim()
}
