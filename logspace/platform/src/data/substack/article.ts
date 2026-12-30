import { imageName, markdownOptions } from '../posts/markdown.ts'

interface Node {
  type: string
  text?: string
  attrs?: object
  marks?: { type: string; attrs?: object }[]
  content?: Node[]
}

// Bun's renderer passes strings between callbacks. Return indexes into our own nodes so
// article text can never be confused with markup, even in code blocks or nested marks.
export function article(source: string, postUrl: string, files: readonly string[]) {
  const nodes: Node[] = []
  const images = new Map<string, { src: string; alt: string }[]>()
  const add = (node: Node) => nodes.push(node) + ' '
  const text = (value: string) => (value ? add({ type: 'text', text: value }) : '')
  const read = (s: string) =>
    Array.from(s.matchAll(/\d+|\n/g), ([token]): Node => {
      if (token === '\n') return { type: 'hard_break' }
      let node = nodes[Number(token) - 1]
      if (!node) throw new Error('Invalid Markdown node')
      return node
    })
  const plain = (s: string) =>
    read(s)
      .map((node) => node.text)
      .join('')
  const mark = (s: string, type: string, attrs?: object) => {
    for (let node of read(s)) {
      if (node.type === 'text') (node.marks ??= []).push({ type, ...(attrs && { attrs }) })
    }
    return s
  }
  // A tight list item has inline children. An image is a block, even in a paragraph.
  function paragraphs(s: string) {
    let result: Node[] = []
    let run: Node[] = []
    for (let node of read(s)) {
      if (node.type === 'text' || node.type === 'hard_break') {
        if (!run.length) {
          if (node.type === 'hard_break') continue
          result.push({ type: 'paragraph', content: run })
        }
        run.push(node)
      } else {
        if (run.at(-1)?.type === 'hard_break') run.pop()
        result.push(node)
        run = []
      }
    }
    return result
  }
  let title = ''
  const rendered = Bun.markdown.render(
    source,
    {
      text,
      heading: (s, { level }) => {
        if (!title) {
          title = plain(s).trim()
          return ''
        }
        return add({ type: 'heading', attrs: { level }, content: read(s) })
      },
      paragraph: (s) => paragraphs(s).map(add).join(''),
      strong: (s) => mark(s, 'strong'),
      emphasis: (s) => mark(s, 'em'),
      strikethrough: (s) => mark(s, 'strikethrough'),
      codespan: (s) => mark(s, 'code'),
      link: (s, { href }) => {
        let url = URL.parse(href, postUrl)
        return url && ['https:', 'http:', 'mailto:'].includes(url.protocol)
          ? mark(s, 'link', { href: url.href })
          : s
      },
      image: (s, { src }) => {
        let name = imageName(src)
        let key = name && files.includes(name) ? name : URL.parse(src)?.href
        if (!key || (key !== name && !/^https?:\/\//.test(key))) return s
        let attrs = { src: '', alt: plain(s) }
        let uses = images.get(key) ?? []
        uses.push(attrs)
        images.set(key, uses)
        return add({ type: 'captionedImage', content: [{ type: 'image2', attrs }] })
      },
      list: (s, { ordered, start }) =>
        add(
          ordered
            ? { type: 'ordered_list', attrs: { order: start }, content: read(s) }
            : { type: 'bullet_list', content: read(s) },
        ),
      listItem: (s) => add({ type: 'list_item', content: paragraphs(s) }),
      blockquote: (s) => add({ type: 'blockquote', content: read(s) }),
      code: (s, meta) =>
        add({
          type: 'highlighted_code_block',
          attrs: { language: meta?.language },
          content: read(text(plain(s))),
        }),
      hr: () => add({ type: 'horizontal_rule' }),
      // Substack doesn't have a table node. Keep each row and its inline formatting.
      th: (s) => mark(s, 'strong') + text('  |  '),
      td: (s) => s + text('  |  '),
      tr: (s) => add({ type: 'paragraph', content: read(s).slice(0, -1) }),
      thead: (s) => s,
      tbody: (s) => s,
      table: (s) => s,
    },
    markdownOptions,
  )
  return { title, body: { type: 'doc', content: read(rendered) }, images }
}
