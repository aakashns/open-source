// Only emit markup we make. Raw HTML is text. Unsupported links and images keep their labels.
import { escapeAttribute, escapeHtml } from '#jsx/jsx-runtime'

const options = {
  noHtmlBlocks: true,
  noHtmlSpans: true,
  autolinks: { url: true },
  tasklists: false,
}

// Email clients may strip the stylesheet or lack support for custom properties.
const IMAGE_STYLE =
  'display: inline; max-width: 100%; height: auto; border-radius: 8px; border-radius: var(--radius-xl, 8px)'

export function renderMarkdown(source: string, postUrl: string, headingOffset: 0 | 1 = 0): string {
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
          if (!url || !['http:', 'https:'].includes(url.protocol)) return s
          // Bun passes the alt text through text() already. Escape the remaining attribute delimiter.
          let alt = s.replaceAll('"', '&quot;').replaceAll('\n', ' ')
          let tooltip = title ? ` title="${escapeAttribute(title.replaceAll('\n', ' '))}"` : ''
          return `<img src="${escapeAttribute(url.href)}" alt="${alt}"${tooltip} style="${IMAGE_STYLE}" referrerpolicy="no-referrer">`
        },
        table: (s) => `<table>${s}</table>`,
        thead: (s) => `<thead>${s}</thead>`,
        tbody: (s) => `<tbody>${s}</tbody>`,
        tr: (s) => `<tr>${s}</tr>`,
        th: (s) => `<th>${s}</th>`,
        td: (s) => `<td>${s}</td>`,
      },
      options,
    )
    .replaceAll('\n', '<br>')
}

// Preserve the first line even when the heading is empty. A reference definition
// later in the document can change what the heading displays.
const line = (s: string) => s + '\n'
const cell = (s: string) => s + ' '
const plainText = { heading: line, paragraph: line, listItem: line, tr: line, th: cell, td: cell }

export function markdownText(source: string): string {
  return Bun.markdown.render(source, plainText, options).trimEnd()
}

export function hasMarkdownTitle(source: string): boolean {
  return source.startsWith('# ') && !!markdownText(source).split('\n', 1)[0]?.trim()
}
