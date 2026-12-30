import { expect, it } from 'bun:test'
import { article } from './article.ts'

it('keeps rich text, list structure and literal code in the article body', () => {
  let { title, body, images } = article(
    '# **On** writing\n\n> A *short* quote.\nNext line\n\n3. First\n4. Second\n   - Nested\n\n```js\n![example](pic.jpg)\n```\n\n[unsafe](javascript:alert)\n\n---',
    'https://example.com/posts/article',
    ['pic.jpg'],
  )
  expect(title).toBe('On writing')
  expect(images.size).toBe(0)
  expect(body.content.map((node) => node.type)).toEqual([
    'blockquote',
    'ordered_list',
    'highlighted_code_block',
    'paragraph',
    'horizontal_rule',
  ])
  expect(body.content[0]?.content?.[0]?.content).toContainEqual({ type: 'hard_break' })
  expect(body.content[1]?.attrs).toEqual({ order: 3 })
  expect(body.content[1]?.content?.[1]?.content?.[1]?.type).toBe('bullet_list')
  expect(body.content[2]?.content).toEqual([{ type: 'text', text: '![example](pic.jpg)\n' }])
  expect(body.content[3]?.content).toEqual([{ type: 'text', text: 'unsafe' }])
})
